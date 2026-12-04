import { createStore, LS } from './store.js';

// ---------- utilità ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GIORNI = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const GB = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const pad = (n) => String(n).padStart(2, '0');
const dayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return dayStr(d); };
const weekday = (s) => (parseDay(s).getDay() + 6) % 7; // 0 = lunedì
const weekStart = (day = dayStr()) => addDays(day, -weekday(day));
const hhmm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dayLabel = (s) => {
  const t = dayStr();
  if (s === t) return 'Oggi';
  if (s === addDays(t, -1)) return 'Ieri';
  if (s === addDays(t, 1)) return 'Domani';
  const d = parseDay(s); return `${GIORNI[weekday(s)]} ${d.getDate()} ${MESI[d.getMonth()]}`;
};
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const fmtN = (n, d = 1) => Number(n).toLocaleString('it-IT', { maximumFractionDigits: d });
const fmtG = (g) => (g >= 1000 ? fmtN(g / 1000, 2) + ' kg' : fmtN(g) + ' g');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));
const shortId = () => Math.random().toString(36).slice(2, 8);
const getPath = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
const setPath = (obj, path, v) => { const ks = path.split('.'); const last = ks.pop(); (ks.length ? getPath(obj, ks.join('.')) : obj)[last] = v; };

// ---------- dosi ----------
// Dose del giorno = peso × percentuale scelta dal proprietario. L'app fa solo il conto.
const dailyTotal = (plan = state.plan) => Math.round(num(plan.dog?.weightKg) * num(plan.dosePct) * 10);

// Quantità di un ingrediente per la giornata: % della dose, grammi fissi o pezzi
function qtyOf(it, plan = state.plan) {
  const { mode, value } = it;
  if (mode === 'pct') { const g = Math.round((num(value) / 100) * dailyTotal(plan) * 10) / 10; return { g, text: fmtG(g) }; }
  if (mode === 'g') { if (value === '' || value == null) return { g: null, text: '? g' }; const g = num(value); return { g, text: fmtG(g) }; }
  return { g: null, text: String(value || '?') };
}

// "in aggiunta" = sopra la dose, non fa parte del pasto base (es. frutta e verdura).
// Piani vecchi senza la casella: si capisce dalla nota.
const isAdd = (it) => it.add ?? /in aggiunta/i.test(it.note || '');

// ---------- stato ----------
const state = {
  store: null, plan: null, events: [], members: [],
  me: LS.get('me', null),
  family: LS.get('family', null),
  simple: LS.get('simple', false),
  draft: null, busy: false, error: null, noteDraft: {}, savedNote: null, stockForm: null,
  pick: { key: '', names: new Set() },
  openEd: new Set(), // righe aperte nell'editor del piano // ala/frattaglie scelte per il pasto che si sta segnando
};

const route = () => {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  return { path: path || 'adesso', q: Object.fromEntries(new URLSearchParams(qs || '')) };
};
const go = (p) => { location.hash = '#' + p; };

// conferma dentro la pagina (i dialoghi del browser non funzionano ovunque)
function ask(msg, yes = 'Sì', no = 'No') {
  return new Promise((resolve) => {
    const d = document.createElement('div');
    d.className = 'ask';
    d.innerHTML = `<div class="ask-box" role="dialog" aria-modal="true"><p>${esc(msg)}</p>
      <div class="ask-btns"><button class="sec" data-a="0">${esc(no)}</button><button class="big ok" data-a="1">${esc(yes)}</button></div></div>`;
    d.addEventListener('click', (e) => {
      const b = e.target.closest('[data-a]'); if (!b && e.target !== d) return;
      e.stopPropagation(); d.remove(); resolve(b?.dataset.a === '1');
    });
    document.body.appendChild(d);
    d.querySelector('[data-a="1"]').focus();
  });
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

// solo l'amministratore (chi ha creato la famiglia) cambia piano, percentuali e peso
const isAdmin = () => !!state.store?.isAdmin;
const adminName = () => state.members.find((m) => m.role === 'principale')?.display_name || 'chi ha creato la famiglia';
const ROLE_TXT = { principale: 'amministratore', sostituto: 'famiglia' };

// ---------- logica della giornata ----------
const liveEvents = () => state.events.filter((e) => !e.cancelled);
const mealEvents = (day) => liveEvents().filter((e) => e.kind === 'meal' && e.day === day);

function dayPlan(day, plan = state.plan) {
  const wd = weekday(day);
  const base = plan.bases.find((b) => b.id === plan.week?.[wd]) || null;
  return { base, items: [...(base?.items || []), ...(plan.everyDay || [])] };
}

// cosa dare nel pasto i del giorno
function mealPlan(day, i) {
  const p = state.plan; const n = p.meals.length;
  const { base, items } = dayPlan(day);
  const given = new Map(); // ingredienti "a pranzo o a cena" già dati oggi -> evento
  mealEvents(day).forEach((e) => (e.data?.flex || []).forEach((name) => given.set(name, e)));
  const fixed = []; const flex = [];
  for (const it of items) {
    const q = qtyOf(it); const sp = it.split ?? 'half';
    // proteina della base divisa tra i pasti (es. carne 225 g a pranzo e 225 g a cena): si spunta in ogni pasto
    const opt = q.g != null && !!base?.items.includes(it);
    if (sp === 'half') fixed.push({ it, g: q.g != null ? q.g / n : null, text: q.g != null ? fmtG(q.g / n) : q.text, opt });
    else if (sp === 'any') flex.push({ it, ...q, givenBy: given.get(it.name) });
    else if (+sp === i) fixed.push({ it, ...q });
  }
  const today = (x) => !num(x.perWeek) && (x.days || []).includes(weekday(day));
  const extras = p.extras.filter((x) => x.slot === i && today(x));
  // extra "a pranzo o a cena" (es. olio, kefir): si scelgono quando si segna il pasto
  p.extras.filter((x) => x.slot === 'any' && today(x))
    .forEach((x) => flex.push({ it: { name: x.name }, g: null, text: x.qty, extra: true, variants: x.variants || [], givenBy: given.get(x.name) }));
  const done = mealEvents(day).filter((e) => e.slot === i);
  return { day, i, meal: p.meals[i], base, fixed, flex, extras, done, last: i === n - 1 };
}

// ultimo tipo usato di un extra a rotazione (es. olio di lino) e quello che viene dopo
function lastVariant(name) {
  const e = liveEvents().filter((x) => x.kind === 'meal' && x.data?.flexVar?.[name]).sort((a, b) => a.created_at.localeCompare(b.created_at)).at(-1);
  return e ? { v: e.data.flexVar[name], day: e.day } : null;
}
function nextVariant(name, variants) {
  const l = lastVariant(name); if (!variants.length) return '';
  if (!l) return variants[0];
  const i = variants.indexOf(l.v); return variants[(i + 1) % variants.length];
}

function nextMeal() {
  const today = dayStr();
  for (let i = 0; i < state.plan.meals.length; i++) { const m = mealPlan(today, i); if (!m.done.length) return m; }
  return mealPlan(addDays(today, 1), 0);
}


// ---------- scorte ----------
// Si segna quanto si compra; l'app scala quello che il piano prevede nei pasti segnati
// e dice quanto resta e fino a quando basta. Niente calcoli nutrizionali: solo il piano.
// Unità di acquisto suggerite e anticipo dell'avviso (giorni); si possono cambiare quando si segna.
// ship: arriva con la spedizione (l'avviso dice di ordinarla)
const STOCK_HINTS = {
  carne: { pack: 450, packName: 'sacchetti', lead: 7 },
  'trippa verde': { pack: 500, packName: 'pacchi', lead: 7, ship: true },
  frattaglie: { pack: 500, packName: 'pacchi', lead: 7, ship: true },
  pesce: { lead: 7 },
  // scatole da 300 g: a Weed ne vanno 225 g, il resto lo mangia il padrone. Ogni pasto usa una scatola intera.
  ricotta: { pack: 300, packName: 'scatole', lead: 2, whole: true },
  'menu pronto': { pack: 500, packName: 'pacchetti' },
};
const READY_KEY = 'menu pronto';
const fmtEur = (v) => Number(v).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
const PLURAL = { 'ala di pollo': 'ali di pollo', uovo: 'uova', ala: 'ali' };
const pieces = (s) => PLURAL[keyOf(s.piece)] || (s.piece ? `pezzi (${s.piece})` : 'pezzi');
const keyOf = (name) => String(name || '').trim().toLowerCase();
const amountOf = (it) => (it.mode === 'pz' ? (parseInt(String(it.value), 10) || 1) : (qtyOf(it).g || 0));
// scorte "a confezione intera" (ricotta): ogni volta che si usa, si apre una confezione e si conta tutta
function packOf(s) {
  const last = liveEvents().filter((e) => e.kind === 'stock' && e.data?.key === s.key && num(e.data.pack)).at(-1);
  return last ? num(last.data.pack) : STOCK_HINTS[s.key]?.pack || 0;
}
const useAmt = (s, g) => { const p = STOCK_HINTS[s.key]?.whole && packOf(s); return p && g > 0 ? Math.ceil(g / p - 1e-6) * p : g; };

// cosa si tiene in scorta: gli ingredienti del piano (non quelli "in aggiunta") e gli extra a settimana (uovo)
function stockItems(plan = state.plan) {
  const seen = new Map();
  for (const it of [...plan.bases.flatMap((b) => b.items), ...(plan.everyDay || [])]) {
    const key = keyOf(it.name); if (!key || isAdd(it) || seen.has(key)) continue;
    const unit = it.mode === 'pz' ? 'pz' : 'g';
    seen.set(key, { key, name: it.name.trim(), unit, piece: unit === 'pz' ? String(it.value || '').replace(/^\s*\d+\s*/, '') : '' });
  }
  for (const x of plan.extras.filter((e) => num(e.perWeek) > 0)) {
    const key = keyOf(x.name); if (!seen.has(key)) seen.set(key, { key, name: x.name, unit: 'pz', extraId: x.id, piece: x.name.toLowerCase() });
  }
  // scorta di emergenza: menu BARF già pronti (gite, assenze, quando danno da mangiare altri). Si scala solo quando si usa.
  seen.set(READY_KEY, { key: READY_KEY, name: 'Menu BARF pronto', unit: 'g', emergency: true });
  return [...seen.values()];
}

// quanto serve in un giorno secondo il piano
function dayNeed(day, s) {
  if (s.emergency) return 0;
  if (s.extraId) { const x = state.plan.extras.find((e) => e.id === s.extraId); return x ? num(x.perWeek) / 7 : 0; }
  const n = state.plan.meals.length;
  return dayPlan(day).items.filter((it) => keyOf(it.name) === s.key)
    .reduce((a, it) => a + ((it.split ?? 'half') === 'half' ? n * useAmt(s, amountOf(it) / n) : useAmt(s, amountOf(it))), 0);
}

// quanto ha usato un pasto (o un extra) segnato
function usedBy(e, s) {
  if (s.extraId) return e.kind === 'extra' && e.data?.extraId === s.extraId ? 1 : 0;
  if (e.kind !== 'meal') return 0;
  // pasto con il menu pronto: scala solo il menu pronto, non gli ingredienti del piano
  if (num(e.data?.ready) > 0) return s.key === READY_KEY ? num(e.data.ready) : 0;
  if (s.emergency) return 0;
  const n = state.plan.meals.length; let used = 0;
  for (const it of dayPlan(e.day).items) {
    if (keyOf(it.name) !== s.key) continue;
    const sp = it.split ?? 'half'; const q = amountOf(it);
    if (sp === 'half') { if (!(e.data?.skip || []).includes(it.name)) used += useAmt(s, q / n); }
    else if (sp === 'any') { if ((e.data?.flex || []).includes(it.name)) used += useAmt(s, q); }
    else if (+sp === e.slot) used += useAmt(s, q);
  }
  return used;
}

function stockState(s) {
  const evs = liveEvents().filter((e) => e.kind === 'stock' && e.data?.key === s.key).sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!evs.length) return null;
  let i = -1; evs.forEach((e, k) => { if (e.data.mode === 'set') i = k; });
  const from = evs[Math.max(i, 0)].created_at;
  let qty = i >= 0 ? num(evs[i].data.qty) : 0;
  evs.slice(i + 1).forEach((e) => { if (e.data.mode === 'add') qty += num(e.data.qty); });
  const used = liveEvents().filter((e) => e.created_at >= from).reduce((a, e) => a + usedBy(e, s), 0);
  const last = [...evs].reverse().find((e) => num(e.data.pack)) || null;
  const hint = STOCK_HINTS[s.key] || {};
  const pack = last ? num(last.data.pack) : hint.pack || 0;
  const packName = (last?.data.packName) || hint.packName || 'pacchi';
  const left = qty - used;
  // fino a quando basta: si scala giorno per giorno quello che il piano prevede (oggi: solo quello che manca)
  const today = dayStr();
  const usedToday = liveEvents().filter((e) => e.day === today).reduce((a, e) => a + usedBy(e, s), 0);
  let rest = left; let until = null; let any = false;
  for (let k = 0; k < 400; k++) {
    const d = addDays(today, k);
    const need = k === 0 ? Math.max(0, dayNeed(d, s) - usedToday) : dayNeed(d, s);
    if (need > 0) any = true;
    if (rest < need - 1e-6) { until = d; break; }
    rest -= need;
  }
  const days = until ? Math.round((parseDay(until) - parseDay(today)) / 864e5) : null;
  return { left, pack, packName, until: any ? until : null, days, lead: hint.lead ?? (s.unit === 'pz' ? 3 : 4), since: from };
}

