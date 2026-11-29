// Piano di Weed a novembre 2026 (28 kg, totale ridotto a 750 g al giorno).
// L'app NON calcola nulla da sola: questi numeri li decide il proprietario
// e si cambiano nella scheda "Piano".
// Quantità: un numero = grammi; un testo (es. "1 ala") = si mostra così com'è;
// vuoto = "?" da completare.

const ala = { name: 'Osso polposo', grams: '1 ala di pollo', note: '', frozen: true };
const frattaglie = { name: 'Frattaglie', grams: '', note: 'cuore; ogni tanto fegato, milza, reni', frozen: true };
const verdura = { name: 'Frutta o verdura', grams: '', note: 'cruda e frullata', frozen: false };

const mezzo = (items) => items; // le dosi qui sotto sono già per un pasto (metà giornata)

const r = (id, name, proteine, howto) => ({
  id, name,
  pranzo: mezzo(proteine.map((p) => ({ ...p }))),
  howto,
});

const HOW = 'Prendi dal frigo la porzione scongelata.\nPesa gli ingredienti.\nAggiungi gli extra indicati sotto.\nMetti nella ciotola e dai subito.';

const ricette = [
  r('lun', 'Ricotta e carne', [
    { name: 'Ricotta', grams: 125, note: '', frozen: false },
    { name: 'Carne', grams: 125, note: '', frozen: true },
  ], HOW),
  r('car', 'Carne', [{ name: 'Carne', grams: 225, note: '', frozen: true }], HOW),
  r('pes', 'Pesce', [{ name: 'Pesce', grams: 225, note: 'sempre passato dal freezer', frozen: true }], HOW),
  r('gio', 'Ricotta e carne (metà e metà)', [
    { name: 'Ricotta', grams: 112.5, note: '', frozen: false },
    { name: 'Carne', grams: 112.5, note: '', frozen: true },
  ], HOW),
  r('tri', 'Trippa verde', [{ name: 'Trippa verde', grams: 500, note: 'tutta a pranzo', frozen: true }], HOW),
];

// pranzo = metà delle proteine; cena = l'altra metà + osso, frattaglie e verdura
const recipes = [];
for (const x of ricette) {
  recipes.push({ id: x.id + '-p', name: x.name, items: x.pranzo, howto: x.howto });
  if (x.id === 'tri') {
    recipes.push({ id: 'tri-c', name: 'Osso, frattaglie e verdura', items: [{ ...ala }, { ...frattaglie }, { ...verdura }], howto: HOW });
  } else {
    recipes.push({ id: x.id + '-c', name: x.name + ' + osso e frattaglie', items: [...x.pranzo.map((p) => ({ ...p })), { ...ala }, { ...frattaglie }, { ...verdura }], howto: HOW });
  }
}

export const EXAMPLE_PLAN = {
  version: 2,
  isExample: true,
  dog: { name: 'Weed', weightKg: 28, info: 'Pitbull femmina · dose ridotta a 750 g al giorno (nov 2026)' },
  meals: [
    { name: 'Pranzo', time: '13:00' },
    { name: 'Cena', time: '20:00' },
  ],
  thawDays: 2,
  recipes,
  // rotation[giorno 0=lunedì][pasto] = id ricetta
  rotation: [
    ['lun-p', 'lun-c'],
    ['car-p', 'car-c'],
    ['pes-p', 'pes-c'],
    ['gio-p', 'gio-c'],
    ['car-p', 'car-c'],
    ['pes-p', 'pes-c'],
    ['tri-p', 'tri-c'],
  ],
  extras: [
    { id: 'olio', name: 'Olio a rotazione (cocco, lino, mais, girasole, canapa)', qty: '1 cucchiaio da minestra', days: [0, 1, 2, 3, 4, 5, 6], slot: 0 },
    { id: 'kefir', name: 'Kefir', qty: '1 cucchiaio da minestra', days: [0, 1, 2, 3, 4, 5, 6], slot: 0 },
    { id: 'omegor', name: 'Omegor Vitality 1000', qty: '1 capsula', days: [0, 1, 2, 3, 4, 5, 6], slot: 1 },
    { id: 'uovo', name: 'Uovo', qty: '1 uovo', days: [], perWeek: 2, slot: 1 },
  ],
  rules: 'Tira fuori dal freezer 2 giorni prima e metti in frigo.\nPesce: sempre congelato e poi scongelato.\nVIETATI: cioccolato, cipolla e derivati, piccante, noci macadamia, sughi, patate crude, pomodori acerbi, melanzane, uva secca.\nPatata solo cotta.',
};
