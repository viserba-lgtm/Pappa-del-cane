import { pad, dayStr, parseDay, addDays, weekday, weekStart, hm, at, MIN, TYPES, roundTime, entryMin, computeEntries, summary, vacation } from './calc.js';
import { makePdf } from './pdf.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const pos = (v) => Math.max(0, num(v));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const GG = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
const dur = (m) => { m = Math.round(m); const a = Math.abs(m); return `${m < 0 ? '−' : ''}${Math.floor(a / 60)}h ${pad(a % 60)}m`; };
const eur = (n) => n.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
const dLong = (s) => { const d = parseDay(s); return `${GG[weekday(s)]} ${d.getDate()} ${MESI[d.getMonth()]}`; };
const dShort = (s) => s.split('-').reverse().join('/');

// ---------- dati (solo su questo telefono) ----------
const KEY = 'timbra.data';
const EMPTY = { v: 1, jobs: [], entries: [], days: [], run: null, round: 1, lastJob: '', backupAt: 0 };
let broken = false;
const load = () => {
  const raw = localStorage.getItem(KEY);
  if (!raw) return { ...EMPTY };
  try { return { ...EMPTY, ...JSON.parse(raw) }; } catch { localStorage.setItem(KEY + '.rotto', raw); broken = true; return { ...EMPTY }; }
};
let data = load();
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { toast('Non riesco a salvare: memoria del telefono piena'); }
  render();
};
addEventListener('storage', (e) => { if (e.key === KEY) { data = load(); render(); } });

const ui = { tab: 'oggi', month: dayStr().slice(0, 7), day: dayStr(), per: 'mese', ref: dayStr(), from: dayStr().slice(0, 8) + '01', to: dayStr(), job: '' };
const job = (id) => data.jobs.find((j) => j.id === id);
const active = () => data.jobs.filter((j) => !j.archived);
const dot = (j) => `<span class="dot" style="background:${esc(j?.color || '#888')}"></span>`;

let tt;
function toast(msg, undo) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>Annulla</button>' : ''}`; t.className = 'on';
  if (undo) t.querySelector('button').onclick = () => { t.className = ''; undo(); };
  clearTimeout(tt); tt = setTimeout(() => { t.className = ''; }, undo ? 7000 : 4000);
}

// ---------- timbratura ----------
const runBreak = (now) => { const r = data.run; return r.breakMs + (r.breakStart ? now - r.breakStart : 0); };
const runMs = (now = Date.now()) => Math.max(0, now - data.run.start - runBreak(now));
const clockText = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };

const autoBreak = (j, start, end) => (j?.breakAfter && j.breakMin && end - start > j.breakAfter * 60 * MIN ? j.breakMin : 0);
function clockOut() {
  const now = Date.now(); const r = data.run; const j = job(r.job);
  const start = roundTime(r.start, data.round); const end = roundTime(now, data.round);
  const breakMin = Math.round(runBreak(now) / MIN) || autoBreak(j, start, end);
  const undo = () => { data.entries = data.entries.filter((e) => e.id !== id); data.run = r; save(); };
  const id = uid(); data.run = null;
  if (end - start - breakMin * MIN < MIN) { save(); toast('Turno troppo breve: non salvato', undo); return; }
  data.entries.push({ id, job: r.job, start, end, breakMin, note: '', extra: 0 });
  save(); toast(`Uscita segnata: ${dur(entryMin(data.entries.at(-1)))}`, undo);
}

// ---------- schermate ----------
const entryItem = (e) => {
  const j = job(e.job);
  return `<button class="item" data-a="entry" data-id="${e.id}">${dot(j)}<div>${esc(j?.name)}<small class="num">${hm(e.start)} – ${hm(e.end)}${e.breakMin ? ` · pausa ${e.breakMin} min` : ''}</small>${e.note ? `<small>${esc(e.note)}</small>` : ''}</div><span class="r num">${dur(e.min)}<small>${e.ot ? `straord. ${dur(e.ot)}` : e.pay ? eur(e.pay) : ''}</small></span></button>`;
};
const absItem = (d) => `<button class="item" data-a="abs" data-id="${d.id}">${dot(job(d.job))}<div>${TYPES[d.type]?.label}<small>${esc(job(d.job)?.name)}</small></div><span class="r num">${d.hours ? dur(d.hours * 60) : ''}</span></button>`;
const dayList = (day) => {
  const h = computeEntries(data.entries, data.jobs, data.days).filter((e) => e.date === day).map(entryItem).join('') + data.days.filter((d) => d.date === day).map(absItem).join('');
  return h ? `<div class="list">${h}</div>` : '<p class="mut">Nessuna ora segnata.</p>';
};
const welcome = () => `<h1>Timbra</h1><div class="card"><p><b>Aggiungi il tuo lavoro per cominciare.</b></p><p class="mut">Serve solo il nome. Paga oraria, straordinari e orario previsto li puoi mettere anche dopo.</p><button class="btn main" data-a="job" style="width:100%;margin-top:10px">Aggiungi lavoro</button></div><button class="btn" data-a="restore">Ho già una copia da ripristinare</button>`;