function fmtStock(s, st) {
  const v = Math.max(0, st.left);
  if (s.unit === 'pz') { const n = Math.floor(v + 1e-6); return `${fmtN(n, 0)} ${n === 1 ? s.piece || 'pezzo' : pieces(s)}`; }
  if (st.pack) return `${fmtN(Math.round((v / st.pack) * 2) / 2)} ${st.packName} da ${fmtG(st.pack)} (${fmtG(Math.round(v))})`;
  return fmtG(Math.round(v));
}
// "finisce domani", "basta fino a venerdì 18 dicembre"
// ordine trimestrale (trippa, frattaglie, menu pronti): a inizio marzo, giugno, settembre e dicembre
// (niente ordini a Natale e nel caldo dell'estate). Ogni ordine deve bastare fino al successivo.
const ORDER_MONTHS = [2, 5, 8, 11];
const ORDER_NAMES = { 2: 'marzo', 5: 'giugno', 8: 'settembre', 11: 'dicembre' };
function nextOrderDay(today = dayStr()) {
  const d = parseDay(today);
  // nel mese dell'ordine, finché non è segnato un acquisto della spedizione, l'ordine è "adesso"
  if (ORDER_MONTHS.includes(d.getMonth())) {
    const ym = today.slice(0, 7);
    const ordered = liveEvents().some((e) => e.kind === 'stock' && e.data?.mode === 'add' && e.day.slice(0, 7) === ym && STOCK_HINTS[e.data.key]?.ship);
    if (!ordered) return today;
  }
  for (let k = 1; k <= 13; k++) { const x = new Date(d.getFullYear(), d.getMonth() + k, 1); if (ORDER_MONTHS.includes(x.getMonth())) return dayStr(x); }
  return null;
}
const needBetween = (s, from, to) => { let g = 0; for (let d = from; d < to; d = addDays(d, 1)) g += dayNeed(d, s); return g; };

// quanti pacchi ordinare perché bastino fino all'ordine dopo (tiene conto di quello che avanzerà)
function orderPlan(today = dayStr()) {
  const next = nextOrderDay(today); if (!next) return null;
  const nd = parseDay(next); const after = dayStr(new Date(nd.getFullYear(), nd.getMonth() + 3, 1));
  const items = stockItems().filter((s) => STOCK_HINTS[s.key]?.ship).map((s) => {
    const st = stockState(s); const pack = st?.pack || STOCK_HINTS[s.key].pack || 500;
    const atOrder = (st ? st.left : 0) - needBetween(s, today, next);
    const want = Math.ceil(Math.max(0, needBetween(s, next, after) - Math.max(0, atOrder)) / pack - 1e-6);
    return { s, st, pack, atOrder, want, packName: st?.packName || STOCK_HINTS[s.key].packName };
  });
  return { next, nd, items };
}

function orderBox() {
  const today = dayStr(); const op = orderPlan(today); if (!op) return '';
  const { next, nd } = op;
  const lines = op.items.map(({ s, st, pack, atOrder, want, packName }) => {
    const short = st && atOrder < 0 && st.until
      ? `<small class="warn-t">finisce ${esc(dayLabel(st.until).toLowerCase())}, prima dell'ordine: aggiungine ${Math.ceil(-atOrder / pack - 1e-6)} o anticipa</small>` : '';
    return `<li><b>${esc(s.name)}</b>: ordina <b>${want} ${esc(packName)}</b> <small>(+1 di scorta se vuoi)</small>${short}</li>`;
  });
  const ready = stockState(stockItems().find((s) => s.emergency));
  const days = Math.round((nd - parseDay(today)) / 864e5);
  return `<div class="order-box"><h3>📦 Prossimo ordine: ${days <= 0 ? 'adesso' : `inizio ${ORDER_NAMES[nd.getMonth()]}`}</h3>
    <p class="hint">Deve bastare per ${esc(MESI[nd.getMonth()])}, ${esc(MESI[(nd.getMonth() + 1) % 12])} e ${esc(MESI[(nd.getMonth() + 2) % 12])}.</p>
    <ul class="plain">${lines.join('')}${ready ? `<li><b>Menu BARF pronto</b>: ne hai ${esc(fmtStock({ unit: 'g' }, ready))}, per le emergenze</li>` : ''}</ul></div>`;
}

// nel mese dell'ordine (o 10 giorni prima): promemoria in Adesso
function orderReminder() {
  const today = dayStr(); const next = nextOrderDay(today); if (!next) return '';
  const days = Math.round((parseDay(next) - parseDay(today)) / 864e5);
  if (days > 10) return '';
  const op = orderPlan(today);
  const what = op.items.map((x) => `${x.want} ${x.packName} di ${x.s.name.toLowerCase()}`).join(', ');
  return `<li><b>Ordine di ${esc(ORDER_NAMES[parseDay(next).getMonth()])}</b>: ${days <= 0 ? 'è il momento' : `tra ${days} giorni`}.
    Per 3 mesi ordina <b>${esc(what)}</b> (+1 di scorta se vuoi), e i menu pronti per le emergenze.</li>`;
}

// sta finendo? (emergenza: meno di 2 pacchetti)
const isLow = (s, st) => !!st && (st.left <= 0 || (s.emergency ? st.left < 2 * (st.pack || 500) : st.days != null && st.days <= st.lead));
function untilText(st, s) {
  if (s?.emergency) return st.left <= 0 ? 'finita' : 'per le emergenze';
  if (st.left <= 0 || st.days === 0) return 'finita: per oggi non basta';
  if (st.until == null) return '';
  // entro una settimana: per quale giorno non basta (più chiaro di "fino a"); più avanti: fino a quando basta
  if (st.days <= 7) return `non basta per ${dayLabel(st.until).toLowerCase()}`;
  return `basta fino a ${dayLabel(addDays(st.until, -1)).toLowerCase()}`;
}

// avviso in Adesso: cosa sta per finire
function stockAlertCard() {
  const list = stockItems().map((s) => ({ s, st: stockState(s) })).filter(({ s, st }) => isLow(s, st));
  const order = orderReminder();
  if (!list.length && !order) return '';
  return `<section class="card stock-alert"><h3>🛒 Da comprare</h3><ul class="plain">${order}${list.map(({ s, st }) =>
    `<li><b>${esc(s.name)}</b>: restano ${esc(fmtStock(s, st))}. <span class="warn-t">${esc(untilText(st, s))}</span>${STOCK_HINTS[s.key]?.ship && !order ? ' · <b>non arriva all\'ordine: aggiungi qualche pacco</b>' : ''}</li>`).join('')}</ul>
    ${state.simple ? '' : '<button class="sec small" data-act="go" data-to="settimana">Segna cosa hai comprato</button>'}</section>`;
}

// scheda Scorte (in Settimana)
function stockCard() {
  const items = stockItems(); const f = state.stockForm;
  const rowHtml = (s) => {
    const st = stockState(s);
    const form = f?.key === s.key ? stockForm(s, st, f.mode) : '';
    const status = st ? `<span class="n">${esc(fmtStock(s, st))}<small>${esc(untilText(st, s))}${isLow(s, st) && st.left > 0 ? ' · da ricomprare' : ''}</small></span>`
      : '<span class="n"><small>non ancora segnata</small></span>';
    return `<li class="stock ${isLow(s, st) ? 'low' : ''}">
      <div class="stock-head"><b>${esc(s.name)}</b>${status}</div>
      ${form || `<div class="stock-btns"><button class="sec small" data-act="stock-open" data-key="${esc(s.key)}" data-mode="add">+ Ho comprato</button>
        ${st ? `<button class="link" data-act="stock-open" data-key="${esc(s.key)}" data-mode="set">correggi</button>` : ''}</div>`}
    </li>`;
  };
  return `<section class="card"><h3>📦 Scorte</h3>
    <p class="hint">Segna quanto compri: l'app scala ogni pasto segnato e ti avvisa prima che finisca.</p>
    <ul class="stock-list">${items.map(rowHtml).join('')}</ul>
    ${orderBox()}</section>`;
}

