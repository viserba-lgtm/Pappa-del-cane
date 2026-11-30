// Livello dati. Due implementazioni con la stessa interfaccia:
// - LocalStore: tutto su questo telefono (modalità prova)
// - CloudStore: Supabase, dati condivisi in tempo reale nella famiglia
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { EXAMPLE_PLAN } from './example-plan.js';

const LS = {
  get(k, d) { try { const v = localStorage.getItem('barf:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('barf:' + k, JSON.stringify(v)); } catch { /* storage pieno o bloccato */ } },
};

const clone = (o) => JSON.parse(JSON.stringify(o));

class LocalStore {
  mode = 'local';
  isAdmin = true; // sul telefono da solo si può sempre cambiare il piano
  plan = null; events = []; members = [];
  onChange = () => {};

  async open() {
    const saved = LS.get('plan', null);
    // un piano di esempio vecchio viene sostituito da quello nuovo; un piano modificato no
    const ok = saved && saved.week && !(saved.isExample && (saved.version || 1) < EXAMPLE_PLAN.version);
    if (saved && !ok && !saved.isExample) LS.set('plan-backup', saved); // piano vecchio modificato: tienine una copia
    this.plan = ok ? saved : clone(EXAMPLE_PLAN);
    this.events = LS.get('events', []);
    window.addEventListener('storage', (e) => {
      if (e.key === 'barf:plan' || e.key === 'barf:events') {
        this.plan = LS.get('plan', this.plan); this.events = LS.get('events', []); this.onChange();
      }
    });
    this.onChange();
  }
  async savePlan(plan) { this.plan = clone(plan); LS.set('plan', this.plan); this.onChange(); }
  async addEvent(ev) { this.events.push(ev); LS.set('events', this.events); this.onChange(); }
  async cancelEvent(id) {
    const e = this.events.find((x) => x.id === id);
    if (e) { e.cancelled = true; LS.set('events', this.events); this.onChange(); }
  }
  async resetExample() { await this.savePlan(EXAMPLE_PLAN); }
  // cancella pasti, note e promemoria segnati (il piano resta)
  async clearEvents() { this.events = []; LS.set('events', []); this.onChange(); }
}

// Dati condivisi su Supabase. Niente account: ogni chiamata porta id e codice
// della famiglia (dal link di invito) e il database controlla che siano giusti.
// Quando qualcuno segna qualcosa, avvisa gli altri telefoni (canale realtime
// legato al codice) e loro ricaricano.
class CloudStore {
  mode = 'cloud';
  plan = null; events = []; members = [];
  onChange = () => {};
  sb = null; fam = null; channel = null; timer = null;

  // solo chi ha il codice amministratore (resta sul suo telefono) può cambiare il piano
  get isAdmin() { return !!this.fam?.admin; }

  async init() {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
    this.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  async rpc(fn, args) {
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  }
  args(extra = {}) { return { p_family: this.fam.id, p_code: this.fam.code, ...extra }; }

  async createFamily(name, displayName) {
    const data = await this.rpc('create_family', { p_name: name, p_display_name: displayName, p_plan: LS.get('plan', null) || EXAMPLE_PLAN });
    const row = Array.isArray(data) ? data[0] : data;
    return { id: row.f_id, code: row.f_code, admin: row.f_admin, name };
  }

  // famiglie create prima del codice amministratore: lo prende (una volta sola) il telefono di chi l'ha creata
  async claimAdmin() { return this.rpc('claim_admin', this.args()); }
  async checkAdmin(fam, admin) { return this.rpc('check_admin', { p_family: fam.id, p_code: fam.code, p_admin: admin }); }

  async joinFamily(id, code, displayName) {
    const name = await this.rpc('join_family', { p_family: id, p_code: code, p_display_name: displayName });
    if (!name) throw new Error('Link non valido');
    return { id, code, name };
  }

  async open(fam) {
    this.fam = fam;
    this.plan = LS.get('cache-plan', null);
    this.events = [...LS.get('cache-events', []), ...this.pending()];
    if (this.plan) this.onChange();
    await this.refresh();
    this.channel?.unsubscribe();
    this.channel = this.sb.channel(`fam-${fam.id}-${fam.code}`)
      .on('broadcast', { event: 'changed' }, () => this.refresh())
      .subscribe();
    // al rientro nell'app, al ritorno della rete e ogni minuto: riallinea
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.refresh(); });
    window.addEventListener('online', () => this.refresh());
    clearInterval(this.timer); this.timer = setInterval(() => { if (!document.hidden) this.refresh(); }, 60_000);
  }

  ping() { this.channel?.send({ type: 'broadcast', event: 'changed', payload: {} }).catch(() => {}); }
  pending() { return LS.get('pending', []); }

  async refresh() {
    await this.flushPending();
    try {
      const since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
      const st = await this.rpc('get_state', this.args({ p_since: since }));
      this.plan = st.plan; this.members = st.members;
      this.events = [...st.events, ...this.pending()];
      LS.set('cache-plan', st.plan); LS.set('cache-events', st.events);
      this.offline = false;
    } catch (err) {
      this.offline = true;
      if (/non valido/i.test(err.message)) throw err;
    }
    if (!this.plan) this.plan = JSON.parse(JSON.stringify(EXAMPLE_PLAN));
    this.onChange();
  }

  async flushPending() {
    const list = this.pending(); if (!list.length) return;
    const left = [];
    for (const ev of list) {
      try { await this.rpc('add_event', this.args({ p_event: ev })); } catch { left.push(ev); }
    }
    LS.set('pending', left);
    if (left.length < list.length) this.ping();
  }

  async savePlan(plan) {
    if (!this.isAdmin) throw new Error('Solo l\'amministratore può cambiare il piano');
    await this.rpc('save_plan', this.args({ p_admin: this.fam.admin, p_plan: plan }));
    this.plan = JSON.parse(JSON.stringify(plan)); this.onChange();
    LS.set('cache-plan', plan); this.ping();
  }

  async addEvent(ev) {
    this.events.push(ev); this.onChange();
    try { await this.rpc('add_event', this.args({ p_event: ev })); this.ping(); return {}; }
    catch { LS.set('pending', [...this.pending(), ev]); return { queued: true }; } // senza rete: parte appena possibile
  }

  async cancelEvent(id) {
    const e = this.events.find((x) => x.id === id); if (e) { e.cancelled = true; this.onChange(); }
    const pend = this.pending();
    if (pend.some((p) => p.id === id)) { LS.set('pending', pend.map((p) => (p.id === id ? { ...p, cancelled: true } : p))); return; }
    await this.rpc('cancel_event', this.args({ p_id: id })); this.ping();
  }

  async resetExample() { await this.savePlan(EXAMPLE_PLAN); }
}

export async function createStore() {
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    const s = new CloudStore();
    await s.init();
    return s;
  }
  return new LocalStore();
}

export { LS };
