// Resep, HPP per porsi, dan food cost.
// Bahan: {n, u, price, qty, del?}. Baris resep: [bahan, takaran, satuan].
import { roundRupiah } from "./money.js";

export const UNITS = ["gram", "kilogram", "ml", "liter", "pcs"];

export const UNIT_CONVERSIONS = {
  "gram>kilogram": 0.001,
  "kilogram>gram": 1000,
  "ml>liter": 0.001,
  "liter>ml": 1000,
};

/** Biaya satu bahan dalam resep; null bila data belum cukup. Belum memperhitungkan susut. */
export function ingredientCost(ingredient, qty, unit) {
  if (!ingredient) return null;
  const factor = unit == ingredient.u ? 1 : UNIT_CONVERSIONS[`${unit}>${ingredient.u}`];
  return ingredient.del || !ingredient.price || !ingredient.qty || !factor || !(qty > 0)
    ? null
    : roundRupiah((qty * factor * ingredient.price) / ingredient.qty);
}

/** Alasan biaya bahan tidak bisa dihitung; "" bila tidak ada masalah. */
export function ingredientIssue(ingredient, qty, unit) {
  if (!ingredient) return "Bahan tidak ditemukan";
  if (ingredient.del) return `${ingredient.n} sudah dihapus`;
  if (!ingredient.price || !ingredient.qty) return `Harga ${ingredient.n} belum diisi`;
  if (unit != ingredient.u && !UNIT_CONVERSIONS[`${unit}>${ingredient.u}`])
    return `Satuan ${unit} tidak kompatibel dengan ${ingredient.u} (${ingredient.n})`;
  if (!(qty > 0)) return `Takaran ${ingredient.n} belum diisi`;
  return "";
}

/** HPP per porsi; null bila resep kosong atau ada bahan yang belum lengkap. */
export function recipeCost(menu) {
  if (!menu.r.length) return null;
  const costs = menu.r.map((line) => ingredientCost(...line));
  return costs.includes(null) ? null : costs.reduce((a, b) => a + b, 0);
}

export const recipeIssues = (menu) =>
  menu.r.length
    ? menu.r.map((line) => ingredientIssue(...line)).filter(Boolean).join(". ")
    : "Resep belum diisi";

/** Harga beli per satuan dasar. */
export const unitPrice = (ingredient) => roundRupiah(ingredient.price / ingredient.qty);

export const foodCostPct = (cost, price) => (cost == null ? null : (cost / price) * 100);

/** Margin kotor per porsi: harga jual − HPP. */
export const grossMargin = (cost, price) => (cost == null ? null : price - cost);

export const foodCostStatus = (percent, controlled, high) =>
  percent == null
    ? "Belum dapat dihitung"
    : percent <= controlled
      ? "Terkendali"
      : percent <= high
        ? "Perlu Diperhatikan"
        : "Tinggi";

/** Harga jual acuan agar food cost mencapai target, dibulatkan ke atas per `step` rupiah. */
export const referencePrice = (cost, targetPercent, step = 500) =>
  Math.ceil(((cost / targetPercent) * 100) / step) * step;

export const averageRecipeCost = (costs) =>
  costs.length ? roundRupiah(costs.reduce((a, b) => a + b, 0) / costs.length) : null;

/** Rata-rata sederhana antar-menu (tidak dibobot penjualan). items: {f} */
export const averageFoodCost = (items) =>
  items.length ? items.reduce((a, x) => a + x.f, 0) / items.length : null;

/** Σ HPP porsi × porsi terjual. items: {h, sold} */
export const totalEstimatedCost = (items) => items.reduce((a, x) => a + x.h * x.sold, 0);

/** [[nama bahan, biaya], ...] menurut porsi terjual, terbesar lebih dulu. items: {m, sold} */
export function ingredientUsageCost(items) {
  const usage = {};
  items.forEach((x) =>
    x.m.r.forEach((line) => (usage[line[0].n] = (usage[line[0].n] || 0) + ingredientCost(...line) * x.sold))
  );
  return Object.entries(usage).sort((a, b) => b[1] - a[1]);
}