const views = {
  oggi() {
    const t = dayStr(); const r = data.run; const sel = active().some((j) => j.id === data.lastJob) ? data.lastJob : active()[0]?.id;
    const w = summary(data, weekStart(t), t); const td = parseDay(t); const m = summary(data, t.slice(0, 8) + '01', dayStr(new Date(td.getFullYear(), td.getMonth() + 1, 0)));
    const clock = r ? `<div class="card clock"><p>${dot(job(r.job))} <b>${esc(job(r.job)?.name)}</b></p><div class="t num" id="clk">${clockText(runMs())}</div><p class="mut">${r.breakStart ? `In pausa dalle ${hm(r.breakStart)}` : `Al lavoro dalle ${hm(r.start)}`}</p>
      <button class="btn go" data-a="out">Timbra uscita</button><div class="row"><button class="btn" data-a="pause">${r.breakStart ? 'Riprendi' : 'Pausa'}</button><button class="btn" data-a="run">Correggi</button></div></div>`
      : active().length ? `<div class="card clock"><label>Lavoro<select id="pick">${active().map((j) => `<option value="${j.id}" ${j.id === sel ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}</select></label><button class="btn main" data-a="in">Timbra entrata</button></div>`
        : '<div class="card"><p>Tutti i lavori sono archiviati.</p><button class="btn main" data-a="job">Aggiungi lavoro</button></div>';
    const old = data.entries.length > 9 && Date.now() - data.backupAt > 30 * 864e5;
    return `<h1>${dLong(t)}</h1>${broken ? '<p class="warn">I dati salvati non si leggono. Ripristina una copia dalla scheda Lavori.</p>' : ''}
      ${r && Date.now() - r.start > 14 * 60 * MIN ? '<p class="warn">Il turno è aperto da più di 14 ore. Se hai dimenticato di timbrare l’uscita, tocca Timbra uscita e poi correggi l’orario.</p>' : ''}${clock}
      <div class="card stats num"><div><span>Questa settimana</span><b>${dur(w.tot.min)}</b></div><div><span>Questo mese</span><b>${dur(m.tot.min)}</b></div>${m.tot.pay ? `<div><span>Lordo settimana</span><b>${eur(w.tot.pay)}</b></div><div><span>Lordo mese</span><b>${eur(m.tot.pay)}</b></div>` : ''}</div>
      <h2>Oggi</h2>${dayList(t)}<div class="row" style="margin-top:12px"><button class="btn" data-a="entry" data-day="${t}">Aggiungi ore</button><button class="btn" data-a="abs" data-day="${t}">Aggiungi assenza</button></div>
      ${old ? '<p class="warn" style="margin-top:16px">I dati stanno solo su questo telefono. <button class="btn" data-a="backup">Salva una copia</button></p>' : ''}`;
  },
  ore() {
    const first = ui.month + '-01'; const d = parseDay(first); const n = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const s = summary(data, first, `${ui.month}-${pad(n)}`); let cells = GG.map((g) => `<i>${g}</i>`).join('') + '<span></span>'.repeat(weekday(first));
    for (let i = 1; i <= n; i++) {
      const k = `${ui.month}-${pad(i)}`; const a = s.abs.find((x) => x.date === k); const m = s.byDay[k];
      const lab = m ? `${Math.floor(m / 60)}:${pad(Math.round(m) % 60)}` : a ? TYPES[a.type]?.short || TYPES[a.type]?.label.slice(0, 6) : '';
      cells += `<button data-a="day" data-day="${k}" aria-pressed="${k === ui.day}" class="${k === dayStr() ? 'today' : ''}">${i}<small class="num">${lab}</small></button>`;
    }
    return `<h1>Ore</h1><div class="nav"><button data-a="month" data-n="-1" aria-label="Mese precedente">‹</button><b>${MESI[d.getMonth()]} ${d.getFullYear()}<br><span class="mut num">${dur(s.tot.min)}</span></b><button data-a="month" data-n="1" aria-label="Mese successivo">›</button></div>
      <div class="cal">${cells}</div><h2>${dLong(ui.day)}</h2>${dayList(ui.day)}<div class="row" style="margin-top:12px"><button class="btn main" data-a="entry" data-day="${ui.day}">Aggiungi ore</button><button class="btn" data-a="abs" data-day="${ui.day}">Aggiungi assenza</button></div>`;
  },
  riepilogo() {
    const [from, to, label] = range(); const s = summary(data, from, to, ui.job); const t = s.tot;
    const mj = data.jobs.filter((j) => j.otMonth && (!ui.job || j.id === ui.job)); const monthly = ui.per === 'mese' && mj.length === 1 ? mj[0] : null;
    const st = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
    let bars = [];
    if (ui.per === 'anno') bars = MESI.map((m, i) => [m[0].toUpperCase(), Object.entries(s.byDay).filter(([k]) => +k.slice(5, 7) === i + 1).reduce((a, [, v]) => a + v, 0)]);
    else if (from <= to && addDays(from, 45) > to) for (let d = from; d <= to; d = addDays(d, 1)) { const g = +d.slice(8); bars.push([ui.per === 'settimana' ? GG[weekday(d)] : g === 1 || g % 5 === 0 ? g : '', s.byDay[d] || 0]); }
    const max = Math.max(1, ...bars.map((b) => b[1]));
    return `<h1>Riepilogo</h1><div class="seg">${['settimana', 'mese', 'anno', 'periodo'].map((p) => `<button data-a="per" data-p="${p}" aria-pressed="${ui.per === p}">${p[0].toUpperCase() + p.slice(1)}</button>`).join('')}</div>
      ${ui.per === 'periodo' ? `<div class="row"><label>Dal<input type="date" data-ui="from" value="${ui.from}"></label><label>Al<input type="date" data-ui="to" value="${ui.to}"></label></div>` : `<div class="nav"><button data-a="ref" data-n="-1" aria-label="Precedente">‹</button><b>${label}</b><button data-a="ref" data-n="1" aria-label="Successivo">›</button></div>`}
      ${data.jobs.length > 1 ? `<label>Lavoro<select data-ui="job"><option value="">Tutti</option>${data.jobs.map((j) => `<option value="${j.id}" ${ui.job === j.id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}</select></label>` : ''}
      <div class="card stats num">${st('Ore lavorate', dur(t.min))}${st('Straordinari', dur(t.ot))}${t.planned ? st('Ore previste', dur(t.planned)) + st('Saldo ore', (s.balance > 0 ? '+' : '') + dur(s.balance)) : ''}${t.absMin ? st('Assenze', dur(t.absMin)) : ''}${t.night ? st('Ore di notte (22–6)', dur(t.night)) : ''}${t.sun && data.jobs.some((j) => j.sunPct) ? st('Ore di domenica', dur(t.sun)) : ''}${monthly ? st(`Verso le ${String(monthly.otMonth).replace('.', ',')} ore`, dur(s.byJob[monthly.id]?.thr || 0)) : ''}${t.fixed ? st('Voci fisse', eur(t.fixed)) : ''}${t.pay ? st('Lordo', eur(t.pay)) : ''}${t.net !== t.pay ? st('Netto stimato', eur(t.net)) : ''}</div>
      ${vacCard(+from.slice(0, 4))}
      ${t.min && bars.length ? `<div class="card" role="img" aria-label="Ore lavorate, massimo ${dur(max)}"><span class="mut">Ore lavorate, massimo ${dur(max)}</span><div class="chart">${bars.map(([l, v]) => `<div><i style="height:${(v / max) * 100}px"></i><span>${l}</span></div>`).join('')}</div></div>` : ''}
      ${!ui.job && Object.keys(s.byJob).length > 1 ? `<h2>Per lavoro</h2><div class="list">${Object.entries(s.byJob).map(([id, o]) => `<div class="item">${dot(job(id))}<div>${esc(job(id)?.name)}</div><span class="r num">${dur(o.min)}<small>${o.pay ? eur(o.pay) : ''}</small></span></div>`).join('')}</div>` : ''}
      <h2>Esporta</h2><div class="row"><button class="btn main" data-a="pdf">PDF</button><button class="btn" data-a="csv">Excel (CSV)</button></div>
      <h2>Voci</h2>${s.list.length + s.abs.length ? [...new Set([...s.list, ...s.abs].map((x) => x.date))].sort().reverse().map((d) => `<p class="mut" style="margin-top:14px">${dLong(d)}</p><div class="list">${s.list.filter((e) => e.date === d).map(entryItem).join('')}${s.abs.filter((e) => e.date === d).map(absItem).join('')}</div>`).join('') : '<p class="mut">Nessuna ora in questo periodo.</p>'}`;
  },
  lavori() {
    return `<h1>Lavori</h1><div class="list">${data.jobs.map((j) => `<button class="item" data-a="job" data-id="${j.id}">${dot(j)}<div>${esc(j.name)}<small>${j.archived ? 'Archiviato' : [j.rate ? eur(j.rate) + ' l’ora' : 'Paga non impostata', j.schedule.some(Boolean) ? dur(j.schedule.reduce((a, b) => a + b, 0) * 60) + ' a settimana' : ''].filter(Boolean).join(' · ')}</small></div></button>`).join('')}</div>
      <button class="btn main" data-a="job" style="margin-top:12px;width:100%">Aggiungi lavoro</button>
      <h2>Arrotondamento</h2><label>Entrata e uscita quando timbri<select data-round>${[1, 5, 10, 15, 30].map((n) => `<option value="${n}" ${data.round === n ? 'selected' : ''}>${n === 1 ? 'Al minuto' : `Ai ${n} minuti più vicini`}</option>`).join('')}</select></label>
      <h2>Copia dei dati</h2><p class="mut">Le ore stanno solo su questo telefono. Se cancelli l’app dalla schermata Home le perdi: salva ogni tanto una copia su File o iCloud Drive.</p><p class="mut">${data.backupAt ? `Ultima copia: ${dShort(dayStr(data.backupAt))}` : 'Nessuna copia salvata finora.'}</p>
      <div class="row"><button class="btn" data-a="backup">Salva una copia</button><button class="btn" data-a="restore">Ripristina</button></div>`;
  },
};
const days = (n) => `${n.toLocaleString('it-IT', { maximumFractionDigits: 1 })} ${n === 1 ? 'giorno' : 'giorni'}`;
function vacCard(y) {
  return data.jobs.filter((j) => (!ui.job || j.id === ui.job) && !j.archived).map((j) => {
    const v = vacation(data, j, y); if (!v.total && !v.used && !v.booked) return '';
    return `<div class="card"><p>${dot(j)} <b>Ferie ${y}</b>${data.jobs.length > 1 ? ` · ${esc(j.name)}` : ''}</p><div class="stats num"><div><span>Usate</span><b>${days(v.used)}</b></div><div><span>In programma</span><b>${days(v.booked)}</b></div>${v.total ? `<div><span>Restano</span><b>${days(v.left)}</b></div><div><span>Totale</span><b>${days(v.total)}</b></div>` : ''}</div>${v.total ? '' : '<p class="mut">Per vedere quante ne restano, inserisci i giorni di ferie all’anno nella scheda Lavori.</p>'}</div>`;
  }).join('');
}
function range() {
  const r = ui.ref; const d = parseDay(r); const y = d.getFullYear(); const m = d.getMonth();
  if (ui.per === 'settimana') { const a = weekStart(r); const b = addDays(a, 6); return [a, b, `${dShort(a)} – ${dShort(b)}`]; }
  if (ui.per === 'mese') return [dayStr(new Date(y, m, 1)), dayStr(new Date(y, m + 1, 0)), `${MESI[m]} ${y}`];
  if (ui.per === 'anno') return [`${y}-01-01`, `${y}-12-31`, String(y)];
  return [ui.from, ui.to, `${dShort(ui.from)} – ${dShort(ui.to)}`];
}
const TABS = { oggi: ['Oggi', '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'], ore: ['Ore', '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'], riepilogo: ['Riepilogo', '<path d="M5 20v-7M12 20V4M19 20v-11"/>'], lavori: ['Lavori', '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M9 8V5h6v3"/>'] };
function render() {
  $('#app').innerHTML = data.jobs.length ? views[ui.tab]() : welcome();
  $('#tabs').hidden = !data.jobs.length; $('#tabs').style.display = data.jobs.length ? '' : 'none';
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, [l, p]]) => `<button data-tab="${k}" ${ui.tab === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>${l}</button>`).join('');
}

