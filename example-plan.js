// Piano di esempio: Weed (prima fase del piano BARF del nutrizionista).
// Le quantità giornaliere del piano sono divise in 2 pasti uguali.
// L'app NON calcola nulla: questi numeri vanno controllati e modificati
// dal proprietario nella schermata "Piano".

const base = () => ([
  { name: 'Ossa polpose (OP)', grams: 80.5, note: 'pollo, coniglio, collo di tacchino…' },
  { name: 'Carne senza osso (CSO)', grams: 241.5, note: '' },
  { name: 'Organi', grams: 40.25, note: 'di preferenza cuore; ogni tanto fegato, milza, reni' },
  { name: 'Trippa verde', grams: 40.25, note: 'lavata, non sbiancata' },
  { name: 'Verdura e frutta', grams: 40.25, note: 'crude e frullate' },
]);

const pesce = base();
pesce[1] = { name: 'Pesce', grams: 241.5, note: 'al posto della carne · congelato e poi scongelato · quantità da confermare col nutrizionista' };

const broccoli = base();
broccoli[4] = { name: 'Verdura e frutta', grams: 40.25, note: 'oggi broccoli o cavolfiore, crudi e frullati' };

export const EXAMPLE_PLAN = {
  version: 1,
  isExample: true,
  dog: { name: 'Weed', weightKg: 23, info: 'Pitbull femmina · prima fase del piano BARF' },
  meals: [
    { name: 'Mattina', time: '08:00' },
    { name: 'Sera', time: '19:00' },
  ],
  recipes: [
    {
      id: 'carne', name: 'Pasto di carne', items: base(),
      howto: 'Prendi la porzione scongelata dal frigo.\nPesa ogni ingrediente.\nAggiungi la verdura frullata.\nMetti nella ciotola e dai subito.\nLava la ciotola.',
    },
    {
      id: 'pesce', name: 'Pasto di pesce', items: pesce,
      howto: 'Il pesce deve essere già passato dal freezer.\nPesa ogni ingrediente.\nAggiungi la verdura frullata.\nMetti nella ciotola e dai subito.',
    },
    {
      id: 'broccoli', name: 'Carne con broccoli', items: broccoli,
      howto: 'Come il pasto di carne, ma con broccoli o cavolfiore crudi e frullati.',
    },
  ],
  // rotation[giorno 0=lunedì][pasto] = id ricetta
  rotation: [
    ['carne', 'carne'],
    ['carne', 'pesce'],
    ['carne', 'broccoli'],
    ['carne', 'carne'],
    ['carne', 'pesce'],
    ['carne', 'broccoli'],
    ['carne', 'carne'],
  ],
  extras: [
    { id: 'olio', name: 'Olio a rotazione (cocco, lino, mais, girasole, canapa)', qty: '1 cucchiaio da minestra', days: [0, 1, 2, 3, 4, 5, 6], slot: 0 },
    { id: 'kefir', name: 'Kefir (in prova)', qty: '1 cucchiaio da minestra', days: [0, 1, 2, 3, 4, 5, 6], slot: 0 },
    { id: 'uovo', name: 'Uovo', qty: '1 uovo', days: [0, 3], slot: 0 },
    { id: 'omegor', name: 'Omegor Vitality 1000', qty: '1 capsula', days: [0, 1, 2, 3, 4, 5, 6], slot: 1 },
    { id: 'sale', name: 'Sale iodato', qty: '1 pizzico', days: [6], slot: 1 },
  ],
  rules: 'Congela la carne per almeno 4-5 giorni prima di darla.\nPesce: sempre congelato e poi scongelato.\nVIETATI: cioccolato, cipolla e derivati, piccante, noci macadamia, sughi, patate crude, pomodori acerbi, melanzane, uva secca.\nPatata solo cotta.\nOssa ricreative: al massimo 15-20 minuti.',
};