// quanto si spende: speso davvero (mese per mese) e costo stimato della dieta con i prezzi dell'ultimo acquisto
function spendCard() {
  const paid = liveEvents().filter((e) => e.kind === 'stock' && num(e.data?.price) > 0);
  const monthKey = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  const monthName = (k) => { const [y, m] = k.split('-').map(Number); return `${MESI[m - 1]} ${y}`; };
  const byMonth = new Map();
  paid.forEach((e) => { const k = monthKey(e.created_at); byMonth.set(k, (byMonth.get(k) || 0) + num(e.data.price)); });
  const months = [...byMonth].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 6);
  // giorni del mese (il mese in corso: fino a oggi)
  const daysOf = (k) => {
    const [y, m] = k.split('-').map(Number); const now = new Date();
    if (y === now.getFullYear() && m === now.getMonth() + 1) return now.getDate();
    return new Date(y, m, 0).getDate();
  };
  // media: tutto lo speso diviso i giorni dal primo acquisto con prezzo (almeno 4 settimane, sennò è troppo presto)
  const first = paid.map((e) => e.day).sort()[0];
  const span = first ? Math.round((parseDay(dayStr()) - parseDay(first)) / 864e5) + 1 : 0;
  const total = paid.reduce((a, e) => a + num(e.data.price), 0);
  const avg = span >= 28 ? { day: total / span, month: (total / span) * 30.44, from: first } : null;

  // stima: prezzo al grammo (o al pezzo) dell'ultimo acquisto con prezzo × quanto serve in una settimana
  const today = dayStr(); const est = []; const missing = [];
  for (const s of stockItems()) {
    const last = paid.filter((e) => e.data.key === s.key && num(e.data.qty) > 0).at(-1);
    const week = Array.from({ length: 7 }, (_, k) => dayNeed(addDays(today, k), s)).reduce((a, b) => a + b, 0);
    if (!week) continue;
    if (!last) { missing.push(s.name); continue; }
    est.push({ name: s.name, month: (num(last.data.price) / num(last.data.qty)) * week * 30.44 / 7 });
  }
  const estTot = est.reduce((a, x) => a + x.month, 0);
  const others = paid.filter((e) => e.data.key === '_spesa').slice(-30);
  const recent = paid.slice(-8).reverse();
  const form = state.stockForm?.mode === 'expense' ? `<div class="stock-form">
      <label>Cosa hai comprato<input id="ex-name" placeholder="es. frutta e verdura, olio di lino, Omegor"></label>
      <label class="inline">Quanto hai speso? <input id="ex-price" inputmode="decimal" aria-label="Euro spesi"> €</label>
      <div class="row"><button class="big ok" data-act="expense-save">Salva</button><button class="sec" data-act="stock-close">Annulla</button></div>
    </div>` : '<button class="sec small" data-act="expense-open">+ Altra spesa (frutta e verdura, olio, integratori…)</button>';

  return `<section class="card"><h3>💶 Quanto spendi</h3>
    ${est.length ? `<h3>Costo della dieta</h3><p>Con i prezzi dell'ultimo acquisto il cibo che mangia costa circa <b>${esc(fmtEur(estTot))} al mese</b> (${esc(fmtEur(estTot / 30.44))} al giorno)${others.length ? ', più le altre spese' : ''}.</p>
      <ul class="plain">${est.sort((a, b) => b.month - a.month).map((x) => `<li>${esc(x.name)}: ${esc(fmtEur(x.month))} al mese</li>`).join('')}</ul>` : ''}
    ${missing.length ? `<p class="hint">Per la stima manca il prezzo di: ${esc(missing.join(', ').toLowerCase())}. Scrivilo la prossima volta che tocchi "Ho comprato".</p>` : ''}
    ${months.length ? `<h3>Speso davvero</h3>
      ${avg ? `<p>In media <b>${esc(fmtEur(avg.month))} al mese</b> (${esc(fmtEur(avg.day))} al giorno), da ${esc(dayLabel(avg.from).toLowerCase())}.</p>` : ''}
      <ul class="plain">${months.map(([k, v]) => `<li><b>${esc(fmtEur(v))}</b> · ${esc(monthName(k))} <small>(${esc(fmtEur(v / daysOf(k)))} al giorno${k === monthKey(new Date().toISOString()) ? ', finora' : ''})</small></li>`).join('')}</ul>
      <p class="hint">Il mese in cui arriva la spedizione sembra più caro: per il costo vero al giorno guarda la stima qui sopra.</p>`
      : '<p class="hint">Quando segni un acquisto, scrivi anche quanto hai speso: qui vedrai il totale di ogni mese e la media.</p>'}
    ${recent.length ? `<details><summary>Ultimi acquisti</summary><ul class="plain">${recent.map((e) => `<li>${esc(dayLabel(e.day))} · ${esc(e.data.name)}${num(e.data.qty) ? ` (${esc(e.data.qty >= 1000 ? fmtG(e.data.qty) : fmtN(e.data.qty))}${e.data.qty < 1000 && !num(e.data.pack) && stockItems().find((s) => s.key === e.data.key)?.unit === 'g' ? ' g' : ''})` : ''}: <b>${esc(fmtEur(e.data.price))}</b> · ${esc(e.by_name)}
        <button class="link" data-act="undo" data-id="${esc(e.id)}">annulla</button></li>`).join('')}</ul></details>` : ''}
    ${form}
  </section>`;
}

function stockForm(s, st, mode) {
  const hint = STOCK_HINTS[s.key] || {};
  const pack = st?.pack || hint.pack || ''; const packName = st?.packName || hint.packName || 'pacchi';
  const units = s.unit === 'pz' ? [['pz', pieces(s)]] : [...(pack ? [['pack', packName]] : []), ['kg', 'kg'], ['g', 'g']];
  return `<div class="stock-form">
    <p>${mode === 'set' ? 'Quanto ne hai adesso, in tutto?' : 'Quanto hai comprato?'}</p>
    <div class="row"><input id="st-qty" inputmode="decimal" placeholder="es. ${s.unit === 'pz' ? '20' : pack ? '20' : '2'}" aria-label="Quantità">
      <select id="st-unit" aria-label="Unità">${units.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div>
    ${s.unit === 'g' ? `<label class="inline">${esc(packName[0].toUpperCase() + packName.slice(1))}: ognuno pesa <input id="st-pack" inputmode="decimal" value="${esc(pack)}" aria-label="Grammi di un pacco"> g</label>` : ''}
    ${mode === 'add' ? '<label class="inline">Quanto hai speso? <input id="st-price" inputmode="decimal" placeholder="facoltativo" aria-label="Euro spesi"> €</label>' : ''}
    <div class="row"><button class="big ok" data-act="stock-save" data-key="${esc(s.key)}" data-mode="${mode}">Salva</button>
      <button class="sec" data-act="stock-close">Annulla</button></div>
  </div>`;
}

// ---------- viste ----------
function header(title, sub = '') {
  return `<header class="top"><h1>${esc(title)}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</header>`;
}

const row = (text, name, note, pz) => `<li><span class="g ${pz ? 'pz' : ''}">${esc(text)}</span>
  <span class="n">${esc(name)}${note ? `<small>${esc(note)}</small>` : ''}</span></li>`;

