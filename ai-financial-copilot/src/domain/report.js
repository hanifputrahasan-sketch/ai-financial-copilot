// Ringkasan laporan. ASUMSI PROTOTYPE (belum diubah, lihat audit C2):
//  - "HPP" = seluruh pembelian bahan baku dan kemasan pada periode. Ini bukan HPP aktual
//    karena stok awal dan akhir tidak tercatat.
//  - Akibatnya laba bersih estimasi = pemasukan − pengeluaran, angkanya SAMA dengan arus kas bersih.
//    Keduanya tetap field terpisah karena maknanya berbeda; definisi diputuskan di Fase 1.2.4.
import { day, daysBetween, previousRange, totals } from "./transaction.js";
import { roundRupiah } from "./money.js";

export const HPP_CATEGORIES = ["Bahan baku", "Kemasan"];

export const isHppRow = (row) => row.v < 0 && HPP_CATEGORIES.includes(row.k);

export const netProfitEstimate = (inc, out) => inc - out;

/** rows: {v, k}. Bila assumeHpp false, HPP, laba kotor, dan laba bersih bernilai null. */
export function summarize(rows, { assumeHpp = true } = {}) {
  const { inc, out } = totals(rows);
  const hpp = totals(rows.filter(isHppRow)).out;
  return {
    inc,
    out,
    hpp: assumeHpp ? hpp : null,
    gross: assumeHpp ? inc - hpp : null,
    opex: out - hpp,
    net: assumeHpp ? netProfitEstimate(inc, out) : null,
    cash: inc - out,
  };
}

/** [dari, sampai, pembandingDari, pembandingSampai]. `preset` null = rentang kustom. */
export const reportRange = (preset, from, to) => preset || [from, to, ...previousRange(from, to)];

/** Kelompok harian (≤14 hari) atau mingguan untuk grafik tren. */
export function bucketRows(rows, from, to) {
  const length = daysBetween(from, to);
  const step = length <= 14 ? 1 : 7;
  const buckets = [];
  for (let k = 0; k < length; k += step) {
    const start = day(from, k);
    const end = day(start, step - 1) > to ? to : day(start, step - 1);
    buckets.push({ from: start, to: end, rows: rows.filter((r) => r.d >= start && r.d <= end) });
  }
  return buckets;
}

export const averagePerDay = (total, days) => roundRupiah(total / days);
