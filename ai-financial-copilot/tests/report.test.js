import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { averagePerDay, bucketRows, isHppRow, reportRange, summarize } from "../src/domain/report.js";

const rows = [
  { d: "2026-12-01", v: 1000000, k: "Penjualan" },
  { d: "2026-12-07", v: -250000, k: "Bahan baku" },
  { d: "2026-12-08", v: -50000, k: "Kemasan" },
  { d: "2026-12-26", v: -100000, k: "Gaji karyawan" },
];

test("ringkasan dengan asumsi HPP", () => {
  assert.deepEqual(summarize(rows), {
    inc: 1000000, out: 400000, hpp: 300000, gross: 700000, opex: 100000, net: 600000, cash: 600000,
  });
});

test("tanpa asumsi HPP: HPP dan laba tidak dihitung, arus kas tetap ada", () => {
  assert.deepEqual(summarize(rows, { assumeHpp: false }), {
    inc: 1000000, out: 400000, hpp: null, gross: null, opex: 100000, net: null, cash: 600000,
  });
});

test("periode tanpa transaksi", () => {
  assert.deepEqual(summarize([]), { inc: 0, out: 0, hpp: 0, gross: 0, opex: 0, net: 0, cash: 0 });
});

test("pemasukan berkategori bahan baku bukan HPP", () => {
  assert.equal(isHppRow({ v: 5000, k: "Bahan baku" }), false);
  assert.equal(isHppRow({ v: -5000, k: "Kemasan" }), true);
});

test("rentang preset dipakai apa adanya; kustom dibandingkan dengan rentang sebelumnya", () => {
  const preset = ["2026-12-01", "2026-12-26", "2026-11-01", "2026-11-26"];
  assert.equal(reportRange(preset), preset);
  assert.deepEqual(reportRange(null, "2026-12-10", "2026-12-16"), ["2026-12-10", "2026-12-16", "2026-12-03", "2026-12-09"]);
});

test("grafik: mingguan untuk > 14 hari, harian untuk ≤ 14 hari", () => {
  const weekly = bucketRows(rows, "2026-12-01", "2026-12-26");
  assert.deepEqual(weekly.map((b) => [b.from, b.to, b.rows.length]), [
    ["2026-12-01", "2026-12-07", 2], ["2026-12-08", "2026-12-14", 1],
    ["2026-12-15", "2026-12-21", 0], ["2026-12-22", "2026-12-26", 1],
  ]);
  assert.equal(bucketRows(rows, "2026-12-01", "2026-12-14").length, 14);
  assert.equal(averagePerDay(400000, 26), 15385);
});

test("modul domain tidak bergantung pada browser", () => {
  const dir = new URL("../src/domain/", import.meta.url);
  for (const file of readdirSync(dir)) {
    const code = readFileSync(new URL(file, dir), "utf8").replace(/\/\/.*|\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(code, /\b(window|document|localStorage)\b/, file);
  }
});
