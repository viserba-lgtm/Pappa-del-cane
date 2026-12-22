// PDF minimo scritto a mano (Helvetica, A4): niente librerie, funziona senza rete.
const W = 595, H = 842, M = 40;
const enc = (s) => [...String(s)].map((c) => {
  if (c === '€') return '\\200';
  if (c === '–' || c === '−') return '-';
  if (c === '’') return "'";
  const n = c.codePointAt(0);
  if (n > 255) return '?';
  return n > 126 || '()\\'.includes(c) ? '\\' + n.toString(8).padStart(3, '0') : n < 32 ? ' ' : c;
}).join('');

// cols: [{label, x, max}] ; rows: [[...]] ; head/foot: righe di testo
export function makePdf({ title, head, cols, rows, foot }) {
  const pages = []; let c, y;
  const text = (x, yy, s, size = 9, bold = false) => { c.push(`BT /F${bold ? 2 : 1} ${size} Tf ${x} ${yy} Td (${enc(s)}) Tj ET`); };
  const line = () => { c.push(`0.75 G ${M} ${y - 4} m ${W - M} ${y - 4} l S`); };
  const header = () => { cols.forEach((k) => text(k.x, y, k.label, 9, true)); line(); y -= 17; };
  const page = () => { c = []; pages.push(c); y = H - M - 10; };
  page(); text(M, y, title, 17, true); y -= 20;
  head.forEach((s) => { text(M, y, s, 10); y -= 14; }); y -= 8; header();
  for (const r of rows) {
    if (y < M + 20) { page(); header(); }
    r.forEach((s, i) => { s = String(s); const m = cols[i].max || 99; text(cols[i].x, y, s.length > m ? s.slice(0, m - 1) + '.' : s); }); y -= 14;
  }
  if (y < M + 20 + foot.length * 15) page();
  y -= 6; line(); y -= 20;
  foot.forEach((s) => { text(M, y, s, 11, true); y -= 15; });
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`,
    ...['Helvetica', 'Helvetica-Bold'].map((f) => `<</Type/Font/Subtype/Type1/BaseFont/${f}/Encoding/WinAnsiEncoding>>`)];
  pages.forEach((p, i) => {
    const s = [...p, `BT /F1 8 Tf ${W - M - 50} 24 Td (${i + 1} di ${pages.length}) Tj ET`].join('\n');
    objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>`, `<</Length ${s.length}>>\nstream\n${s}\nendstream`);
  });
  let out = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  return out + `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
}
