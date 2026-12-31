// Transaksi dan periode. Bentuk transaksi saat ini masih array posisi dari prototype:
// [deskripsi, "kategori · metode · sumber", nominal bertanda, label tanggal, catatan, ISO datetime]
// Perhitungan tanggal ada di period.js; diekspor ulang agar pemakai lama tidak berubah.
import { inRange } from "./period.js";

export { day, daysBetween, previousRange } from "./period.js";

export const meta = (t) => t[1].split(" · ");

export const CATEGORIES = Object.freeze({
  income: Object.freeze(["Penjualan", "Lainnya"]),
  expense: Object.freeze(["Bahan baku", "Gaji karyawan", "Sewa tempat", "Listrik, air, gas", "Kemasan", "Lainnya"]),
});

export const isValidCategory = (type, category) => Boolean(CATEGORIES[type]?.includes(category));

/**
 * [{t, i}] dari tanggal transaksi terbaru. `i` = indeks asli.
 * Tanggal sama persis: urutan daftar dipertahankan (yang lebih baru dibuat ada di depan).
 */
export const latestFirst = (transactions) =>
  transactions.map((t, i) => ({ t, i })).sort((a, b) => b.t[5].localeCompare(a.t[5]) || a.i - b.i);

export const formatDate = (date) =>
  new Date(date).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Transaksi dalam periode, diubah ke bentuk baris {i, t, d, v, k, m}. `i` = indeks asli. */
export const rowsBetween = (transactions, from, to) =>
  transactions
    .map((t, i) => ({ i, t, d: t[5].slice(0, 10), v: t[2], k: meta(t)[0], m: meta(t)[1] }))
    .filter((row) => inRange(row.d, from, to));

/** Total pemasukan dan pengeluaran (keduanya positif). */
export function totals(items, amountOf = (row) => row.v) {
  let inc = 0;
  let out = 0;
  for (const item of items) {
    const amount = amountOf(item);
    if (amount > 0) inc += amount;
    else if (amount < 0) out -= amount;
  }
  return { inc, out };
}

/** [[kategori, total], ...] pengeluaran, terbesar lebih dulu. */
export function expenseByCategory(rows) {
  const sums = {};
  rows.filter((r) => r.v < 0).forEach((r) => (sums[r.k] = (sums[r.k] || 0) - r.v));
  return Object.entries(sums).sort((a, b) => b[1] - a[1]);
}

/** Perubahan persen terhadap periode lalu; null bila tidak bisa dibandingkan. */
export const change = (value, previous) =>
  value == null || previous == null || !previous ? null : ((value - previous) / Math.abs(previous)) * 100;
