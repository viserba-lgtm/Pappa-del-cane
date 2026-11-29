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
const hhmm = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dayLabel = (s) => {
  const t = dayStr();
  if (s === t) return 'Oggi';
  if (s === addDays(t, -1)) return 'Ieri';
  if (s === addDays(t, 1)) return 'Domani';
  const d = parseDay(s); return `${GIORNI[weekday(s)]} ${d.getDate()} ${MESI[d.getMonth()]}`;
};
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const fmtG = (g) => {
  if (g >= 1000) return (g / 1000).toLocaleString('it-IT', { maximumFractionDigits: 2 }) + ' kg';
  return g.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' g';
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));
const shortId = () => Math.random().toString(36).slice(2, 8);

// Quantità di un ingrediente: percentuale del totale del giorno, grammi fissi o pezzi.
// L'app fa solo il conto: percentuali e totale li decide il proprietario.
function qtyOf(it, plan = state.plan) {
  let { mode, value } = it;
  if (!mode) { // piani vecchi: solo "grams"
    value = it.grams;
    mode = typeof value === 'string' && value.trim() && !/^\d+([.,]\d+)?$/.test(value.trim()) ? 'pz' : 'g';
  }
  if (mode === 'pct') {
    const g = Math.round((num(value) / 100) * num(plan.dailyTotal) * 10) / 10;
    return { mode, value, g, text: fmtG(g) };
  }
  if (mode === 'g') {
    if (value === '' || value == null) return { mode, value, g: null, text: '? g' };
    const g = num(value); return { mode, value, g, text: fmtG(g) };
  }
  return { mode, value, g: null, text: String(value || '?') };
}
const weekStart = (day = dayStr()) => addDays(day, -weekday(day));

