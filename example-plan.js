// Piano di Weed a novembre 2026 (28 kg, totale 750 g al giorno).
// L'app NON decide le dosi: usa le percentuali della nutrizionista e il totale
// scritto dal proprietario. Ogni ingrediente può essere:
//   { mode: 'pct', value: 30 }   -> 30% del totale giornaliero (si aggiorna se cambia il totale)
//   { mode: 'g',   value: 500 }  -> grammi fissi (es. un pacco intero)
//   { mode: 'pz',  value: '1 ala di pollo' } -> pezzi, si mostra il testo
// Le dosi sono per UN pasto.

const HOW = 'Prendi dal frigo la porzione scongelata.\nPesa gli ingredienti.\nAggiungi gli extra indicati sotto.\nMetti nella ciotola e dai subito.';

const it = (name, mode, value, frozen, note = '') => ({ name, mode, value, frozen, note });
const resto = () => [
  it('Osso polposo', 'pz', '1 ala di pollo', true, '20% del totale'),
  it('Frattaglie', 'pct', 10, true, 'cuore; ogni tanto fegato, milza, reni'),
  it('Frutta o verdura', 'pct', 10, false, 'cruda e frullata · in aggiunta al totale'),
];

const coppia = (id, name, proteine) => ([
  { id: id + '-p', name, items: proteine(), howto: HOW },
  { id: id + '-c', name: name + ' + osso e frattaglie', items: [...proteine(), ...resto()], howto: HOW },
]);

const recipes = [
  ...coppia('lun', 'Ricotta e carne', () => [
    it('Ricotta', 'g', 125, false, 'fisso: 250 g al giorno'),
    it('Carne', 'g', 125, true, 'fisso: 250 g al giorno'),
  ]),
  ...coppia('car', 'Carne', () => [it('Carne', 'pct', 30, true)]),
  ...coppia('pes', 'Pesce', () => [it('Pesce', 'pct', 30, true, 'sempre passato dal freezer')]),
  ...coppia('gio', 'Ricotta e carne', () => [it('Ricotta', 'pct', 15, false), it('Carne', 'pct', 15, true)]),
  { id: 'tri-p', name: 'Trippa verde', items: [it('Trippa verde', 'g', 500, true, 'pacco intero da 500 g')], howto: HOW },
  { id: 'tri-c', name: 'Osso, frattaglie e verdura', items: resto(), howto: HOW },
];

export const EXAMPLE_PLAN = {
  version: 2,
  isExample: true,
  dog: { name: 'Weed', weightKg: 28, info: 'Pitbull femmina · dose ridotta perché era ingrassata' },
  dailyTotal: 750,
  thawDays: 2,
  meals: [
    { name: 'Pranzo', time: '13:00' },
    { name: 'Cena', time: '20:00' },
  ],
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
  rules: 'Percentuali della nutrizionista: carne 60%, osso polposo 20%, frattaglie 10%, trippa verde 10%, più frutta e verdura 10% in aggiunta.\nTira fuori dal freezer 2 giorni prima e metti in frigo.\nPesce: sempre congelato e poi scongelato.\nVIETATI: cioccolato, cipolla e derivati, piccante, noci macadamia, sughi, patate crude, pomodori acerbi, melanzane, uva secca.\nPatata solo cotta.',
};
