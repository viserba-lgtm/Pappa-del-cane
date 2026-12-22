// Calcoli puri: nessun accesso alla pagina o ai dati salvati.
export const pad = (n) => String(n).padStart(2, '0');
export const dayStr = (d = new Date()) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return dayStr(d); };
export const weekday = (s) => (parseDay(s).getDay() + 6) % 7; // 0 = lunedì
export const weekStart = (s) => addDays(s, -weekday(s));
export const hm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const at = (day, time) => { const d = parseDay(day); const [h, m] = time.split(':').map(Number); d.setHours(h, m, 0, 0); return d.getTime(); };
export const MIN = 60000;

export const TYPES = {
  ferie: { label: 'Ferie', paid: true }, malattia: { label: 'Malattia', paid: true },
  permesso: { label: 'Permesso', paid: true }, festivo: { label: 'Festività', paid: true },
  riposo: { label: 'Riposo', paid: false, rest: true }, // toglie le ore previste del giorno
  compensativo: { label: 'Riposo compensativo', short: 'Recup.', paid: false, comp: true }, // le ore previste restano: il saldo scende
  nonpagato: { label: 'Assenza non pagata', paid: false },
};

export const roundTime = (t, step) => { const s = Math.max(1, step || 1) * MIN; const off = new Date(t).getTimezoneOffset() * MIN; return Math.round((t - off) / s) * s + off; };
export const entryMin = (e) => Math.max(0, Math.round((e.end - e.start) / MIN) - (e.breakMin || 0));

// Minuti tra le 22 e le 6, pausa tolta in proporzione
export function nightMin(e) {
  let n = 0;
  for (let d = addDays(dayStr(e.start), -1); d <= dayStr(e.end); d = addDays(d, 1)) {
    n += Math.max(0, Math.min(e.end, at(addDays(d, 1), '06:00')) - Math.max(e.start, at(d, '22:00')));
  }
  const gross = e.end - e.start;
  return gross > 0 ? (n / gross) * entryMin(e) : 0;
}

// Ogni voce con straordinari e paga. Va passato TUTTO l'elenco: la soglia settimanale
// conta anche i giorni fuori dal periodo mostrato. Un turno di notte vale per il giorno in cui inizia.
export function computeEntries(entries, jobs) {
  const J = new Map(jobs.map((j) => [j.id, j])); const day = {}; const week = {};
  return [...entries].sort((a, b) => a.start - b.start).map((e) => {
    const j = J.get(e.job) || {}; const date = dayStr(e.start); const min = entryMin(e);
    const dk = `${e.job}|${date}`; const wk = `${e.job}|${weekStart(date)}`;
    const room = Math.min(j.otDay ? j.otDay * 60 - (day[dk] || 0) : Infinity, j.otWeek ? j.otWeek * 60 - (week[wk] || 0) : Infinity);
    const reg = Math.min(min, Math.max(0, room)); const ot = min - reg;
    day[dk] = (day[dk] || 0) + reg; week[wk] = (week[wk] || 0) + reg;
    const night = nightMin(e); const r = (j.rate || 0) / 60;
    const pay = r * (min + ot * (j.otPct || 0) / 100 + night * (j.nightPct || 0) / 100) + (e.extra || 0);
    return { ...e, date, min, ot, night, pay, net: pay * (1 - (j.taxPct || 0) / 100) };
  });
}

export function summary(data, from, to, jobId = '', today = dayStr()) {
  const jobs = data.jobs.filter((j) => !jobId || j.id === jobId);
  const ids = new Set(jobs.map((j) => j.id));
  const all = computeEntries(data.entries, data.jobs).filter((e) => ids.has(e.job));
  const absAll = data.days.filter((d) => ids.has(d.job));
  const inR = (d) => d.date >= from && d.date <= to;
  const list = all.filter(inR); const abs = absAll.filter(inR);
  const blank = () => ({ min: 0, ot: 0, night: 0, pay: 0, net: 0, absMin: 0, planned: 0 });
  const tot = blank(); const byJob = {}; const byDay = {};
  const add = (e) => {
    const o = byJob[e.job] ??= blank();
    for (const k of ['min', 'ot', 'night', 'pay', 'net', 'absMin']) { tot[k] += e[k] || 0; o[k] += e[k] || 0; }
  };
  list.forEach((e) => { add(e); byDay[e.date] = (byDay[e.date] || 0) + e.min; });
  abs.forEach((d) => {
    const j = jobs.find((x) => x.id === d.job);
    const pay = TYPES[d.type]?.paid ? d.hours * (j.rate || 0) : 0;
    add({ job: d.job, absMin: d.hours * 60, pay, net: pay * (1 - (j.taxPct || 0) / 100) });
  });
  // Ore previste: dal primo giorno registrato a oggi (oggi solo se c'è già qualcosa)
  // Il saldo conta solo i lavori con un orario previsto e solo fino a oggi (le ferie future no)
  let balance = 0;
  for (const j of jobs) {
    const dates = [...all, ...absAll].filter((x) => x.job === j.id).map((x) => x.date).sort();
    if (!dates.length || !j.schedule?.some(Boolean)) continue;
    const has = new Set(dates); let p = 0;
    const rest = new Set(absAll.filter((x) => x.job === j.id && TYPES[x.type]?.rest).map((x) => x.date));
    const end = to < today ? to : today;
    for (let d = from > dates[0] ? from : dates[0]; d <= end; d = addDays(d, 1)) if (!rest.has(d) && (d < today || has.has(d))) p += (j.schedule[weekday(d)] || 0) * 60;
    (byJob[j.id] ??= blank()).planned = p; tot.planned += p;
    const done = (x) => x.job === j.id && x.date <= today;
    balance += list.filter(done).reduce((a, x) => a + x.min, 0) + abs.filter((x) => done(x) && !TYPES[x.type]?.comp).reduce((a, x) => a + x.hours * 60, 0) - p;
  }
  return { list, abs, tot, byJob, byDay, balance };
}

// Ferie di un anno, in giorni. Mezza giornata = ore segnate / ore previste quel giorno; senza orario previsto ogni voce vale un giorno.
export function vacation(data, j, year, today = dayStr()) {
  const { carry = 0, used: before = 0 } = j.vac?.[year] || {};
  const week = j.schedule.filter(Boolean); const avg = week.reduce((a, b) => a + b, 0) / (week.length || 1);
  let used = before; let booked = 0;
  for (const d of data.days) {
    if (d.job !== j.id || d.type !== 'ferie' || !d.date.startsWith(`${year}-`)) continue;
    const n = week.length ? Math.min(1, d.hours / (j.schedule[weekday(d.date)] || avg)) : 1;
    if (d.date <= today) used += n; else booked += n;
  }
  const total = (j.vacDays || 0) + carry;
  return { total, used, booked, left: total - used - booked };
}