// ---------- stato ----------
const state = {
  store: null, plan: null, events: [], members: [],
  me: LS.get('me', null), // { name, role }
  family: LS.get('family', null), // { id, code, name } solo modalità cloud
  simple: LS.get('simple', false),
  draft: null, busy: false, error: null, noteDraft: {},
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

// ---------- logica dei pasti ----------
const liveEvents = () => state.events.filter((e) => !e.cancelled);

function slotsFor(day) {
  const p = state.plan; const wd = weekday(day);
  return p.meals.map((meal, i) => {
    const recipe = p.recipes.find((r) => r.id === p.rotation?.[wd]?.[i]) || null;
    const done = liveEvents().filter((e) => e.kind === 'meal' && e.day === day && e.slot === i);
    const extras = p.extras.filter((x) => x.slot === i && !x.perWeek && (x.days || []).includes(wd));
    return { day, i, meal, recipe, done, extras };
  });
}

function nextSlot() {
  const today = dayStr();
  const s = slotsFor(today).find((x) => !x.done.length);
  return s || slotsFor(addDays(today, 1))[0];
}

// ---------- viste ----------
function header(title, sub = '') {
  return `<header class="top"><div><h1>${esc(title)}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div></header>`;
}

function itemsList(recipe) {
  if (!recipe) return '<p class="warn">Nessuna ricetta per questo pasto nel piano.</p>';
  const qs = recipe.items.map((it) => qtyOf(it));
  const totG = qs.reduce((a, q) => a + (q.g || 0), 0);
  const pieces = qs.filter((q) => q.g == null).map((q) => q.text);
  return `<ul class="items">${recipe.items.map((it, i) => `
    <li><span class="g ${qs[i].g == null ? 'pz' : ''}">${esc(qs[i].text)}</span>
      <span class="n">${esc(it.name)}${it.note ? `<small>${esc(it.note)}</small>` : ''}</span></li>`).join('')}
    </ul>
    <p class="tot">Totale ciotola: <b>${esc(fmtG(totG))}</b>${pieces.length ? ` + ${esc(pieces.join(' + '))}` : ''}</p>`;
}

function extrasList(extras) {
  if (!extras.length) return '';
  return `<div class="extras"><h3>Aggiungi anche</h3><ul>${extras.map((x) => `<li><b>${esc(x.qty)}</b> · ${esc(x.name)}</li>`).join('')}</ul></div>`;
}

function steps(recipe) {
  const lines = (recipe?.howto || '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (!lines.length) return '';
  return `<details class="steps" ${state.simple ? 'open' : ''}><summary>Come si prepara</summary><ol>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ol></details>`;
}

function viewAdesso() {
  const p = state.plan; const n = nextSlot(); const today = dayStr();
  const todaySlots = slotsFor(today);
  const allDone = todaySlots.every((s) => s.done.length);

  const card = `
    <section class="card now">
      ${allDone ? '<p class="alldone">✅ Oggi ha già mangiato tutto</p>' : ''}
      <p class="when">${esc(n.day === today ? 'Prossimo pasto' : 'Prossimo pasto: domani')}</p>
      <h2>${esc(n.meal.name)} <span class="time">ore ${esc(n.meal.time)}</span></h2>
      <p class="recipe">${esc(n.recipe?.name || '')}</p>
      ${itemsList(n.recipe)}
      ${extrasList(n.extras)}
      ${steps(n.recipe)}
      ${n.day === today
        ? `<button class="big ok" data-act="done" data-day="${n.day}" data-slot="${n.i}" ${state.busy ? 'disabled' : ''}>✔ Fatto, l'ho dato io<br><small>${esc(state.me.name)}</small></button>`
        : `<p class="hint">Il pasto di domani si segna domani.</p>`}
    </section>`;

  const timeline = `
    <section class="card">
      <h3>Oggi</h3>
      <ul class="timeline">${todaySlots.map((s) => {
        if (s.done.length) {
          const dbl = s.done.length > 1 ? `<span class="dbl">⚠ segnato ${s.done.length} volte: controllate che non abbia mangiato due volte</span>` : '';
          return `<li class="done"><span class="dot">✔</span><div><b>${esc(s.meal.name)}</b> — dato da <b>${s.done.map((d) => `${esc(d.by_name)} alle ${hhmm(d.created_at)}`).join(', ')}</b>${dbl}
            <button class="link" data-act="undo" data-id="${s.done.at(-1).id}">annulla</button></div></li>`;
        }
        return `<li><span class="dot">○</span><div><b>${esc(s.meal.name)}</b> — da dare (ore ${esc(s.meal.time)})
          ${s.i !== n.i || n.day !== today ? `<button class="link" data-act="done" data-day="${today}" data-slot="${s.i}">segna fatto</button>` : ''}</div></li>`;
      }).join('')}</ul>
      <button class="sec" data-act="go" data-to="note">✎ Scrivi una nota (appetito, feci…)</button>
    </section>`;

  const lastNote = liveEvents().filter((e) => e.kind === 'note').at(-1);
  const noteCard = lastNote ? `<section class="card"><h3>Ultima nota</h3>${noteHtml(lastNote)}</section>` : '';

  return header(`${p.dog.name}`, `${GIORNI[weekday(today)]} ${parseDay(today).getDate()} ${MESI[parseDay(today).getMonth()]}`) + exampleBanner() + card + thawCard() + weeklyCard() + timeline + noteCard;
}

// cosa togliere dal freezer oggi (per il giorno tra N giorni)
function thawCard() {
  const p = state.plan; const n = num(p.thawDays); if (!n) return '';
  const today = dayStr(); const target = addDays(today, n);
  const tot = new Map(); const pcs = [];
  slotsFor(target).forEach((s) => s.recipe?.items.forEach((it) => {
    if (!it.frozen) return;
    const q = qtyOf(it);
    if (q.g != null) tot.set(it.name, (tot.get(it.name) || 0) + q.g); else pcs.push([q.text, it.name]);
  }));
  if (!tot.size && !pcs.length) return '';
  const done = liveEvents().find((e) => e.kind === 'thaw' && e.day === today);
  return `<section class="card thaw">
    <h3>🧊 Dal freezer al frigo</h3>
    <p>Oggi tira fuori quello che serve per <b>${esc(dayLabel(target).toLowerCase())}</b>:</p>
    <ul class="items">${[...tot].map(([k, g]) => `<li><span class="g">${esc(fmtG(g))}</span><span class="n">${esc(k)}</span></li>`).join('')}
      ${pcs.map(([t, k]) => `<li><span class="g pz">${esc(t)}</span><span class="n">${esc(k)}</span></li>`).join('')}</ul>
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

function exampleBanner() {
  const b = [];
  if (state.plan.isExample) b.push(`<div class="banner">Piano di Weed di novembre 2026 (750 g al giorno), inserito da Claude. Controllalo nella scheda <a href="#piano">Piano</a>.</div>`);
  if (state.store.mode === 'local') b.push(`<div class="banner muted">Versione di prova: per ora i dati restano solo su questo telefono.</div>`);
  return b.join('');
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
  const peso = d.peso ? `<span class="tag">Peso: ${esc(String(d.peso).replace('.', ','))} kg</span>` : '';
  return `<div class="note"><p class="meta">${esc(dayLabel(e.day))} alle ${hhmm(e.created_at)} · ${esc(e.by_name)}</p>${peso}${tags}${d.testo ? `<p>${esc(d.testo)}</p>` : ''}</div>`;
}

function viewNote() {
  const nd = state.noteDraft;
  const groups = Object.entries(NOTE_CHIPS).map(([k, opts]) => `
    <fieldset><legend>${NOTE_LABEL[k]}</legend><div class="chips">
      ${opts.map((o) => `<button class="chip ${nd[k] === o ? 'on' : ''}" data-act="chip" data-k="${k}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}
    </div></fieldset>`).join('');
  const list = liveEvents().filter((e) => e.kind === 'note').slice(-40).reverse();
  return header('Note', 'Per chi ti sostituisce e per il nutrizionista') + `
    <section class="card">
      ${groups}
      <label>Peso di oggi (kg), se l'hai pesata<input id="note-peso" inputmode="decimal" placeholder="es. 28" value="${esc(nd.peso || '')}"></label>
      <label>Altro<textarea id="note-text" rows="3" placeholder="Es. ha lasciato metà trippa">${esc(nd.testo || '')}</textarea></label>
      <button class="big" data-act="save-note">Salva nota</button>
    </section>
    <section class="card"><h3>Note recenti</h3>${list.length ? list.map((e) => `${noteHtml(e)}`).join('') : '<p class="hint">Ancora nessuna nota.</p>'}</section>`;
}

// --- settimana ---
function viewSettimana() {
  const p = state.plan; const today = dayStr();
  const monday = addDays(today, -weekday(today));
  const rows = GIORNI.map((g, wd) => {
    const day = addDays(monday, wd);
    const slots = slotsFor(day);
    return `<tr class="${day === today ? 'today' : ''}"><th>${GB[wd]}<small>${parseDay(day).getDate()}</small></th>
      ${slots.map((s) => `<td>${s.done.length ? '✔ ' : ''}${esc(s.recipe?.name || '—')}${s.extras.length ? `<small>+ ${s.extras.map((x) => esc(x.name.split(' (')[0])).join(', ')}</small>` : ''}</td>`).join('')}</tr>`;
  }).join('');

  // lista della spesa: somma dei grammi del piano su 7 giorni (nessun calcolo nutrizionale)
  const tot = new Map(); const pcs = new Map(); let unknown = false;
  p.rotation.forEach((day) => day.forEach((rid) => {
    const r = p.recipes.find((x) => x.id === rid); if (!r) return;
    r.items.forEach((it) => {
      const k = it.name.trim(); const q = qtyOf(it);
      if (q.g != null) tot.set(k, (tot.get(k) || 0) + q.g);
      else if (q.mode === 'pz') { const kk = `${q.text} · ${k}`; pcs.set(kk, (pcs.get(kk) || 0) + 1); }
      else unknown = true;
    });
  }));
  const extraCount = p.extras.map((x) => `<li><b>${num(x.perWeek) || (x.days || []).length} ×</b> ${esc(x.qty)} · ${esc(x.name)}</li>`).join('');
  const pesi = liveEvents().filter((e) => e.kind === 'note' && e.data?.peso).slice(-8).reverse();
  const grand = [...tot.values()].reduce((a, b) => a + b, 0);

  return header('Settimana', 'Menu a rotazione e spesa') + `
    <section class="card"><div class="tablewrap"><table class="week">
      <thead><tr><th></th>${p.meals.map((m) => `<th>${esc(m.name)}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody></table></div></section>
    <section class="card"><h3>Spesa per 7 giorni</h3>
      <ul class="items">${[...tot.entries()].map(([k, g]) => `<li><span class="g">${esc(fmtG(g))}</span><span class="n">${esc(k)}</span></li>`).join('')}</ul>
      ${[...pcs].map(([k, n]) => `<p class="tot">+ ${n} × ${esc(k)}</p>`).join('')}
      <p class="tot">Totale: <b>${esc(fmtG(grand))}</b></p>
      ${unknown ? '<p class="warn">Alcuni ingredienti non hanno ancora i grammi: completali nel Piano.</p>' : ''}
      ${extraCount ? `<h3>Extra nella settimana</h3><ul class="plain">${extraCount}</ul>` : ''}
    </section>
    <section class="card"><h3>Peso</h3>
      ${pesi.length ? `<ul class="plain">${pesi.map((e) => `<li><b>${esc(String(e.data.peso).replace('.', ','))} kg</b> · ${esc(dayLabel(e.day))}</li>`).join('')}</ul>`
        : `<p class="hint">Nel piano: ${esc(String(p.dog.weightKg).replace('.', ','))} kg. Quando la pesi, scrivilo nelle <a href="#note">Note</a>.</p>`}
    </section>`;
}

// --- piano (editor) ---
function viewPiano() {
  if (!state.draft) {
    state.draft = JSON.parse(JSON.stringify(state.plan));
    state.draft.recipes.forEach((r) => r.items.forEach((it) => {
      if (!it.mode) { const q = qtyOf(it, state.draft); it.mode = q.mode; it.value = q.value ?? ''; delete it.grams; }
    }));
    state.draft.dailyTotal ??= '';
    state.draft.thawDays ??= 2;
  }
  const d = state.draft;
  const MODES = [['pct', '% del totale'], ['g', 'grammi fissi'], ['pz', 'pezzi']];
  const recipeOpts = (sel) => `<option value="">—</option>` + d.recipes.map((r) => `<option value="${esc(r.id)}" ${r.id === sel ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
  const inp = (path, val, attrs = '') => `<input data-path="${path}" value="${esc(val)}" ${attrs}>`;

  return header('Piano del nutrizionista', 'Le dosi le decidete tu e il nutrizionista. L\'app fa solo il conto delle percentuali.') + `
  <div id="editor">
    <section class="card"><h3>Il cane</h3>
      <label>Nome ${inp('dog.name', d.dog.name)}</label>
      <label>Peso (kg) ${inp('dog.weightKg', d.dog.weightKg, 'inputmode="decimal" data-num')}</label>
      <label>Note ${inp('dog.info', d.dog.info)}</label>
    </section>

    <section class="card"><h3>Dose del giorno</h3>
      <label>Totale al giorno (g) ${inp('dailyTotal', d.dailyTotal, 'inputmode="decimal" data-num')}</label>
      <p class="hint">Gli ingredienti in "% del totale" si ricalcolano da qui. Per esempio il 30% di 750 g fa 225 g. Il totale lo decidete tu e il nutrizionista.</p>
      <label>Togli dal freezer quanti giorni prima? ${inp('thawDays', d.thawDays, 'inputmode="numeric" data-num')}</label>
    </section>

    <section class="card"><h3>Pasti al giorno</h3>
      ${d.meals.map((m, i) => `<div class="row">
        <input data-path="meals.${i}.name" value="${esc(m.name)}" aria-label="Nome pasto">
        <input type="time" data-path="meals.${i}.time" value="${esc(m.time)}" aria-label="Ora">
        ${d.meals.length > 1 ? `<button class="icon" data-act="del-meal" data-i="${i}" aria-label="Togli pasto">✕</button>` : ''}
      </div>`).join('')}
      <button class="sec" data-act="add-meal">+ Aggiungi pasto</button>
    </section>

    <section class="card"><h3>Ricette (dosi per un pasto)</h3>
      ${d.recipes.map((r, ri) => `<div class="recipe-ed">
        <div class="row"><input class="title" data-path="recipes.${ri}.name" value="${esc(r.name)}" aria-label="Nome ricetta">
          <button class="icon" data-act="del-recipe" data-i="${ri}" aria-label="Elimina ricetta">🗑</button></div>
        ${r.items.map((it, ii) => `<div class="row item">
          <input class="iname" data-path="recipes.${ri}.items.${ii}.name" value="${esc(it.name)}" aria-label="Ingrediente" placeholder="ingrediente">
          <button class="icon" data-act="del-item" data-r="${ri}" data-i="${ii}" aria-label="Togli ingrediente">✕</button>
          <select class="mode" data-path="recipes.${ri}.items.${ii}.mode" data-rerender aria-label="Tipo di quantità">${MODES.map(([k, l]) => `<option value="${k}" ${it.mode === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <input class="gr" data-path="recipes.${ri}.items.${ii}.value" value="${esc(it.value)}" ${it.mode === 'pz' ? 'placeholder="es. 1 ala di pollo"' : 'inputmode="decimal" data-num'} aria-label="Quantità">
          <span class="unit" data-calc="${ri}.${ii}">${it.mode === 'pct' ? `% = ${esc(qtyOf(it, d).text)}` : it.mode === 'g' ? 'g' : ''}</span>
          <label class="day frz"><input type="checkbox" data-path-bool="recipes.${ri}.items.${ii}.frozen" ${it.frozen ? 'checked' : ''}>🧊 freezer</label>
          <input class="itnote" data-path="recipes.${ri}.items.${ii}.note" value="${esc(it.note || '')}" placeholder="nota (facoltativa)" aria-label="Nota">
        </div>`).join('')}
        <button class="sec small" data-act="add-item" data-r="${ri}">+ Ingrediente</button>
        <label>Come si prepara (un passo per riga)<textarea rows="4" data-path="recipes.${ri}.howto">${esc(r.howto || '')}</textarea></label>
      </div>`).join('')}
      <button class="sec" data-act="add-recipe">+ Nuova ricetta</button>
    </section>

    <section class="card"><h3>Rotazione settimanale</h3><div class="tablewrap"><table class="week">
      <thead><tr><th></th>${d.meals.map((m) => `<th>${esc(m.name)}</th>`).join('')}</tr></thead>
      <tbody>${GB.map((g, wd) => `<tr><th>${g}</th>${d.meals.map((m, i) => `<td><select data-path="rotation.${wd}.${i}">${recipeOpts(d.rotation[wd]?.[i])}</select></td>`).join('')}</tr>`).join('')}</tbody>
    </table></div></section>

    <section class="card"><h3>Integratori ed extra</h3>
      ${d.extras.map((x, xi) => `<div class="extra-ed">
        <div class="row"><input data-path="extras.${xi}.name" value="${esc(x.name)}" aria-label="Cosa">
          <button class="icon" data-act="del-extra" data-i="${xi}" aria-label="Togli">✕</button></div>
        <div class="row"><input data-path="extras.${xi}.qty" value="${esc(x.qty)}" aria-label="Quantità" placeholder="quantità">
          <select data-path="extras.${xi}.slot" data-num aria-label="Pasto">${d.meals.map((m, i) => `<option value="${i}" ${x.slot === i ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>
        <div class="days">${GB.map((g, wd) => `<label class="day"><input type="checkbox" data-extra-day="${xi}" value="${wd}" ${(x.days || []).includes(wd) ? 'checked' : ''}>${g}</label>`).join('')}</div>
        <label class="perweek">oppure, a giorni liberi: <input data-path="extras.${xi}.perWeek" value="${esc(x.perWeek || '')}" inputmode="numeric" data-num aria-label="Volte a settimana"> volte a settimana</label>
      </div>`).join('')}
      <button class="sec" data-act="add-extra">+ Aggiungi extra</button>
    </section>

    <section class="card"><h3>Regole generali e alimenti vietati</h3>
      <textarea rows="6" data-path="rules">${esc(d.rules || '')}</textarea>
    </section>
  </div>
  <div class="savebar"><button class="big ok" data-act="save-plan">Salva piano</button>
    <button class="sec" data-act="discard-plan">Annulla</button></div>`;
}

// --- famiglia / impostazioni ---
function viewFamiglia() {
  const cloud = state.store.mode === 'cloud';
  const link = cloud && state.family ? `${location.origin}${location.pathname}#unisciti?f=${state.family.id}&c=${state.family.code}` : '';
  return header('Famiglia', cloud ? esc(state.family?.name || '') : 'Modalità prova') + `
    <section class="card"><h3>Su questo telefono</h3>
      <label>Il tuo nome <input id="me-name" value="${esc(state.me.name)}"></label>
      <button class="sec" data-act="save-me">Salva nome</button>
      <label class="switch"><input type="checkbox" id="simple" ${state.simple ? 'checked' : ''}> Modalità semplice (testo grande, solo l'essenziale)</label>
    </section>
    ${cloud ? `<section class="card"><h3>Invita la famiglia</h3>
      <p>Manda questo link agli altri. Lo aprono, scrivono il nome e sono dentro.</p>
      <input readonly value="${esc(link)}" id="invite">
      <button class="big" data-act="share" data-link="${esc(link)}">Condividi il link</button>
      <h3>Chi c'è</h3><ul class="plain">${state.members.map((m) => `<li>${esc(m.display_name)} <small>(${esc(m.role)})</small></li>`).join('')}</ul>
    </section>` : `<section class="card"><h3>Condivisione</h3><p>In modalità prova i dati restano su questo telefono. Per condividerli con la famiglia segui il <b>LEGGIMI</b>: serve un progetto Supabase gratuito (10 minuti).</p></section>`}
    <section class="card"><h3>Il piano</h3><div class="rules">${esc(state.plan.rules || '').replace(/\n/g, '<br>')}</div></section>
    <section class="card"><h3>Dati</h3>
      <button class="sec" data-act="export">Scarica una copia dei dati (JSON)</button>
      <label class="sec filebtn">Carica un piano da file<input type="file" accept="application/json" id="import"></label>
    </section>`;
}

// --- primo accesso ---
function viewWelcome() {
  const cloud = state.store.mode === 'cloud';
  const r = route();
  if (r.path === 'unisciti' && cloud) {
    return `<div class="welcome"><h1>🐕 Pappa del cane</h1><p>Ti hanno invitato a seguire il cane di famiglia.</p>
      <label>Come ti chiami?<input id="w-name" autocomplete="given-name" placeholder="Es. Anna"></label>
      <button class="big ok" data-act="join">Entra</button>${errorBox()}</div>`;
  }
  if (cloud && !state.family) {
    return `<div class="welcome"><h1>🐕 Pappa del cane</h1>
      <p>Sei chi si occupa del cane? Crea la famiglia, poi manda il link agli altri.</p>
      <label>Come ti chiami?<input id="w-name" placeholder="Es. Fiore"></label>
      <label>Nome della famiglia<input id="w-fam" placeholder="Es. Casa di Weed"></label>
      <button class="big ok" data-act="create">Crea la famiglia</button>
      <p class="hint">Hai ricevuto un link? Aprilo direttamente dal messaggio.</p>${errorBox()}</div>`;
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
  const tabs = state.simple ? TABS.filter((t) => SIMPLE_TABS.includes(t[0])) : TABS;
  if (!tabs.some((t) => t[0] === path)) path = 'adesso';
  if (path !== 'piano') state.draft = null;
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
async function act(el) {
  const a = el.dataset.act; const s = state.store;
  try {
    switch (a) {
      case 'go': go(el.dataset.to); break;
      case 'done': {
        if (state.busy) return;
        const day = el.dataset.day; const slot = +el.dataset.slot;
        const sl = slotsFor(day)[slot];
        if (sl.done.length && !await ask(`${sl.meal.name}: già dato da ${sl.done[0].by_name}. Segnarlo di nuovo?`)) return;
        state.busy = true;
        if (navigator.vibrate) navigator.vibrate(40);
        const r = await s.addEvent({ id: uid(), kind: 'meal', day, slot, data: { recipe: sl.recipe?.name || '' }, by_name: state.me.name, created_at: new Date().toISOString(), cancelled: false });
        state.busy = false;
        toast(r?.queued ? 'Segnato. Senza rete: lo invio appena torna.' : `✔ ${sl.meal.name} segnato`);
        render(); break;
      }
      case 'extra-done': {
        const x = state.plan.extras.find((e) => e.id === el.dataset.id);
        await s.addEvent({ id: uid(), kind: 'extra', day: dayStr(), slot: null, data: { extraId: x.id, name: x.name }, by_name: state.me.name, created_at: new Date().toISOString(), cancelled: false });
        toast(`✔ ${x.name} segnato`); break;
      }
      case 'thaw-done':
        await s.addEvent({ id: uid(), kind: 'thaw', day: dayStr(), slot: null, data: { forDay: el.dataset.for }, by_name: state.me.name, created_at: new Date().toISOString(), cancelled: false });
        toast('✔ Segnato: è in frigo'); break;
      case 'undo':
        if (await ask('Vuoi annullare? Tornerà da fare.')) { await s.cancelEvent(el.dataset.id); toast('Annullato'); }
        break;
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
        await s.addEvent({ id: uid(), kind: 'note', day: dayStr(), slot: null, data, by_name: state.me.name, created_at: new Date().toISOString(), cancelled: false });
        state.noteDraft = {}; toast('Nota salvata'); render(); break;
      }
      // editor del piano
      case 'add-meal': state.draft.meals.push({ name: 'Pasto ' + (state.draft.meals.length + 1), time: '13:00' }); state.draft.rotation.forEach((d) => d.push('')); rerenderEditor(); break;
      case 'del-meal': {
        const i = +el.dataset.i; state.draft.meals.splice(i, 1); state.draft.rotation.forEach((d) => d.splice(i, 1));
        state.draft.extras.forEach((x) => { if (x.slot === i) x.slot = 0; else if (x.slot > i) x.slot--; }); rerenderEditor(); break;
      }
      case 'add-recipe': state.draft.recipes.push({ id: shortId(), name: 'Nuova ricetta', items: [{ name: '', mode: 'g', value: '', frozen: false, note: '' }], howto: '' }); rerenderEditor(); break;
      case 'del-recipe': {
        const r = state.draft.recipes[+el.dataset.i];
        if (!await ask(`Eliminare la ricetta "${r.name}"?`)) return;
        state.draft.recipes.splice(+el.dataset.i, 1);
        state.draft.rotation = state.draft.rotation.map((d) => d.map((id) => (id === r.id ? '' : id))); rerenderEditor(); break;
      }
      case 'add-item': state.draft.recipes[+el.dataset.r].items.push({ name: '', mode: 'g', value: '', frozen: false, note: '' }); rerenderEditor(); break;
      case 'del-item': state.draft.recipes[+el.dataset.r].items.splice(+el.dataset.i, 1); rerenderEditor(); break;
      case 'add-extra': state.draft.extras.push({ id: shortId(), name: '', qty: '', days: [0, 1, 2, 3, 4, 5, 6], slot: 0 }); rerenderEditor(); break;
      case 'del-extra': state.draft.extras.splice(+el.dataset.i, 1); rerenderEditor(); break;
      case 'save-plan': {
        const d = state.draft; delete d.isExample;
        await s.savePlan(d); state.draft = null; toast('Piano salvato'); go('adesso'); break;
      }
      case 'discard-plan': state.draft = null; render(); toast('Modifiche annullate'); break;
      // famiglia
      case 'save-me': {
        const n = $('#me-name').value.trim(); if (!n) return;
        state.me.name = n; LS.set('me', state.me); toast('Nome salvato'); break;
      }
      case 'share': {
        const link = el.dataset.link;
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
        await s.open(state.family.id); go('famiglia'); break;
      }
      case 'join': {
        const n = $('#w-name').value.trim(); if (!n) return toast('Scrivi il tuo nome');
        const { f, c } = route().q; state.error = null; el.disabled = true;
        state.family = await s.joinFamily(f, c, n); LS.set('family', state.family);
        state.me = { name: n, role: 'sostituto' }; LS.set('me', state.me);
        state.simple = true; LS.set('simple', true);
        await s.open(state.family.id); go('adesso'); break;
      }
    }
  } catch (err) {
    console.error(err); state.busy = false; state.error = err.message || String(err);
    toast('Errore: ' + state.error); render();
  }
}

function rerenderEditor() { $('#app').dataset.view = ''; document.activeElement?.blur(); render(); }

// ---------- eventi ----------
document.addEventListener('click', (e) => { const el = e.target.closest('[data-act]'); if (el) { e.preventDefault(); act(el); } });

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.path && state.draft) {
    const keys = el.dataset.path.split('.'); let o = state.draft;
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
    o[keys.at(-1)] = 'num' in el.dataset ? (el.value.trim() === '' ? '' : num(el.value)) : el.value;
    // aggiorna subito i grammi calcolati dalle percentuali
    document.querySelectorAll('[data-calc]').forEach((sp) => {
      const [ri, ii] = sp.dataset.calc.split('.').map(Number);
      const it = state.draft.recipes[ri]?.items[ii];
      if (it?.mode === 'pct') sp.textContent = `% = ${qtyOf(it, state.draft).text}`;
    });
  }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.extraDay !== undefined && state.draft) {
    const x = state.draft.extras[+el.dataset.extraDay]; const wd = +el.value;
    x.days = el.checked ? [...new Set([...x.days, wd])].sort() : x.days.filter((d) => d !== wd);
  }
  if (el.dataset.pathBool && state.draft) {
    const keys = el.dataset.pathBool.split('.'); let o = state.draft;
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]];
    o[keys.at(-1)] = el.checked;
  }
  if (el.dataset.rerender !== undefined && state.draft) rerenderEditor();
  if (el.id === 'simple') { state.simple = el.checked; LS.set('simple', state.simple); render(); }
  if (el.id === 'import' && el.files[0]) {
    el.files[0].text().then(async (t) => {
      try {
        const j = JSON.parse(t); const plan = j.plan || j;
        if (!plan.meals || !plan.recipes || !plan.rotation) throw new Error('File non valido');
        if (!await ask(`Sostituire il piano attuale con quello di "${plan.dog?.name}"?`)) return;
        await state.store.savePlan(plan); toast('Piano caricato');
      } catch (err) { toast('Errore: ' + err.message); }
    });
  }
});
window.addEventListener('hashchange', render);
window.addEventListener('beforeunload', (e) => { if (state.draft && route().path === 'piano') e.preventDefault(); });
// a mezzanotte e quando si torna nell'app, aggiorna "cosa dare adesso"
setInterval(() => { if (!document.activeElement?.closest('#editor, textarea, input')) render(); }, 60_000);

// ---------- avvio ----------
async function start() {
  try {
    state.store = await createStore();
    state.store.onChange = () => { state.plan = state.store.plan; state.events = state.store.events; state.members = state.store.members; render(); };
    if (state.store.mode === 'local') await state.store.open();
    else if (state.family && route().path !== 'unisciti') await state.store.open(state.family.id);
    else { state.plan = null; }
    if (state.store.mode === 'cloud' && (!state.family || route().path === 'unisciti')) { $('#app').innerHTML = viewWelcome(); }
    else render();
  } catch (err) {
    console.error(err);
    $('#app').innerHTML = `<div class="welcome"><h1>Problema di avvio</h1><p class="warn">${esc(err.message)}</p><p>Controlla la connessione e riapri l'app.</p></div>`;
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}
start();
