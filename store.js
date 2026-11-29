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

class CloudStore {
  mode = 'cloud';
  plan = null; events = []; members = [];
  onChange = () => {};
  sb = null; familyId = null; channel = null;

  async init() {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm');
    this.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data: { session } } = await this.sb.auth.getSession();
    if (!session) {
      const { error } = await this.sb.auth.signInAnonymously();
      if (error) throw new Error('Accesso non riuscito: ' + error.message);
    }
  }

  async createFamily(name, displayName) {
    const { data, error } = await this.sb.rpc('create_family', { p_name: name, p_display_name: displayName, p_plan: EXAMPLE_PLAN });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return { id: row.f_id, code: row.f_code, name };
  }

  async joinFamily(id, code, displayName) {
    const { data, error } = await this.sb.rpc('join_family', { p_family: id, p_code: code, p_display_name: displayName });
    if (error) throw error;
    if (!data) throw new Error('Link non valido o scaduto');
    return { id, code, name: data };
  }

  async open(familyId) {
    this.familyId = familyId;
    // ciò che era in coda offline
    this.events = LS.get('pending', []).filter((e) => e.family_id === familyId);
    await this.refresh();
    this.channel?.unsubscribe();
    this.channel = this.sb.channel('fam-' + familyId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events', filter: `family_id=eq.${familyId}` }, () => this.refreshEvents())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plans', filter: `family_id=eq.${familyId}` }, () => this.refreshPlan())
      .subscribe();
    // al rientro nell'app o al ritorno della rete: riallinea
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.refresh(); });
    window.addEventListener('online', () => this.refresh());
  }

  async refresh() {
    await this.flushPending();
    await Promise.all([this.refreshPlan(), this.refreshEvents(), this.refreshMembers()]);
  }
  async refreshPlan() {
    const { data, error } = await this.sb.from('plans').select('data').eq('family_id', this.familyId).maybeSingle();
    if (!error && data) { this.plan = data.data; LS.set('cache-plan', this.plan); }
    else if (!this.plan) this.plan = LS.get('cache-plan', null) || clone(EXAMPLE_PLAN);
    this.onChange();
  }
  async refreshEvents() {
    const since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
    const { data, error } = await this.sb.from('events').select('*').eq('family_id', this.familyId).gte('day', since).order('created_at');
    const pending = LS.get('pending', []);
    if (!error) { this.events = [...data, ...pending]; LS.set('cache-events', data); }
    else if (!this.events.length) this.events = [...LS.get('cache-events', []), ...pending];
    this.onChange();
  }
  async refreshMembers() {
    const { data } = await this.sb.from('members').select('display_name, role').eq('family_id', this.familyId);
    if (data) { this.members = data; this.onChange(); }
  }

  async flushPending() {
    const pending = LS.get('pending', []);
    if (!pending.length) return;
    const left = [];
    for (const ev of pending) {
      const { error } = await this.sb.from('events').upsert(ev);
      if (error) left.push(ev);
    }
    LS.set('pending', left);
  }

  async savePlan(plan) {
    this.plan = clone(plan); this.onChange();
    const { error } = await this.sb.from('plans').upsert({ family_id: this.familyId, data: plan, updated_at: new Date().toISOString() });
    if (error) throw error;
  }

  async addEvent(ev) {
    const row = { ...ev, family_id: this.familyId };
    this.events.push(row); this.onChange();
    const { error } = await this.sb.from('events').insert(row);
    if (error) {
      // senza rete: resta in coda e parte appena possibile
      LS.set('pending', [...LS.get('pending', []), row]);
      return { queued: true };
    }
    return {};
  }

  async cancelEvent(id) {
    const e = this.events.find((x) => x.id === id);
    if (e) { e.cancelled = true; this.onChange(); }
    const pending = LS.get('pending', []);
    if (pending.some((p) => p.id === id)) { LS.set('pending', pending.map((p) => p.id === id ? { ...p, cancelled: true } : p)); return; }
    const { error } = await this.sb.from('events').update({ cancelled: true }).eq('id', id);
    if (error) throw error;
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
