// Piano di Weed a novembre 2026.
// Dose del giorno = peso del cane × percentuale (decisa dal proprietario e dal nutrizionista).
// 28 kg × 2,68% = 750 g. Se ingrassa si abbassa la percentuale.
//
// Ogni ingrediente:
//   mode:  'pct' = % della dose del giorno · 'g' = grammi fissi (pacco intero) · 'pz' = pezzi (testo)
//   split: 'half' = diviso tra i pasti · 'any' = una volta al giorno, a pranzo o a cena · 0/1 = solo in quel pasto
//   frozen: true se sta nel freezer (serve per il promemoria "togli dal freezer")
//   pack:  grammi di un pezzo congelato (es. 125): il promemoria dice quando tirare fuori un pezzo intero
// Le quantità sono per la GIORNATA intera.

const it = (name, mode, value, split, frozen, note = '', pack) => ({ name, mode, value, split, frozen, note, ...(pack ? { pack } : {}) });
// frattaglie: blocco da 500 g a settimana tagliato in 4 pezzi da 125 g.
// Un pezzo fa 2 giorni (lun-mar, mer-gio, ven-sab); la domenica sera un pezzo intero.
const fratt = () => it('Frattaglie', 'g', 62.5, 'any', true, 'cuore; ogni tanto fegato, milza, reni', 125);

export const EXAMPLE_PLAN = {
  version: 6,
  isExample: true,
  dog: { name: 'Weed', weightKg: 28, info: 'Pitbull femmina · dose ridotta perché era ingrassata' },
  dosePct: 2.68,
  thawDays: 2,
  meals: [
    { name: 'Pranzo', time: '13:00' },
    { name: 'Cena', time: '20:00' },
  ],
  // base proteica: cambia ogni giorno (60% della dose)
  bases: [
    // giorni della ricotta: 500 g a settimana divisi in 2 giorni.
    // 225 g di ricotta in un pasto e 225 g di carne nell'altro (a scelta)
    { id: 'ric', name: 'Ricotta e carne', items: [
      it('Ricotta', 'pct', 30, 'any', false, 'in un pasto; nell\'altro la carne'),
      it('Carne', 'pct', 30, 'any', true, 'nel pasto senza ricotta'),
      fratt(),
    ] },
    { id: 'car', name: 'Carne', items: [it('Carne', 'pct', 60, 'half', true), fratt()] },
    { id: 'pes', name: 'Pesce', items: [it('Pesce', 'pct', 60, 'half', true, 'sempre passato dal freezer'), fratt()] },
    { id: 'tri', name: 'Trippa verde', items: [
      it('Trippa verde', 'g', 500, 0, true, 'pacco intero', 500),
      it('Frattaglie', 'g', 125, 1, true, 'un pezzo intero', 125),
    ] },
  ],
  // week[0 = lunedì] = id della base proteica
  week: ['ric', 'car', 'pes', 'ric', 'car', 'pes', 'tri'],
  // ogni giorno, oltre alla base proteica: l'osso fa parte del pasto, frutta e verdura sono in aggiunta (add: true)
  everyDay: [
    it('Osso polposo', 'pz', '1 ala di pollo', 'any', true, 'al posto del 20%'),
    { ...it('Frutta o verdura', 'pct', 10, 'half', false, 'cruda e frullata · in aggiunta'), add: true },
  ],
  extras: [
    { id: 'olio', name: 'Olio', qty: '1 cucchiaio da minestra', days: [0, 1, 2, 3, 4, 5, 6], slot: 'any', variants: ['cocco', 'lino', 'mais', 'girasole', 'canapa'] },
    { id: 'kefir', name: 'Kefir', qty: '1 cucchiaio da minestra', days: [0, 1, 2, 3, 4, 5, 6], slot: 'any' },
    { id: 'omegor', name: 'Omegor Vitality 1000', qty: '1 capsula', days: [0, 1, 2, 3, 4, 5, 6], slot: 1 },
    { id: 'uovo', name: 'Uovo', qty: '1 uovo', days: [], perWeek: 2, slot: 1 },
  ],
  rules: 'Percentuali della nutrizionista: carne 60%, osso polposo 20%, frattaglie 10%, trippa verde 10%, più frutta e verdura 10% in aggiunta.\nSe ingrassa si abbassa la percentuale sul peso (es. da 2,8% a 2,7%).\nTira fuori dal freezer 2 giorni prima e metti in frigo.\nPesce: sempre congelato e poi scongelato.\nVIETATI: cioccolato, cipolla e derivati, piccante, noci macadamia, sughi, patate crude, pomodori acerbi, melanzane, uva secca.\nPatata solo cotta.',
};
