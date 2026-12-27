export const UNITS = ['gram', 'kilogram', 'ml', 'liter', 'pcs'];

export const UNIT_CONV = {
  'gram>kilogram': 0.001,
  'kilogram>gram': 1000,
  'ml>liter': 0.001,
  'liter>ml': 1000,
};

export const metaTx = (t) => String(t?.[1] || ' · · Manual').split(' · ');

export const chg = (v, p) => (v == null || p == null || !p ? null : ((v - p) / Math.abs(p)) * 100);

export const calcIngredientCost = (g, q, u) => {
  if (!g || g.del || !g.price || !g.qty || !(q > 0)) return null;
  const f = u === g.u ? 1 : UNIT_CONV[`${u}>${g.u}`];
  return f ? Math.round((q * f * g.price) / g.qty) : null;
};

export const ingredientIssue = (g, q, u) => {
  if (!g) return 'Bahan tidak ditemukan';
  if (g.del) return `${g.n} sudah dihapus`;
  if (!g.price || !g.qty) return `Harga ${g.n} belum diisi`;
  if (u !== g.u && !UNIT_CONV[`${u}>${g.u}`]) return `Satuan ${u} tidak kompatibel dengan ${g.u} (${g.n})`;
  if (!(q > 0)) return `Takaran ${g.n} belum diisi`;
  return '';
};

export const calcMenuHpp = (m) => {
  if (!m?.r?.length) return null;
  const costs = m.r.map(([g, q, u]) => calcIngredientCost(g, q, u));
  if (costs.includes(null)) return null;
  return costs.reduce((a, b) => a + b, 0);
};

export const missingRecipeNote = (m) => {
  if (!m?.r?.length) return 'Resep belum diisi';
  const issues = m.r.map(([g, q, u]) => ingredientIssue(g, q, u)).filter(Boolean);
  return issues.length ? issues.join('. ') : 'Resep belum diisi';
};

export const aggregateTransactions = (rows, assumeHpp = true) => {
  const sum = (pred) => rows.filter(pred).reduce((acc, x) => acc + Math.abs(x.v), 0);
  const inc = sum((x) => x.v > 0);
  const out = sum((x) => x.v < 0);
  const hpp = sum((x) => x.v < 0 && (x.k === 'Bahan baku' || x.k === 'Kemasan'));
  return {
    inc,
    out,
    hpp: assumeHpp ? hpp : null,
    gross: assumeHpp ? inc - hpp : null,
    opex: out - hpp,
    net: assumeHpp ? inc - out : null,
    cash: inc - out,
  };
};