// ---------- finestre ----------
function form(title, body, onSave, onDelete, delLabel = 'Elimina') {
  const d = $('#dlg');
  d.innerHTML = `<form novalidate><h2>${title}</h2>${body}<p class="err" role="alert"></p><div class="row"><button type="button" class="btn" data-x>Annulla</button><button class="btn main">Salva</button></div>${onDelete ? `<button type="button" class="btn bad" data-del style="width:100%;margin-top:10px">${delLabel}</button>` : ''}</form>`;
  const f = d.querySelector('form');
  f.onsubmit = (e) => { e.preventDefault(); const err = onSave(Object.fromEntries(new FormData(f))); if (err) f.querySelector('.err').textContent = err; else { d.close(); save(); } };
  f.querySelector('[data-x]').onclick = () => d.close();
  if (onDelete) f.querySelector('[data-del]').onclick = () => { d.close(); onDelete(); };
  d.showModal();
}
const inp = (l, name, val, type = 'text', extra = '') => `<label>${l}<input name="${name}" type="${type}" value="${esc(val)}" ${extra}></label>`;
const dec = (l, name, val) => inp(l, name, val ? String(val).replace('.', ',') : '', 'text', 'inputmode="decimal" placeholder="0"');
const jobSel = (id) => `<label>Lavoro<select name="job">${data.jobs.filter((j) => !j.archived || j.id === id).map((j) => `<option value="${j.id}" ${j.id === id ? 'selected' : ''}>${esc(j.name)}</option>`).join('')}</select></label>`;
const remove = (list, id, msg) => { const it = data[list].find((x) => x.id === id); data[list] = data[list].filter((x) => x.id !== id); save(); toast(msg, () => { data[list].push(it); save(); }); };

