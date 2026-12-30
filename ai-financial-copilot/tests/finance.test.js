import { test } from "node:test";
import assert from "node:assert/strict";
import { pct, roundRupiah, rp } from "../src/domain/money.js";
import { change, day, daysBetween, expenseByCategory, formatDate, meta, previousRange, rowsBetween, totals } from "../src/domain/transaction.js";

const tx = [
  ["Jual", "Penjualan · QRIS · Manual", 500000, "1 Des", "", "2026-12-01T09:00"],
  ["Ayam", "Bahan baku · Transfer · OCR", -200000, "2 Des", "", "2026-12-02T09:00"],
  ["Gaji", "Gaji karyawan · Tunai · Manual", -300000, "3 Des", "", "2026-12-03T23:59"],
  ["Gas", "Bahan baku · Tunai · Manual", -50000, "4 Des", "", "2026-12-04T00:00"],
];

test("format rupiah dan persen", () => {
  assert.equal(rp(1500000), "Rp1.500.000");
  assert.equal(rp(-2500), "−Rp2.500");
  assert.equal(rp(0), "Rp0");
  assert.equal(pct(12.345), "12,3%");
  assert.equal(pct(null), "—");
});

test("pembulatan rupiah: setengah ke atas", () => {
  assert.equal(roundRupiah(0.5), 1);
  assert.equal(roundRupiah(33.333), 33);
  assert.equal(roundRupiah(-2.5), -2);
});

test("meta memecah kategori, metode, sumber", () => {
  assert.deepEqual(meta(tx[1]), ["Bahan baku", "Transfer", "OCR"]);
});

test("filter periode inklusif di kedua ujung dan menyimpan indeks asli", () => {
  const rows = rowsBetween(tx, "2026-12-02", "2026-12-03");
  assert.deepEqual(rows.map((r) => [r.i, r.d, r.v, r.k]), [
    [1, "2026-12-02", -200000, "Bahan baku"],
    [2, "2026-12-03", -300000, "Gaji karyawan"],
  ]);
  assert.deepEqual(rowsBetween(tx, "2027-01-01", "2027-01-31"), []);
});

test("total pemasukan dan pengeluaran dari nominal bertanda; nol diabaikan", () => {
  assert.deepEqual(totals([{ v: 10 }, { v: -4 }, { v: 0 }, { v: 5 }, { v: -1 }]), { inc: 15, out: 5 });
  assert.deepEqual(totals(tx, (t) => t[2]), { inc: 500000, out: 550000 });
  assert.deepEqual(totals([]), { inc: 0, out: 0 });
});

test("pengeluaran per kategori, terbesar lebih dulu", () => {
  const rows = rowsBetween(tx, "2026-12-01", "2026-12-31");
  assert.deepEqual(expenseByCategory(rows), [["Gaji karyawan", 300000], ["Bahan baku", 250000]]);
  assert.deepEqual(expenseByCategory([]), []);
});

test("perubahan antarperiode", () => {
  assert.equal(change(110, 100), 10);
  assert.equal(change(90, 100), -10);
  assert.equal(change(-50, -100), 50);
  assert.equal(change(50, -100), 150);
  for (const [a, b] of [[1, 0], [1, null], [null, 1]]) assert.equal(change(a, b), null);
});

test("hitungan tanggal melewati batas bulan dan tahun", () => {
  assert.equal(day("2026-12-31", 1), "2027-01-01");
  assert.equal(day("2026-12-01", -1), "2026-11-30");
  assert.equal(daysBetween("2026-12-01", "2026-12-26"), 26);
  assert.deepEqual(previousRange("2026-12-10", "2026-12-16"), ["2026-12-03", "2026-12-09"]);
  assert.equal(formatDate("2026-12-05"), "5 Des 2026");
});