function variantChips(f) {
  const name = f.it.name; const cur = state.pick.vars?.[name]; const l = lastVariant(name);
  return `<div class="variants"><p>Che tipo?${l ? ` <small>L'ultima volta: ${esc(l.v)} (${esc(dayLabel(l.day).toLowerCase())})</small>` : ''}</p>
    <div class="chips">${f.variants.map((v) => `<button class="chip ${v === cur ? 'on' : ''}" data-act="variant" data-name="${esc(name)}" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div></div>`;
}

// menu BARF pronto al posto del pasto: si sceglie quanto se ne dà (pacchetti da 500 g)
function readyBox(ready) {
  if (!ready) return `<button class="sec small ready-btn" data-act="ready" data-g="${Math.round(dailyTotal() / state.plan.meals.length)}">🥫 Ha mangiato un menu pronto (emergenza)</button>`;
  const opts = [[250, '½ pacchetto'], [Math.round(dailyTotal() / state.plan.meals.length), 'dose di un pasto'], [500, '1 pacchetto'], [750, '1 pacchetto e ½']];
  const seen = new Set();
  return `<div class="ready-box"><h3>🥫 Menu BARF pronto: quanto?</h3>
    <div class="chips">${opts.filter(([g]) => !seen.has(g) && seen.add(g)).map(([g, l]) => `<button class="chip ${g === ready ? 'on' : ''}" data-act="ready" data-g="${g}">${esc(fmtG(g))} <small>${esc(l)}</small></button>`).join('')}</div>
    <button class="link" data-act="ready" data-g="0">no, gli do il pasto normale</button></div>`;
}

function mealCard(m) {
  const today = dayStr(); const isToday = m.day === today;
  const key = `${m.day}:${m.i}`;
  const todo = m.flex.filter((f) => !f.givenBy);
  if (state.pick.key !== key) {
    state.pick = { key, names: new Set(m.last ? todo.map((f) => f.it.name) : []), vars: {}, opt: new Set() };
    todo.filter((f) => f.variants?.length).forEach((f) => { state.pick.vars[f.it.name] = nextVariant(f.it.name, f.variants); });
  }
  const optOn = (f) => state.pick.opt?.has(f.it.name);
  const inBowl = [...m.fixed.filter((f) => !f.opt || optOn(f)), ...todo.filter((f) => !f.extra && state.pick.names.has(f.it.name))];
  const totG = inBowl.reduce((a, f) => a + (f.g || 0), 0);
  const pcs = inBowl.filter((f) => f.g == null).map((f) => f.text);

  const pickBtn = (f) => `<button class="pick ${state.pick.names.has(f.it.name) ? 'on' : ''}" data-act="pick" data-name="${esc(f.it.name)}" aria-pressed="${state.pick.names.has(f.it.name)}">
      <span class="box">${state.pick.names.has(f.it.name) ? '✔' : ''}</span>
      <span>${f.extra ? `<b>${esc(f.it.name)}</b> · ${esc(f.text)}` : `<b>${esc(f.text)}</b> ${esc(f.it.name)}`}<small>${state.pick.names.has(f.it.name) ? 'lo metto in questo pasto' : 'tocca se lo metti in questo pasto'}</small></span>
    </button>${f.variants?.length && state.pick.names.has(f.it.name) ? variantChips(f) : ''}`;
  const optBtn = (f) => `<button class="pick ${optOn(f) ? 'on' : ''}" data-act="pick-opt" data-name="${esc(f.it.name)}" aria-pressed="${optOn(f)}">
      <span class="box">${optOn(f) ? '✔' : ''}</span>
      <span><b>${esc(f.text)}</b> ${esc(f.it.name)}<small>${optOn(f) ? 'la metto in questo pasto' : 'tocca quando la metti'}</small></span></button>`;
  const opts = m.fixed.filter((f) => f.opt); const fixedRows = m.fixed.filter((f) => !f.opt);
  const done = m.flex.filter((f) => f.givenBy);
  // menu pronto (emergenza): al posto degli ingredienti; restano da scegliere solo olio, kefir…
  const ready = num(state.pick.ready);
  const todoShown = ready ? todo.filter((f) => f.extra) : todo;
  const flexBox = m.flex.length ? `<div class="flex">
      ${todoShown.length ? `<h3>${ready ? 'Aggiungi anche?' : m.last ? 'Da dare ancora oggi' : 'A pranzo o a cena: tocca cosa metti adesso'}</h3>${todoShown.map(pickBtn).join('')}` : ''}
      ${!ready && m.last && todo.some((f) => !state.pick.names.has(f.it.name)) ? '<p class="warn">È l\'ultimo pasto: oggi non l\'ha ancora avuto.</p>' : ''}
      ${done.length ? `<div class="given-list"><h3>Già dato oggi</h3>${done.map((f) => `<p class="given">✔ ${esc(f.it.name)}${f.givenBy.data?.flexVar?.[f.it.name] ? ` (${esc(f.givenBy.data.flexVar[f.it.name])})` : ''} · ${esc(f.text)} <small>a ${esc(state.plan.meals[f.givenBy.slot]?.name.toLowerCase() || '')}, da ${esc(f.givenBy.by_name)}</small></p>`).join('')}</div>` : ''}
    </div>` : '';

  return `<section class="card now">
    <p class="when">${isToday ? 'Prossimo pasto' : 'Prossimo pasto: domani'}</p>
    <h2>${esc(m.meal.name)} <span class="time">ore ${esc(m.meal.time)}</span></h2>
    <p class="recipe">${esc(m.base?.name || 'Nessuna base proteica nel piano')}</p>
    ${ready || !opts.length ? '' : `<div class="flex opt"><h3>Metà a pranzo, metà a cena</h3>${opts.map(optBtn).join('')}</div>`}
    ${ready || !fixedRows.length ? '' : `${m.flex.length || opts.length ? '<h3 class="fixed-h">Sempre in questo pasto</h3>' : ''}<ul class="items">${fixedRows.map((f) => row(f.text, f.it.name, f.it.note, f.g == null)).join('')}</ul>`}
    ${isToday ? readyBox(ready) : ''}
    ${flexBox}
    <p class="tot">In ciotola: <b>${esc(fmtG(ready || totG))}</b>${ready ? ' di menu pronto' : pcs.length ? ` + ${esc(pcs.join(' + '))}` : ''}</p>
    ${m.extras.length ? `<div class="extras"><h3>Aggiungi anche</h3><ul>${m.extras.map((x) => `<li><b>${esc(x.qty)}</b> · ${esc(x.name)}</li>`).join('')}</ul></div>` : ''}
    ${isToday
      ? `<button class="big ok" data-act="done" data-day="${m.day}" data-slot="${m.i}" ${state.busy ? 'disabled' : ''}>✔ Fatto, l'ho dato io<br><small>${esc(state.me.name)}</small></button>`
      : '<p class="hint">Il pasto di domani si segna domani.</p>'}
  </section>`;
}

function viewAdesso() {
  const p = state.plan; const today = dayStr();
  const meals = p.meals.map((_, i) => mealPlan(today, i));
  const n = nextMeal();
  const allDone = meals.every((m) => m.done.length);
  const { base } = dayPlan(today);

  const timeline = `<section class="card">
    <h3>Oggi · ${esc(base?.name || '')} · ${esc(fmtG(dailyTotal()))} in tutto</h3>
    ${allDone ? '<p class="alldone">✅ Oggi ha già mangiato tutto</p>' : ''}
    <ul class="timeline">${meals.map((m) => {
      if (m.done.length) {
        const dbl = m.done.length > 1 ? `<span class="dbl">⚠ segnato ${m.done.length} volte: controllate che non abbia mangiato due volte</span>` : '';
        const flex = m.done.flatMap((e) => (e.data?.flex || []).map((n) => (e.data?.flexVar?.[n] ? `${n} (${e.data.flexVar[n]})` : n)));
        return `<li class="done"><span class="dot">✔</span><div><b>${esc(m.meal.name)}</b>: dato da <b>${m.done.map((d) => `${esc(d.by_name)} alle ${hhmm(d.created_at)}`).join(', ')}</b>
          ${m.done.some((e) => num(e.data?.ready)) ? `<small class="who">🥫 menu pronto, ${esc(fmtG(num(m.done.find((e) => num(e.data?.ready)).data.ready)))}</small>` : ''}
          ${flex.length ? `<small class="who">con ${esc(flex.join(' e ').toLowerCase())}</small>` : ''}${dbl}
          <button class="link" data-act="undo" data-id="${m.done.at(-1).id}">annulla</button></div></li>`;
      }
      return `<li><span class="dot">○</span><div><b>${esc(m.meal.name)}</b>: da dare (ore ${esc(m.meal.time)})</div></li>`;
    }).join('')}</ul>
    <button class="sec" data-act="go" data-to="note">✎ Scrivi una nota (appetito, feci, peso…)</button>
  </section>`;

  // le note di oggi stanno in alto, così chi apre l'app le vede subito; altrimenti l'ultima nota in fondo
  const notes = liveEvents().filter((e) => e.kind === 'note');
  const todayNotes = notes.filter((e) => e.day === today).reverse();
  const todayCard = todayNotes.length ? `<section class="card notes-today"><h3>✎ Note di oggi</h3>${todayNotes.map(noteHtml).join('')}</section>` : '';
  const noteCard = !todayNotes.length && notes.length ? `<section class="card"><h3>Ultima nota</h3>${noteHtml(notes.at(-1))}</section>` : '';

  return header(p.dog.name, `${GIORNI[weekday(today)]} ${parseDay(today).getDate()} ${MESI[parseDay(today).getMonth()]}`)
    + banners() + (allDone ? '' : mealCard(n)) + timeline + todayCard + stockAlertCard() + thawCard() + weeklyCard() + (allDone ? mealCard(n) : '') + noteCard;
}

function banners() {
  const b = [];
  if (state.plan.isExample && isAdmin()) b.push('<div class="banner">Piano di Weed di novembre 2026, inserito da Claude. Controllalo nella scheda <a href="#piano">Piano</a>.</div>');
  if (state.store.mode === 'local') b.push('<div class="banner muted">Versione di prova: per ora i dati restano solo su questo telefono.</div>');
  return b.join('');
}

// cosa togliere dal freezer oggi (per il giorno tra N giorni)
function thawCard() {
  const p = state.plan; const n = num(p.thawDays); if (!n) return '';
  const today = dayStr(); const target = addDays(today, n);
  const list = [];
  for (const it of dayPlan(target).items.filter((x) => x.frozen)) {
    const pack = num(it.pack);
    if (!pack) { list.push({ it, ...qtyOf(it) }); continue; }
    // pezzi congelati: si tira fuori un pezzo intero solo quando serve (conto dal lunedì)
    let before = 0; const mon = weekStart(target);
    for (let d = mon; d < target; d = addDays(d, 1)) dayPlan(d).items.filter((x) => x.name === it.name).forEach((x) => { before += qtyOf(x).g || 0; });
    const after = before + (qtyOf(it).g || 0);
    const pieces = Math.ceil(after / pack - 1e-9) - Math.ceil(before / pack - 1e-9);
    if (pieces > 0) list.push({ it, g: null, text: `${pieces} pezz${pieces > 1 ? 'i' : 'o'} da ${fmtG(pack)}` });
  }
  if (!list.length) return '';
  const done = liveEvents().find((e) => e.kind === 'thaw' && e.day === today);
  return `<section class="card thaw">
    <h3>🧊 Dal freezer al frigo</h3>
    <p>Oggi tira fuori quello che serve per <b>${esc(dayLabel(target).toLowerCase())}</b>:</p>
    <ul class="items">${list.map((x) => row(x.text, x.it.name, '', x.g == null)).join('')}</ul>
    ${done
      ? `<p class="alldone">✔ Fatto da ${esc(done.by_name)} alle ${hhmm(done.created_at)} <button class="link" data-act="undo" data-id="${done.id}">annulla</button></p>`
      : `<button class="big" data-act="thaw-done" data-for="${target}">✔ Fatto, è in frigo</button>`}
  </section>`;
}

// extra "N volte a settimana, giorni liberi" (es. uovo)
function weeklyCard() {
  const today = dayStr(); const mon = weekStart(today); const sun = addDays(mon, 6);
  const list = state.plan.extras.filter((x) => num(x.perWeek) > 0);
  if (!list.length) return '';
  return `<section class="card"><h3>Questa settimana</h3><ul class="timeline">${list.map((x) => {
    const given = liveEvents().filter((e) => e.kind === 'extra' && e.data?.extraId === x.id && e.day >= mon && e.day <= sun);
    const todayEv = given.find((e) => e.day === today);
    const ok = given.length >= num(x.perWeek);
    return `<li class="${ok ? 'done' : ''}"><span class="dot">${ok ? '✔' : '○'}</span><div>
      <b>${esc(x.name)}</b> (${esc(x.qty)}): <b>${given.length} di ${num(x.perWeek)}</b>
      ${given.length ? `<small class="who">${given.map((e) => `${GB[weekday(e.day)]} · ${esc(e.by_name)}`).join(', ')}</small>` : ''}
      ${todayEv ? `<button class="link" data-act="undo" data-id="${todayEv.id}">annulla oggi</button>`
        : ok ? '' : `<button class="sec small" data-act="extra-done" data-id="${esc(x.id)}">✔ Dato oggi</button>`}
    </div></li>`;
  }).join('')}</ul></section>`;
}

// --- note ---
const NOTE_CHIPS = {
  appetito: ['Ottimo', 'Normale', 'Scarso', 'Non ha mangiato'],
  feci: ['Normali', 'Morbide', 'Diarrea', 'Dure', 'Non fatte'],
  comportamento: ['Normale', 'Vivace', 'Abbattuto', 'Ha vomitato', 'Si gratta'],
};
const NOTE_LABEL = { appetito: 'Appetito', feci: 'Feci', comportamento: 'Comportamento' };

function noteHtml(e) {
  const d = e.data || {};
  const tags = Object.keys(NOTE_CHIPS).filter((k) => d[k]).map((k) => `<span class="tag">${NOTE_LABEL[k]}: ${esc(d[k])}</span>`).join('');
  const peso = d.peso ? `<span class="tag">Peso: ${esc(fmtN(d.peso))} kg</span>` : '';
  return `<div class="note"><p class="meta">${esc(dayLabel(e.day))} alle ${hhmm(e.created_at)} · ${esc(e.by_name)}</p>${peso}${tags}${d.testo ? `<p>${esc(d.testo)}</p>` : ''}</div>`;
}

function viewNote() {
  const nd = state.noteDraft;
  const groups = Object.entries(NOTE_CHIPS).map(([k, opts]) => `
    <fieldset><legend>${NOTE_LABEL[k]}</legend><div class="chips">
      ${opts.map((o) => `<button class="chip ${nd[k] === o ? 'on' : ''}" data-act="chip" data-k="${k}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}
    </div></fieldset>`).join('');
  const list = liveEvents().filter((e) => e.kind === 'note' && e.id !== state.savedNote).slice(-40).reverse();
  // appena salvata: la nota compare in cima, così si vede che è andata (e si può annullare)
  const saved = state.savedNote && liveEvents().find((e) => e.id === state.savedNote);
  const savedCard = saved ? `<section class="card saved"><h3>✔ Nota salvata: la vedono tutti</h3>${noteHtml(saved)}
      <button class="link" data-act="undo" data-id="${esc(saved.id)}">annulla questa nota</button></section>` : '';
  return header('Note', 'Per chi ti sostituisce e per il nutrizionista') + savedCard + `
    <section class="card">
      ${groups}
      <label>Peso di oggi (kg), se l'hai pesata<input id="note-peso" inputmode="decimal" placeholder="es. 28" value="${esc(nd.peso || '')}"></label>
      <label>Altro<textarea id="note-text" rows="3" placeholder="Es. ha lasciato metà trippa">${esc(nd.testo || '')}</textarea></label>
      <button class="big" data-act="save-note">Salva nota</button>
    </section>
    <section class="card"><h3>Note recenti</h3>${list.length ? list.map(noteHtml).join('') : '<p class="hint">Ancora nessuna nota.</p>'}</section>`;
}

// --- settimana ---
function viewSettimana() {
  const p = state.plan; const today = dayStr(); const mon = weekStart(today);
  const rows = GIORNI.map((g, wd) => {
    const day = addDays(mon, wd);
    const { base } = dayPlan(day);
    // pasti dimenticati: il puntino di un giorno passato (o di oggi) si tocca per segnarlo; il ✔ per annullarlo
    const done = p.meals.map((m, i) => {
      const ev = mealEvents(day).filter((e) => e.slot === i).at(-1);
      const lbl = `${m.name} di ${dayLabel(day).toLowerCase()}`;
      if (ev) return `<button class="cell-btn on" data-act="undo" data-id="${esc(ev.id)}" aria-label="${esc(lbl)}: dato da ${esc(ev.by_name)}">✔</button>`;
      if (day <= today) return `<button class="cell-btn" data-act="done-past" data-day="${day}" data-slot="${i}" aria-label="Segna ${esc(lbl)}">·</button>`;
      return '<span class="cell-btn">·</span>';
    }).join('');
    return `<tr class="${day === today ? 'today' : ''}"><th>${GB[wd]}<small>${parseDay(day).getDate()}</small></th>
      <td>${esc(base?.name || '—')}</td><td class="c">${done}</td></tr>`;
  }).join('');

  // spesa: somma delle quantità del piano su 7 giorni (nessun calcolo nutrizionale)
  const tot = new Map(); const pcs = new Map(); let unknown = false;
  for (let wd = 0; wd < 7; wd++) {
    dayPlan(addDays(mon, wd)).items.forEach((it) => {
      const k = it.name.trim(); const q = qtyOf(it);
      if (q.g != null) tot.set(k, (tot.get(k) || 0) + q.g);
      else if (it.mode === 'pz') { const kk = `${q.text} · ${k}`; pcs.set(kk, (pcs.get(kk) || 0) + 1); }
      else unknown = true;
    });
  }
  const grand = [...tot.values()].reduce((a, b) => a + b, 0);
  const extraCount = p.extras.map((x) => `<li><b>${num(x.perWeek) || (x.days || []).length} ×</b> ${esc(x.qty)} · ${esc(x.name)}</li>`).join('');
  const pesi = liveEvents().filter((e) => e.kind === 'note' && e.data?.peso).slice(-8).reverse();
  const lastPeso = pesi[0]?.data.peso;

  return header('Settimana', 'Menu, scorte e spesa') + `
    <section class="card"><div class="tablewrap"><table class="week">
      <thead><tr><th></th><th>Base proteica</th><th class="c">${p.meals.map((m) => esc(m.name[0])).join(' ')}</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
      <p class="hint">Pasto dimenticato? Tocca il <b>·</b> del giorno per segnarlo; tocca il <b>✔</b> per annullarlo.</p>
      ${dailyHint(p)}</section>
    ${stockCard()}
    ${spendCard()}
    <section class="card"><h3>Spesa per 7 giorni</h3>
      <ul class="items">${[...tot].map(([k, g]) => row(fmtG(g), k)).join('')}</ul>
      ${[...pcs].map(([k, n]) => `<p class="tot">+ ${n} × ${esc(k)}</p>`).join('')}
      <p class="tot">Totale: <b>${esc(fmtG(grand))}</b></p>
      ${unknown ? '<p class="warn">Alcuni ingredienti non hanno ancora i grammi: completali nel Piano.</p>' : ''}
      ${extraCount ? `<h3>Extra nella settimana</h3><ul class="plain">${extraCount}</ul>` : ''}
    </section>
    <section class="card"><h3>Peso e dose</h3>
      <p>Nel piano: <b>${esc(fmtN(p.dog.weightKg))} kg × ${esc(fmtN(p.dosePct, 2))}% = ${esc(fmtG(dailyTotal()))} al giorno</b></p>
      ${pesi.length ? `<ul class="plain">${pesi.map((e) => `<li><b>${esc(fmtN(e.data.peso))} kg</b> · ${esc(dayLabel(e.day))} · ${esc(e.by_name)}</li>`).join('')}</ul>`
        : '<p class="hint">Quando la pesi, scrivilo nelle <a href="#note">Note</a>.</p>'}
      ${lastPeso && num(lastPeso) !== num(p.dog.weightKg) ? (isAdmin()
        ? `<button class="sec" data-act="use-weight" data-kg="${esc(lastPeso)}">Usa ${esc(fmtN(lastPeso))} kg per calcolare la dose</button>`
        : `<p class="hint">Il nuovo peso lo vede ${esc(adminName())}: la dose la cambia solo l'amministratore.</p>`) : ''}
    </section>`;
}

// cosa c'è ogni giorno oltre alla base proteica: parte del pasto o in aggiunta
function dailyHint(p) {
  const inMeal = (p.everyDay || []).filter((it) => !isAdd(it));
  const added = [...(p.everyDay || []).filter(isAdd).map((it) => it.name), ...p.extras.map((x) => x.name)];
  const lc = (a) => esc(a.map((n) => n.toLowerCase()).join(', '));
  return (inMeal.length ? `<p class="hint">Ogni giorno nel pasto, oltre alla base: <b>${lc(inMeal.map((it) => (it.mode === 'pz' ? `${it.name} (${it.value})` : it.name)))}</b>.</p>` : '')
    + (added.length ? `<p class="hint">In aggiunta: ${lc(added)}.</p>` : '');
}

// --- piano (editor) ---
// Ogni base, ingrediente ed extra è una riga chiusa con il riassunto: si apre solo per modificarla.
const SPLIT_TXT = (sp, d) => (sp === 'any' ? 'a pranzo o a cena' : sp === 'half' || sp == null ? 'metà e metà' : 'solo a ' + (d.meals[+sp]?.name || '').toLowerCase());
const itemSummary = (it, d) => `${qtyOf(it, d).text} · ${SPLIT_TXT(it.split, d)}${isAdd(it) ? ' · in aggiunta' : ''}${it.frozen ? ' · 🧊' : ''}`;
const baseSummary = (b, d) => b.items.map((it) => `${it.name} ${qtyOf(it, d).text}`).join(' · ') || 'vuota';
const extraSummary = (x, d) => `${x.qty || '?'} · ${x.slot === 'any' ? 'pranzo o cena' : d.meals[x.slot]?.name || ''} · ${num(x.perWeek) ? `${num(x.perWeek)} volte a settimana` : (x.days || []).length === 7 ? 'ogni giorno' : (x.days || []).map((i) => GB[i]).join(' ') || 'mai'}`;

function fold(key, title, sum, body, sumPath) {
  return `<details class="ed" data-key="${esc(key)}" ${state.openEd.has(key) ? 'open' : ''}>
    <summary><span class="ed-t">${esc(title) || '<i>senza nome</i>'}</span><small ${sumPath ? `data-sum="${esc(sumPath)}"` : ''}>${esc(sum)}</small></summary>
    <div class="ed-body">${body}</div></details>`;
}

function itemFields(path, it, d) {
  const MODES = [['pct', '% della dose'], ['g', 'grammi fissi'], ['pz', 'pezzi']];
  const SPLITS = [['half', 'metà pranzo, metà cena'], ['any', 'a pranzo o a cena'], ...d.meals.map((m, i) => [String(i), 'solo a ' + m.name.toLowerCase()])];
  const list = path.split('.').slice(0, -1).join('.'); const idx = path.split('.').at(-1);
  const calc = it.mode === 'pct' ? `% = ${qtyOf(it, d).text}` : it.mode === 'g' ? 'g' : '';
  return `<label>Ingrediente<input data-path="${path}.name" value="${esc(it.name)}"></label>
    <label>Quantità</label>
    <div class="row">
      <select class="mode" data-path="${path}.mode" data-rerender aria-label="Tipo di quantità">${MODES.map(([k, l]) => `<option value="${k}" ${it.mode === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input class="gr ${it.mode === 'pz' ? 'wide' : ''}" data-path="${path}.value" value="${esc(it.value)}" ${it.mode === 'pz' ? 'placeholder="es. 1 ala di pollo"' : 'inputmode="decimal" data-num'} aria-label="Quantità">
      <span class="unit" data-calc="${path}">${esc(calc)}</span>
    </div>
    <label>Quando<select data-path="${path}.split" data-split>${SPLITS.map(([k, l]) => `<option value="${k}" ${String(it.split ?? 'half') === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <label class="switch"><input type="checkbox" data-path-bool="${path}.add" data-rerender ${isAdd(it) ? 'checked' : ''}> ➕ In aggiunta alla dose (non fa parte del pasto base, come frutta e verdura)</label>
    <label class="switch"><input type="checkbox" data-path-bool="${path}.frozen" data-rerender ${it.frozen ? 'checked' : ''}> 🧊 Sta nel freezer</label>
    ${it.frozen ? `<label class="inline">Congelato a pezzi da <input data-path="${path}.pack" value="${esc(it.pack || '')}" inputmode="decimal" data-num aria-label="Grammi di un pezzo"> g <small>(se vuoto: si scongela giorno per giorno)</small></label>` : ''}
    <label>Nota<input data-path="${path}.note" value="${esc(it.note || '')}" placeholder="facoltativa"></label>
    <button class="sec small danger" data-act="del-item" data-list="${list}" data-i="${idx}">Togli questo ingrediente</button>`;
}

function viewPiano() {
  if (!state.draft) state.draft = JSON.parse(JSON.stringify(state.plan));
  const d = state.draft;
  const inp = (path, val, attrs = '') => `<input data-path="${path}" value="${esc(val)}" ${attrs}>`;
  const baseOpts = (sel) => '<option value="">—</option>' + d.bases.map((b) => `<option value="${esc(b.id)}" ${b.id === sel ? 'selected' : ''}>${esc(b.name)}</option>`).join('');

  return header('Piano', 'Le dosi le decidete tu e il nutrizionista. L\'app fa solo i conti. Tocca una riga per modificarla.') + `
  <div id="editor">
    <section class="card"><h3>Dose del giorno</h3>
      <div class="dose">
        <label>Peso (kg) ${inp('dog.weightKg', d.dog.weightKg, 'inputmode="decimal" data-num')}</label>
        <span class="x">×</span>
        <label>% del peso ${inp('dosePct', d.dosePct, 'inputmode="decimal" data-num')}</label>
      </div>
      <p class="dosetot">= <b data-total>${esc(fmtG(dailyTotal(d)))}</b> al giorno</p>
      <p class="hint">Esempio: 3% di 27 kg = 810 g. Se ingrassa si abbassa la percentuale (2,8%, 2,7%…).</p>
    </section>

    <section class="card"><h3>La settimana</h3>
      <p class="hint">Che base proteica va in ogni giorno.</p>
      ${GIORNI.map((g, wd) => `<label class="wkrow"><span>${g}</span><select data-path="week.${wd}" data-rerender>${baseOpts(d.week[wd])}</select></label>`).join('')}
    </section>

    <section class="card"><h3>Basi proteiche</h3>
      <p class="hint">I tipi di giornata. Quantità per la giornata intera.</p>
      ${d.bases.map((b, bi) => fold(`base-${b.id}`, b.name, baseSummary(b, d), `
        <label>Nome<input class="title" data-path="bases.${bi}.name" value="${esc(b.name)}"></label>
        ${b.items.map((it, ii) => `<div class="item-ed">${fold(`base-${b.id}-${ii}`, it.name, itemSummary(it, d), itemFields(`bases.${bi}.items.${ii}`, it, d), `bases.${bi}.items.${ii}`)}</div>`).join('')}
        <button class="sec small" data-act="add-item" data-list="bases.${bi}.items">+ Ingrediente</button>
        <button class="sec small danger" data-act="del-base" data-i="${bi}">Elimina questa base</button>`, `bases.${bi}`)).join('')}
      <button class="sec" data-act="add-base">+ Nuova base proteica</button>
    </section>

    <section class="card"><h3>Ogni giorno, oltre alla base proteica</h3>
      <p class="hint">Parte del pasto (es. osso polposo) o in aggiunta alla dose (es. frutta e verdura): si sceglie dentro ogni riga.</p>
      ${(d.everyDay || []).map((it, ii) => fold(`every-${ii}`, it.name, itemSummary(it, d), itemFields(`everyDay.${ii}`, it, d), `everyDay.${ii}`)).join('')}
      <button class="sec small" data-act="add-item" data-list="everyDay">+ Ingrediente</button>
    </section>

    <section class="card"><h3>Integratori ed extra</h3>
      ${d.extras.map((x, xi) => fold(`extra-${x.id}`, x.name, extraSummary(x, d), `
        <label>Cosa<input data-path="extras.${xi}.name" value="${esc(x.name)}"></label>
        <label>Quantità<input data-path="extras.${xi}.qty" value="${esc(x.qty)}" placeholder="es. 1 cucchiaio"></label>
        <label>Tipi a rotazione (separati da virgola)<input data-path="extras.${xi}.variants" data-csv value="${esc((x.variants || []).join(', '))}" placeholder="es. cocco, lino, mais (facoltativo)"></label>
        <label>In quale pasto<select data-path="extras.${xi}.slot" data-split><option value="any" ${x.slot === 'any' ? 'selected' : ''}>a pranzo o a cena (si sceglie al pasto)</option>${d.meals.map((m, i) => `<option value="${i}" ${x.slot === i ? 'selected' : ''}>solo a ${esc(m.name.toLowerCase())}</option>`).join('')}</select></label>
        <p class="lbl">In quali giorni</p>
        <div class="days">${GB.map((g, wd) => `<label class="day"><input type="checkbox" data-extra-day="${xi}" value="${wd}" ${(x.days || []).includes(wd) ? 'checked' : ''}>${g}</label>`).join('')}</div>
        <label class="inline">oppure, a giorni liberi: <input data-path="extras.${xi}.perWeek" value="${esc(x.perWeek || '')}" inputmode="numeric" data-num aria-label="Volte a settimana"> volte a settimana</label>
        <button class="sec small danger" data-act="del-extra" data-i="${xi}">Togli questo extra</button>`)).join('')}
      <button class="sec small" data-act="add-extra">+ Aggiungi extra</button>
    </section>

    <section class="card"><h3>Altro</h3>
      ${fold('meals', 'Pasti e orari', d.meals.map((m) => `${m.name} ${m.time}`).join(' · '), `
        ${d.meals.map((m, i) => `<div class="row">
          <input data-path="meals.${i}.name" value="${esc(m.name)}" aria-label="Nome pasto">
          <input type="time" data-path="meals.${i}.time" value="${esc(m.time)}" aria-label="Ora">
          ${d.meals.length > 1 ? `<button class="icon" data-act="del-meal" data-i="${i}" aria-label="Togli pasto">✕</button>` : ''}
        </div>`).join('')}
        <button class="sec small" data-act="add-meal">+ Aggiungi pasto</button>`)}
      ${fold('dog', 'Il cane e il freezer', `${d.dog.name} · scongela ${d.thawDays ?? 2} giorni prima`, `
        <label>Nome ${inp('dog.name', d.dog.name)}</label>
        <label>Note ${inp('dog.info', d.dog.info)}</label>
        <label>Togli dal freezer quanti giorni prima? ${inp('thawDays', d.thawDays ?? 2, 'inputmode="numeric" data-num')}</label>`)}
      ${fold('rules', 'Regole e alimenti vietati', (d.rules || '').split('\n')[0], `<textarea rows="8" data-path="rules">${esc(d.rules || '')}</textarea>`)}
    </section>
  </div>
  <div class="savebar"><button class="big ok" data-act="save-plan">Salva piano</button>
    <button class="sec" data-act="discard-plan">Annulla</button></div>`;
}

// --- famiglia / impostazioni ---
function viewFamiglia() {
  const cloud = state.store.mode === 'cloud';
  const link = cloud && state.family ? `${location.origin}${location.pathname}#unisciti?f=${state.family.id}&c=${state.family.code}` : '';
  return header('Famiglia', cloud ? esc(state.family?.name || '') : 'Versione di prova') + `
    <section class="card"><h3>Su questo telefono</h3>
      <label>Il tuo nome <input id="me-name" value="${esc(state.me.name)}"></label>
      <button class="sec" data-act="save-me">Salva nome</button>
      <label class="switch"><input type="checkbox" id="simple" ${state.simple ? 'checked' : ''}> Modalità semplice (testo grande, solo l'essenziale)</label>
    </section>
    ${cloud ? `<section class="card"><h3>Invita la famiglia</h3>
      <p>Manda questo link agli altri. Lo aprono, scrivono il nome e sono dentro.</p>
      <input readonly value="${esc(link)}" id="invite">
      <button class="big" data-act="share" data-link="${esc(link)}">Condividi il link</button>
      <h3>Chi c'è</h3><ul class="plain">${state.members.map((m) => `<li>${esc(m.display_name)} <small>(${esc(ROLE_TXT[m.role] || m.role)})</small></li>`).join('')}</ul>
    </section>
    ${isAdmin() ? `<section class="card"><h3>Sei l'amministratore</h3>
      <p>Solo tu puoi cambiare il piano, le percentuali e il peso. Gli altri segnano pasti e note.</p>
      <p class="hint">Se cambi telefono, o vuoi usare anche un tablet, apri lì questo link. <b>Non mandarlo agli altri</b>: chi lo apre può cambiare il piano.</p>
      <button class="sec" data-act="share" data-link="${esc(link + '&a=' + state.family.admin)}" data-admin="1">Copia il link da amministratore</button>
    </section>` : `<section class="card"><h3>Il piano</h3><p>Il piano e le dosi li cambia solo <b>${esc(adminName())}</b>. Tu puoi segnare pasti e note.</p></section>`}`
    : '<section class="card"><h3>Condivisione</h3><p>Per ora i dati restano su questo telefono. La condivisione con la famiglia è il prossimo passo.</p></section>'}
    <section class="card"><h3>Il piano</h3><div class="rules">${esc(state.plan.rules || '').replace(/\n/g, '<br>')}</div></section>
    <section class="card"><h3>Dati</h3>
      <button class="sec" data-act="export">Scarica una copia dei dati (JSON)</button>
      ${isAdmin() ? '<label class="sec filebtn">Carica un piano da file<input type="file" accept="application/json" id="import"></label>' : ''}
      ${state.store.clearEvents ? '<button class="sec danger" data-act="clear-events">Ricomincia da zero (cancella le prove)</button>' : ''}
    </section>`;
}

// --- primo accesso ---
function viewWelcome() {
  const cloud = state.store.mode === 'cloud';
  if (route().path === 'unisciti' && cloud) {
    return `<div class="welcome"><h1>🐕 Pappa del cane</h1><p>${route().q.a ? 'Link da amministratore: su questo telefono potrai cambiare il piano.' : 'Ti hanno invitato a seguire il cane di famiglia.'}</p>
      <label>Come ti chiami?<input id="w-name" autocomplete="given-name" placeholder="Es. Anna"></label>
      <button class="big ok" data-act="join">Entra</button>${errorBox()}</div>`;
  }
  if (cloud && !state.family) {
    return `<div class="welcome"><h1>🐕 Pappa del cane</h1>
      <p>Sei chi si occupa del cane? Crea la famiglia, poi manda il link agli altri.</p>
      <label>Come ti chiami?<input id="w-name" placeholder="Es. Fiore"></label>
      <label>Nome della famiglia<input id="w-fam" placeholder="Es. Casa di Weed"></label>
      <button class="big ok" data-act="create">Crea la famiglia</button>
      ${errorBox()}
      <h2>Hai già un link?</h2>
      <p class="hint">La famiglia esiste già? Non crearne un'altra: incolla qui il link che hai ricevuto (o il tuo link da amministratore).
        Su iPhone serve per l'app aggiunta alla schermata Home.</p>
      <label>Link della famiglia<input id="w-link" inputmode="url" autocomplete="off" placeholder="https://…#unisciti?f=…"></label>
      <button class="big" data-act="paste-link">Entra con il link</button></div>`;
  }
  return `<div class="welcome"><h1>🐕 Pappa del cane</h1><p>Come ti chiami? Il nome compare quando segni un pasto.</p>
    <label>Il tuo nome<input id="w-name" placeholder="Es. Fiore"></label>
    <button class="big ok" data-act="local-start">Inizia</button></div>`;
}
const errorBox = () => (state.error ? `<p class="warn">${esc(state.error)}</p>` : '');

// ---------- render ----------
const TABS = [['adesso', '🍖', 'Adesso'], ['note', '✎', 'Note'], ['settimana', '📅', 'Settimana'], ['piano', '📋', 'Piano'], ['famiglia', '👪', 'Famiglia']];
const SIMPLE_TABS = ['adesso', 'note', 'famiglia'];

function render() {
  document.documentElement.classList.toggle('simple', state.simple);
  const app = $('#app');
  const needsWelcome = !state.me || (state.store.mode === 'cloud' && (!state.family || route().path === 'unisciti'));
  if (needsWelcome || !state.plan) {
    if (!state.plan && !needsWelcome) { app.innerHTML = '<p class="loading">Carico…</p>'; return; }
    app.innerHTML = viewWelcome(); $('#tabs').innerHTML = ''; return;
  }
  let { path } = route();
  const tabs = (state.simple ? TABS.filter((t) => SIMPLE_TABS.includes(t[0])) : TABS).filter((t) => t[0] !== 'piano' || isAdmin());
  if (!tabs.some((t) => t[0] === path)) path = 'adesso';
  if (path !== 'piano') state.draft = null;
  if (path !== 'note') state.savedNote = null;
  // non ridisegnare mentre si scrive nell'editor (aggiornamenti in tempo reale)
  if (path === 'piano' && app.dataset.view === 'piano' && document.activeElement?.closest('#editor')) return;
  const views = { adesso: viewAdesso, note: viewNote, settimana: viewSettimana, piano: viewPiano, famiglia: viewFamiglia };
  const y = app.dataset.view === path ? window.scrollY : 0;
  app.innerHTML = views[path]();
  app.dataset.view = path;
  window.scrollTo(0, y);
  $('#tabs').innerHTML = tabs.map(([k, i, l]) => `<a href="#${k}" class="${k === path ? 'on' : ''}"><span>${i}</span>${l}</a>`).join('');
}

// ---------- azioni ----------
const newEvent = (kind, day, slot, data) => ({ id: uid(), kind, day, slot, data, by_name: state.me.name, created_at: new Date().toISOString(), cancelled: false });
const newItem = () => ({ name: '', mode: 'g', value: '', split: 'half', frozen: false, note: '' });

async function act(el) {
  const a = el.dataset.act; const s = state.store; const s0 = s;
  try {
    switch (a) {
      case 'go': go(el.dataset.to); break;
      case 'variant': state.pick.vars = { ...state.pick.vars, [el.dataset.name]: el.dataset.v }; render(); break;
      case 'ready': state.pick.ready = num(el.dataset.g); render(); break;
      case 'pick-opt': {
        const n = el.dataset.name; state.pick.opt ||= new Set();
        if (state.pick.opt.has(n)) state.pick.opt.delete(n); else state.pick.opt.add(n);
        render(); break;
      }
      case 'pick': {
        const n = el.dataset.name;
        if (state.pick.names.has(n)) state.pick.names.delete(n); else state.pick.names.add(n);
        render(); break;
      }
      // pasto dimenticato (dalla tabella della settimana): l'ultimo pasto del giorno prende quello che mancava
      case 'done-past': {
        const day = el.dataset.day; const slot = +el.dataset.slot;
        const m = mealPlan(day, slot);
        const flexF = m.last ? m.flex.filter((f) => !f.givenBy) : [];
        const flexVar = {};
        flexF.filter((f) => f.variants?.length).forEach((f) => { flexVar[f.it.name] = nextVariant(f.it.name, f.variants); });
        const what = flexF.map((f) => f.it.name.toLowerCase()).join(', ');
        const art = /a$/i.test(m.meal.name.trim()) ? 'la' : 'il';
        if (!await ask(`Segnare che hai dato ${art} ${m.meal.name.toLowerCase()} di ${dayLabel(day).toLowerCase()} (${m.base?.name || ''})${what ? `, con ${what}` : ''}?`, 'Sì, segna', 'No')) return;
        await s.addEvent(newEvent('meal', day, slot, { base: m.base?.name || '', flex: flexF.map((f) => f.it.name), flexVar, late: true }));
        toast(`✔ Segnato: ${m.meal.name.toLowerCase()} di ${dayLabel(day).toLowerCase()}`); render(); break;
      }
      case 'done': {
        if (state.busy) return;
        const day = el.dataset.day; const slot = +el.dataset.slot;
        const m = mealPlan(day, slot);
        if (m.done.length && !await ask(`${m.meal.name}: già dato da ${m.done[0].by_name}. Segnarlo di nuovo?`)) return;
        const ready = num(state.pick.ready);
        const flex = m.flex.filter((f) => !f.givenBy && state.pick.names.has(f.it.name) && (!ready || f.extra)).map((f) => f.it.name);
        const skip = ready ? [] : m.fixed.filter((f) => f.opt && !state.pick.opt?.has(f.it.name)).map((f) => f.it.name);
        if (skip.length && !await ask(`Non hai spuntato: ${skip.map((x) => x.toLowerCase()).join(', ')}. Segno il pasto senza?`, 'Sì, senza', 'No, torno indietro')) return;
        const flexVar = {};
        m.flex.filter((f) => f.variants?.length && flex.includes(f.it.name)).forEach((f) => { if (state.pick.vars?.[f.it.name]) flexVar[f.it.name] = state.pick.vars[f.it.name]; });
        state.busy = true;
        if (navigator.vibrate) navigator.vibrate(40);
        const r = await s.addEvent(newEvent('meal', day, slot, { base: ready ? 'Menu BARF pronto' : m.base?.name || '', flex, flexVar, ...(skip.length ? { skip } : {}), ...(ready ? { ready } : {}) }));
        state.busy = false; state.pick = { key: '', names: new Set() };
        toast(r?.queued ? 'Segnato. Senza rete: lo invio appena torna.' : `✔ ${m.meal.name} segnato`);
        render(); break;
      }
      case 'stock-open': state.stockForm = { key: el.dataset.key, mode: el.dataset.mode }; render(); $('#st-qty')?.focus(); break;
      case 'stock-close': state.stockForm = null; render(); break;
      case 'stock-save': {
        const s = stockItems().find((x) => x.key === el.dataset.key); if (!s) return;
        const v = num($('#st-qty').value); const unit = $('#st-unit').value;
        const pack = num($('#st-pack')?.value) || 0;
        if (!(v >= 0) || ($('#st-qty').value.trim() === '')) return toast('Scrivi la quantità');
        if (unit === 'pack' && !pack) return toast('Scrivi quanto pesa un pacco');
        const qty = unit === 'kg' ? v * 1000 : unit === 'pack' ? v * pack : v;
        const st = stockState(s); const packName = st?.packName || STOCK_HINTS[s.key]?.packName || 'pacchi';
        const price = num($('#st-price')?.value) || 0;
        await s0.addEvent(newEvent('stock', dayStr(), null, { key: s.key, name: s.name, mode: el.dataset.mode, qty, ...(pack ? { pack, packName } : {}), ...(price > 0 ? { price } : {}) }));
        state.stockForm = null; toast(el.dataset.mode === 'set' ? `✔ ${s.name}: scorta corretta` : `✔ ${s.name}: acquisto segnato`); render(); break;
      }
      // altre spese che non sono scorte (frutta e verdura, olio, integratori…)
      case 'expense-open': state.stockForm = { key: '_spesa', mode: 'expense' }; render(); $('#ex-name')?.focus(); break;
      case 'expense-save': {
        const name = $('#ex-name').value.trim(); const price = num($('#ex-price').value);
        if (!name) return toast('Scrivi cosa hai comprato');
        if (!(price > 0)) return toast('Scrivi quanto hai speso');
        await s0.addEvent(newEvent('stock', dayStr(), null, { key: '_spesa', name, mode: 'expense', price }));
        state.stockForm = null; toast(`✔ Spesa segnata: ${fmtEur(price)}`); render(); break;
      }
      case 'extra-done': {
        const x = state.plan.extras.find((e) => e.id === el.dataset.id);
        await s.addEvent(newEvent('extra', dayStr(), null, { extraId: x.id, name: x.name }));
        toast(`✔ ${x.name} segnato`); break;
      }
      case 'thaw-done':
        await s.addEvent(newEvent('thaw', dayStr(), null, { forDay: el.dataset.for }));
        toast('✔ Segnato: è in frigo'); break;
      case 'undo':
        if (await ask('Vuoi annullare? Tornerà da fare.')) { await s.cancelEvent(el.dataset.id); toast('Annullato'); }
        break;
      case 'use-weight': {
        const kg = num(el.dataset.kg); const p = JSON.parse(JSON.stringify(state.plan));
        p.dog.weightKg = kg;
        if (!await ask(`Usare ${fmtN(kg)} kg? Con ${fmtN(p.dosePct, 2)}% la dose diventa ${fmtG(dailyTotal(p))} al giorno (ora è ${fmtG(dailyTotal())}).`)) return;
        await s.savePlan(p); toast('Dose aggiornata'); break;
      }
      case 'chip': {
        const { k, v } = el.dataset;
        state.noteDraft.testo = $('#note-text')?.value || '';
        state.noteDraft.peso = $('#note-peso')?.value || '';
        state.noteDraft[k] = state.noteDraft[k] === v ? undefined : v; render(); break;
      }
      case 'save-note': {
        const pesoTxt = $('#note-peso').value.trim();
        const data = { ...state.noteDraft, testo: $('#note-text').value.trim(), peso: pesoTxt ? num(pesoTxt) : undefined };
        if (!data.testo && !data.peso && !Object.keys(NOTE_CHIPS).some((k) => data[k])) { toast('Scegli almeno una voce o scrivi qualcosa'); return; }
        const ev = newEvent('note', dayStr(), null, data);
        await s.addEvent(ev);
        state.noteDraft = {}; state.savedNote = ev.id; toast('Nota salvata'); render(); window.scrollTo(0, 0); break;
      }
      // editor del piano
      case 'add-meal': state.draft.meals.push({ name: 'Pasto ' + (state.draft.meals.length + 1), time: '13:00' }); rerenderEditor(); break;
      case 'del-meal': {
        const i = +el.dataset.i; state.draft.meals.splice(i, 1);
        state.draft.extras.forEach((x) => { if (x.slot === 'any') return; if (x.slot === i) x.slot = 0; else if (x.slot > i) x.slot--; });
        const fix = (it) => { if (typeof it.split === 'number') it.split = it.split === i ? 'half' : it.split > i ? it.split - 1 : it.split; };
        state.draft.bases.forEach((b) => b.items.forEach(fix)); (state.draft.everyDay || []).forEach(fix);
        rerenderEditor(); break;
      }
      case 'add-base': { const id = shortId(); state.draft.bases.push({ id, name: 'Nuova base', items: [newItem()] }); state.openEd.add(`base-${id}`); state.openEd.add(`base-${id}-0`); rerenderEditor(); break; }
      case 'del-base': {
        const b = state.draft.bases[+el.dataset.i];
        if (!await ask(`Eliminare "${b.name}"?`)) return;
        state.draft.bases.splice(+el.dataset.i, 1);
        state.draft.week = state.draft.week.map((id) => (id === b.id ? '' : id)); rerenderEditor(); break;
      }
      case 'add-item': {
        const l = el.dataset.list; if (!getPath(state.draft, l)) setPath(state.draft, l, []);
        const arr = getPath(state.draft, l); arr.push(newItem());
        const m = l.match(/^bases\.(\d+)\.items$/);
        state.openEd.add(m ? `base-${state.draft.bases[+m[1]].id}-${arr.length - 1}` : `every-${arr.length - 1}`);
        rerenderEditor(); break;
      }
      case 'del-item': getPath(state.draft, el.dataset.list).splice(+el.dataset.i, 1); rerenderEditor(); break;
      case 'add-extra': { const id = shortId(); state.draft.extras.push({ id, name: '', qty: '', days: [0, 1, 2, 3, 4, 5, 6], slot: 0 }); state.openEd.add(`extra-${id}`); rerenderEditor(); break; }
      case 'del-extra': state.draft.extras.splice(+el.dataset.i, 1); rerenderEditor(); break;
      case 'save-plan': {
        const d = state.draft; delete d.isExample;
        await s.savePlan(d); state.draft = null; toast('Piano salvato'); go('adesso'); break;
      }
      case 'clear-events':
        if (!await ask('Cancellare tutti i pasti, le note e i promemoria segnati? Il piano resta com\'è.', 'Sì, cancella', 'No')) return;
        await s.clearEvents(); toast('Fatto: si riparte da zero'); go('adesso'); break;
      case 'discard-plan': state.draft = null; render(); toast('Modifiche annullate'); break;
      // famiglia
      case 'save-me': {
        const n = $('#me-name').value.trim(); if (!n) return;
        state.me.name = n; LS.set('me', state.me); toast('Nome salvato'); break;
      }
      case 'share': {
        const link = el.dataset.link;
        if (el.dataset.admin) { await navigator.clipboard.writeText(link).then(() => toast('Link da amministratore copiato'), () => prompt('Copia il link:', link)); break; }
        if (navigator.share) await navigator.share({ title: 'Pappa del cane', text: `Ecco il link per sapere cosa dare a ${state.plan.dog.name}:`, url: link }).catch(() => {});
        else { await navigator.clipboard.writeText(link); toast('Link copiato'); }
        break;
      }
      case 'export': {
        const blob = new Blob([JSON.stringify({ plan: state.plan, events: state.events }, null, 2)], { type: 'application/json' });
        const a2 = document.createElement('a'); a2.href = URL.createObjectURL(blob); a2.download = `barf-${state.plan.dog.name}-${dayStr()}.json`; a2.click();
        break;
      }
      // primo accesso
      case 'local-start': {
        const n = $('#w-name').value.trim(); if (!n) return toast('Scrivi il tuo nome');
        state.me = { name: n, role: 'principale' }; LS.set('me', state.me); go('adesso'); render(); break;
      }
      case 'create': {
        const n = $('#w-name').value.trim(); const f = $('#w-fam').value.trim() || 'Famiglia';
        if (!n) return toast('Scrivi il tuo nome');
        state.error = null; el.disabled = true;
        state.family = await s.createFamily(f, n); LS.set('family', state.family);
        state.me = { name: n, role: 'principale' }; LS.set('me', state.me);
        await s.open(state.family); go('famiglia'); break;
      }
      case 'paste-link': {
        const m = ($('#w-link').value || '').match(/unisciti\?([^\s#]+)/);
        const q = m && new URLSearchParams(m[1]);
        if (!q?.get('f') || !q.get('c')) return toast('Il link non sembra quello giusto: copialo di nuovo');
        state.error = null; go('unisciti?' + m[1]); render(); break;
      }
      case 'join': {
        const n = $('#w-name').value.trim(); if (!n) return toast('Scrivi il tuo nome');
        const { f, c, a: adm } = route().q; state.error = null; el.disabled = true;
        state.family = await s.joinFamily(f, c, n);
        // link da amministratore (un altro telefono di chi ha creato la famiglia)
        const admin = adm && await s.checkAdmin(state.family, adm);
        if (admin) state.family.admin = adm;
        LS.set('family', state.family);
        state.me = { name: n, role: admin ? 'principale' : 'sostituto' }; LS.set('me', state.me);
        state.simple = !admin; LS.set('simple', state.simple);
        if (admin) toast('Sei entrato come amministratore');
        await s.open(state.family); go('adesso'); break;
      }
    }
  } catch (err) {
    console.error(err); state.busy = false; state.error = err.message || String(err);
    toast('Errore: ' + state.error); render();
  }
}

function rerenderEditor() { $('#app').dataset.view = ''; document.activeElement?.blur(); render(); }

// aggiorna i conti dell'editor mentre si scrive, senza ridisegnare la pagina
function updateCalcs() {
  const d = state.draft; if (!d) return;
  const t = $('[data-total]'); if (t) t.textContent = fmtG(dailyTotal(d));
  document.querySelectorAll('[data-calc]').forEach((sp) => {
    const it = getPath(d, sp.dataset.calc);
    if (it?.mode === 'pct') sp.textContent = `% = ${qtyOf(it, d).text}`;
  });
  document.querySelectorAll('[data-sum]').forEach((sp) => {
    const o = getPath(d, sp.dataset.sum); if (!o) return;
    sp.textContent = o.items ? baseSummary(o, d) : itemSummary(o, d);
    const t = sp.previousElementSibling; if (t && o.name) t.textContent = o.name;
  });
}

// ---------- eventi ----------
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el) { e.preventDefault(); act(el); } });

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.path && state.draft) {
    let v = el.value;
    if ('num' in el.dataset) v = v.trim() === '' ? '' : num(v);
    if ('split' in el.dataset) v = /^\d+$/.test(v) ? +v : v;
    if ('csv' in el.dataset) v = v.split(',').map((x) => x.trim()).filter(Boolean);
    setPath(state.draft, el.dataset.path, v);
    updateCalcs();
  }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.extraDay !== undefined && state.draft) {
    const x = state.draft.extras[+el.dataset.extraDay]; const wd = +el.value;
    x.days = el.checked ? [...new Set([...(x.days || []), wd])].sort() : (x.days || []).filter((d) => d !== wd);
  }
  if (el.dataset.pathBool && state.draft) setPath(state.draft, el.dataset.pathBool, el.checked);
  if (el.dataset.rerender !== undefined && state.draft) rerenderEditor();
  if (el.id === 'simple') { state.simple = el.checked; LS.set('simple', state.simple); render(); }
  if (el.id === 'import' && el.files[0]) {
    el.files[0].text().then(async (t) => {
      try {
        const j = JSON.parse(t); const plan = j.plan || j;
        if (!plan.meals || !plan.bases || !plan.week) throw new Error('File non valido');
        if (!await ask(`Sostituire il piano attuale con quello di "${plan.dog?.name}"?`)) return;
        await state.store.savePlan(plan); toast('Piano caricato');
      } catch (err) { toast('Errore: ' + err.message); }
    });
  }
});
// ricorda quali righe dell'editor sono aperte
document.addEventListener('toggle', (e) => {
  const k = e.target.dataset?.key; if (!k) return;
  if (e.target.open) state.openEd.add(k); else state.openEd.delete(k);
}, true);
window.addEventListener('hashchange', render);
window.addEventListener('beforeunload', (e) => { if (state.draft && route().path === 'piano') e.preventDefault(); });
// ogni minuto (e a mezzanotte) aggiorna "cosa dare adesso", se non si sta scrivendo
setInterval(() => { if (!document.activeElement?.closest('#editor, textarea, input')) render(); }, 60_000);

// ---------- avvio ----------
async function start() {
  try {
    state.store = await createStore();
    state.store.onChange = () => { state.plan = state.store.plan; state.events = state.store.events; state.members = state.store.members; render(); };
    if (state.store.mode === 'local') await state.store.open();
    else if (state.family && route().path !== 'unisciti') {
      await state.store.open(state.family);
      // famiglia creata prima del codice amministratore: lo prende il telefono di chi l'ha creata
      if (!state.family.admin && state.me?.role === 'principale') {
        try { state.family.admin = await state.store.claimAdmin(); LS.set('family', state.family); render(); } catch { /* già preso o senza rete */ }
      }
    }
    else state.plan = null;
    if (state.store.mode === 'cloud' && (!state.family || route().path === 'unisciti')) $('#app').innerHTML = viewWelcome();
    else render();
  } catch (err) {
    console.error(err);
    $('#app').innerHTML = `<div class="welcome"><h1>Problema di avvio</h1><p class="warn">${esc(err.message)}</p><p>Controlla la connessione e riapri l'app.</p></div>`;
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}
start();