function entryForm(id, day) {
  const e = data.entries.find((x) => x.id === id);
  form(e ? 'Modifica ore' : 'Aggiungi ore', `${jobSel(e?.job || data.lastJob)}${inp('Giorno', 'day', e ? dayStr(e.start) : day, 'date')}
    <div class="row">${inp('Entrata', 'a', e ? hm(e.start) : '09:00', 'time')}${inp('Uscita', 'b', e ? hm(e.end) : '18:00', 'time')}</div><p class="mut">Se l’uscita è prima dell’entrata, vale per il giorno dopo.</p>
    <div class="row">${inp('Pausa (minuti)', 'br', e ? e.breakMin : '', 'text', 'inputmode="numeric" placeholder="0"')}${dec('Extra o mancia (€)', 'extra', e?.extra)}</div><label>Nota<textarea name="note" rows="2">${esc(e?.note)}</textarea></label>`, (v) => {
    if (!v.job) return 'Aggiungi prima un lavoro.';
    if (!v.day || !v.a || !v.b) return 'Inserisci giorno, entrata e uscita.';
    if (v.a === v.b) return 'Entrata e uscita sono uguali.';
    const start = at(v.day, v.a); const end = at(v.b < v.a ? addDays(v.day, 1) : v.day, v.b);
    const breakMin = v.br.trim() === '' && !e ? autoBreak(job(v.job), start, end) : Math.round(pos(v.br));
    if (breakMin * MIN >= end - start) return 'La pausa è più lunga del turno.';
    const n = { id: e?.id || uid(), job: v.job, start, end, breakMin, note: v.note.trim(), extra: pos(v.extra) };
    if (data.entries.some((x) => x.id !== n.id && x.start < end && x.end > start)) toast('Salvato, ma si sovrappone a un altro turno');
    data.entries = [...data.entries.filter((x) => x.id !== n.id), n];
  }, e && (() => remove('entries', id, 'Ore eliminate')));
}
function absForm(id, day) {
  const d = data.days.find((x) => x.id === id);
  form(d ? 'Modifica assenza' : 'Aggiungi assenza', `${jobSel(d?.job || data.lastJob)}<label>Tipo<select name="type">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${d?.type === k ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>
    <div class="row">${inp(d ? 'Giorno' : 'Dal', 'from', d?.date || day, 'date')}${d ? '' : inp('Al', 'to', day, 'date')}</div>${dec('Ore al giorno', 'hours', d?.hours)}${d ? '' : '<p class="mut">Lascia vuoto per usare l’orario previsto del lavoro: i giorni liberi vengono saltati.</p>'}<p class="mut">Riposo: le ore non servono e il saldo non cambia. Riposo compensativo: le ore vengono tolte dal saldo.</p>`, (v) => {
    const j = job(v.job); if (!j) return 'Aggiungi prima un lavoro.';
    const to = d ? v.from : v.to; if (!v.from || !to || to < v.from) return 'Controlla le date.';
    if (addDays(v.from, 366) < to) return 'Il periodo può durare al massimo un anno.';
    const { rest, comp } = TYPES[v.type]; const h = rest ? 0 : pos(v.hours); if (d && !h && !rest) return 'Inserisci le ore.'; if (h > 24) return 'Le ore al giorno sono troppe.';
    const planned = j.schedule.some(Boolean); if (!h && !planned && !rest) return 'Inserisci le ore al giorno.';
    const add = [];
    for (let x = v.from; x <= to; x = addDays(x, 1)) { const p = j.schedule[weekday(x)]; if (!rest && !d && planned && !p && v.from !== to) continue; if (comp && planned && !p) continue; if (rest || h || p) add.push({ id: d?.id || uid(), job: j.id, type: v.type, date: x, hours: rest ? 0 : h || p }); }
    if (!add.length) return 'In queste date non ci sono ore previste.';
    const clash = add.find((a) => data.days.some((x) => x.id !== d?.id && x.job === j.id && x.date === a.date && (x.type === a.type || rest || TYPES[x.type]?.rest)));
    if (clash) return `Il ${dShort(clash.date)} c’è già un’assenza: modifica o elimina quella.`;
    data.days = [...data.days.filter((x) => x.id !== d?.id), ...add];
  }, d && (() => remove('days', id, 'Assenza eliminata')));
}
const COLORS = ['#3d5a9e', '#d4572a', '#3f8f6b', '#9a4f96', '#c39218', '#3a8fa3'];
function jobForm(id) {
  const j = job(id); const s = j?.schedule || Array(7).fill(0); const y = new Date().getFullYear(); const vac = j?.vac?.[y];
  form(j ? 'Modifica lavoro' : 'Nuovo lavoro', `<div class="row">${inp('Nome', 'name', j?.name || '', 'text', 'autocomplete="off"')}</div><div class="row">${dec('Paga lorda all’ora (€)', 'rate', j?.rate)}${inp('Colore', 'color', j?.color || COLORS[data.jobs.length % COLORS.length], 'color')}</div>
    <h2>Orario previsto</h2><div class="week">${GG.map((g, i) => dec(g, 's' + i, s[i])).join('')}</div>
    <h2>Straordinari</h2><div class="row">${dec('Oltre ore al giorno', 'otDay', j?.otDay)}${dec('Oltre ore a settimana', 'otWeek', j?.otWeek)}</div>${dec('Oltre ore al mese (contano anche ferie, malattia e permessi)', 'otMonth', j?.otMonth)}<div class="row">${dec('Maggiorazione straord. %', 'otPct', j?.otPct)}${dec('Maggiorazione notte %', 'nightPct', j?.nightPct)}</div>${dec('Maggiorazione domenica %', 'sunPct', j?.sunPct)}
    <h2>Voci fisse al mese</h2><div class="row">${dec('Indennità (€)', 'allowance', j?.allowance)}${dec('Rata tredicesima (€)', 'thirteenth', j?.thirteenth)}</div>
    <h2>Pausa automatica</h2><div class="row">${dec('Se il turno supera (ore)', 'breakAfter', j?.breakAfter)}${dec('Togli (minuti)', 'breakMin', j?.breakMin)}</div>
    <h2>Ferie</h2>${dec('Giorni di ferie all’anno', 'vacDays', j?.vacDays)}<div class="row">${dec(`Rimaste da prima del ${y}`, 'carry', vac?.carry)}${dec(`Già usate nel ${y}, non segnate qui`, 'used', vac?.used)}</div>
    <h2>Netto</h2>${dec('Trattenute stimate %', 'taxPct', j?.taxPct)}`, (v) => {
    if (!v.name.trim()) return 'Scrivi il nome del lavoro.';
    const n = { archived: false, ...j, id: j?.id || uid(), name: v.name.trim(), color: v.color, schedule: GG.map((_, i) => Math.min(24, pos(v['s' + i]))) };
    for (const k of ['rate', 'otDay', 'otWeek', 'otPct', 'nightPct', 'breakAfter', 'breakMin', 'vacDays', 'otMonth', 'sunPct', 'allowance', 'thirteenth']) n[k] = pos(v[k]);
    n.vac = { ...j?.vac, [y]: { carry: pos(v.carry), used: pos(v.used) } };
    n.taxPct = Math.min(100, pos(v.taxPct));
    if (j) data.jobs[data.jobs.indexOf(j)] = n; else { data.jobs.push(n); data.lastJob = n.id; }
  }, j && (() => {
    if (data.run?.job === id) { toast('Prima timbra l’uscita da questo lavoro'); return; }
    if (j.archived || data.entries.some((e) => e.job === id) || data.days.some((e) => e.job === id)) { j.archived = !j.archived; save(); toast(j.archived ? 'Lavoro archiviato: le ore restano' : 'Lavoro riattivato'); } else remove('jobs', id, 'Lavoro eliminato');
  }), j?.archived ? 'Riattiva' : data.entries.some((e) => e.job === id) || data.days.some((e) => e.job === id) ? 'Archivia' : 'Elimina');
}
function runForm() {
  const r = data.run; const br = Math.round(runBreak(Date.now()) / MIN);
  form('Correggi il turno', `${jobSel(r.job)}<div class="row">${inp('Giorno', 'day', dayStr(r.start), 'date')}${inp('Entrata', 'a', hm(r.start), 'time')}</div>${inp('Pausa finora (minuti)', 'br', br, 'text', 'inputmode="numeric"')}`, (v) => {
    if (!v.day || !v.a) return 'Inserisci giorno ed entrata.';
    const start = at(v.day, v.a) === at(dayStr(r.start), hm(r.start)) ? r.start : at(v.day, v.a); const now = Date.now(); const b = Math.round(pos(v.br));
    if (start > now) return 'L’entrata è nel futuro.'; if (b * MIN > now - start) return 'La pausa è più lunga del turno.';
    data.run = { ...r, job: v.job, start, ...(b === br ? {} : { breakMs: b * MIN, breakStart: r.breakStart ? now : null }) };
  }, () => { data.run = null; save(); toast('Turno annullato', () => { data.run = r; save(); }); }, 'Annulla questo turno');
}

