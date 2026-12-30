// Transaksi dan periode. Bentuk transaksi saat ini masih array posisi dari prototype:
// [deskripsi, "kategori · metode · sumber", nominal bertanda, label tanggal, catatan, ISO datetime]

const DAY_MS = 864e5;

export const meta = (t) => t[1].split(" · ");

/** Geser tanggal "YYYY-MM-DD" sebanyak n hari. */
export const day = (date, n) => new Date(Date.parse(date) + n * DAY_MS).toISOString().slice(0, 10);

export const formatDate = (date) =>
  new Date(date).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Jumlah hari dalam rentang, inklusif. */
export const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;

/** Rentang sebelumnya dengan panjang sama, berakhir sehari sebelum `from`. */
export const previousRange = (from, to) => [day(from, -daysBetween(from, to)), day(from, -1)];

/** Transaksi dalam periode, diubah ke bentuk baris {i, t, d, v, k, m}. `i` = indeks asli. */
export const rowsBetween = (transactions, from, to) =>
  transactions
    .map((t, i) => ({ i, t, d: t[5].slice(0, 10), v: t[2], k: meta(t)[0], m: meta(t)[1] }))
    .filter((row) => row.d >= from && row.d <= to);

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