// ---------- file ----------
async function share(name, content, type) {
  const file = new File([content], name, { type });
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
const rows = (s) => [...s.list, ...s.abs].sort((a, b) => a.date.localeCompare(b.date) || (a.start || 0) - (b.start || 0));
function exportCsv() {
  const [f, t] = range(); const n = (x) => x.toFixed(2).replace('.', ','); const s = summary(data, f, t, ui.job);
  const q = (x) => { x = String(x); if (/^[=+\-@]/.test(x)) x = "'" + x; return `"${x.replace(/"/g, '""')}"`; };
  const out = [['Data', 'Giorno', 'Lavoro', 'Tipo', 'Entrata', 'Uscita', 'Pausa (min)', 'Ore', 'Straordinari', 'Notte', 'Domenica', 'Extra', 'Lordo', 'Nota'],
    ...rows(s).map((e) => e.start ? [dShort(e.date), GG[weekday(e.date)], job(e.job)?.name, 'Lavoro', hm(e.start), hm(e.end), e.breakMin, n(e.min / 60), n(e.ot / 60), n(e.night / 60), n(e.sun / 60), n(e.extra || 0), n(e.pay), e.note || '']
      : [dShort(e.date), GG[weekday(e.date)], job(e.job)?.name, TYPES[e.type]?.label, '', '', '', n(e.hours), '', '', '', '', n(TYPES[e.type]?.paid ? e.hours * (job(e.job)?.rate || 0) : 0), '']),
    ...s.fixed.map((x) => [x.month.split('-').reverse().join('/'), '', job(x.job)?.name, 'Voci fisse del mese', '', '', '', '', '', '', '', '', n(x.amount), ''])];
  share(`ore_${f}_${t}.csv`, '\ufeff' + out.map((r) => r.map(q).join(';')).join('\r\n'), 'text/csv');
}
function exportPdf() {
  const [f, t, label] = range(); const s = summary(data, f, t, ui.job); const T = s.tot;
  const pdf = makePdf({ title: 'Foglio ore', head: [`Periodo: ${label}`, `Lavoro: ${ui.job ? job(ui.job).name : 'tutti'}`],
    cols: [{ label: 'Data', x: 40 }, { label: 'Lavoro', x: 118, max: 18 }, { label: 'Orario', x: 218, max: 18 }, { label: 'Pausa', x: 300 }, { label: 'Ore', x: 340 }, { label: 'Straord.', x: 387 }, { label: 'Lordo', x: 434 }, { label: 'Nota', x: 494, max: 13 }],
    rows: rows(s).map((e) => e.start ? [`${GG[weekday(e.date)]} ${dShort(e.date)}`, job(e.job)?.name, `${hm(e.start)} - ${hm(e.end)}`, e.breakMin || '', dur(e.min), e.ot ? dur(e.ot) : '', e.pay ? eur(e.pay).replace(/\u00a0/g, ' ') : '', e.note || '']
      : [`${GG[weekday(e.date)]} ${dShort(e.date)}`, job(e.job)?.name, TYPES[e.type]?.label, '', e.hours ? dur(e.hours * 60) : '', '', TYPES[e.type]?.paid && job(e.job)?.rate ? eur(e.hours * job(e.job).rate) : '', '']),
    foot: [`Ore lavorate: ${dur(T.min)}`, `Straordinari: ${dur(T.ot)}`, ...(T.absMin ? [`Assenze: ${dur(T.absMin)}`] : []), ...(T.fixed ? [`Voci fisse del mese: ${eur(T.fixed)}`] : []), ...(T.pay ? [`Totale lordo: ${eur(T.pay)}`] : [])] });
  share(`ore_${f}_${t}.pdf`, pdf, 'application/pdf');
}
async function backup() {
  const now = Date.now();
  if (await share(`timbra_copia_${dayStr()}.json`, JSON.stringify({ app: 'timbra', ...data, backupAt: now }), 'application/json')) { data.backupAt = now; save(); }
}
function restore() {
  const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
  i.onchange = async () => {
    try {
      const { app, ...d } = JSON.parse(await i.files[0].text());
      const ids = new Set((d.jobs || []).map((j) => j.id)); const okId = (x) => /^[a-z0-9]+$/.test(x.id);
      const ok = app === 'timbra' && [d.jobs, d.entries, d.days].every(Array.isArray) && [...d.jobs, ...d.entries, ...d.days].every(okId) && d.jobs.every((j) => Array.isArray(j.schedule)) && d.entries.every((e) => ids.has(e.job) && e.end > e.start) && d.days.every((e) => ids.has(e.job) && /^\d{4}-\d\d-\d\d$/.test(e.date));
      if (!ok) throw 0;
      const prev = data; data = { ...EMPTY, ...d }; broken = false; save(); toast(`Copia ripristinata: ${d.entries.length} turni`, () => { data = prev; save(); });
    } catch { toast('Questo file non è una copia di Timbra'); }
  };
  i.click();
}

// ---------- eventi ----------
const acts = {
  in() { const id = $('#pick').value; data.lastJob = id; data.run = { job: id, start: Date.now(), breakMs: 0, breakStart: null }; save(); },
  out: clockOut,
  pause() { const r = data.run; const n = Date.now(); if (r.breakStart) { r.breakMs += n - r.breakStart; r.breakStart = null; } else r.breakStart = n; save(); },
  run: runForm, pdf: exportPdf, csv: exportCsv, backup, restore,
  entry: (d) => entryForm(d.id, d.day), abs: (d) => absForm(d.id, d.day), job: (d) => jobForm(d.id),
  day(d) { ui.day = d.day; render(); },
  month(d) { const x = parseDay(ui.month + '-01'); x.setMonth(x.getMonth() + +d.n); ui.month = dayStr(x).slice(0, 7); ui.day = ui.month === dayStr().slice(0, 7) ? dayStr() : ui.month + '-01'; render(); },
  per(d) { ui.per = d.p; ui.ref = dayStr(); render(); },
  ref(d) { const n = +d.n; const x = parseDay(ui.ref); if (ui.per === 'settimana') x.setDate(x.getDate() + 7 * n); else { x.setDate(1); if (ui.per === 'mese') x.setMonth(x.getMonth() + n); else x.setFullYear(x.getFullYear() + n); } ui.ref = dayStr(x); render(); },
};
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab]'); if (t) { ui.tab = t.dataset.tab; render(); scrollTo(0, 0); return; }
  const b = e.target.closest('[data-a]'); if (b) acts[b.dataset.a](b.dataset);
});
document.addEventListener('change', (e) => {
  const k = e.target.dataset.ui; if (k && (e.target.value || k === 'job')) { ui[k] = e.target.value; render(); }
  if ('round' in e.target.dataset) { data.round = +e.target.value; save(); }
  if (e.target.id === 'pick') { data.lastJob = e.target.value; save(); }
});
let lastDay = dayStr();
const tick = () => {
  if (data.run && $('#clk')) $('#clk').textContent = clockText(runMs());
  if (dayStr() !== lastDay) { lastDay = dayStr(); render(); }
};
setInterval(tick, 1000); document.addEventListener('visibilitychange', tick);
render();
navigator.storage?.persist?.();
navigator.serviceWorker?.register('sw.js');
