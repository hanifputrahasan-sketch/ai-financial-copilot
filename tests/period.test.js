import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  MAX_RANGE_DAYS, day, daysBetween, formatRange, getToday, inRange,
  isValidDate, isValidRange, localDate, localDateTime, periodRange,
} from "../src/domain/period.js";

const range = (preset, today, custom) => {
  const p = periodRange(preset, { today, ...custom });
  return [p.startDate, p.endDate, p.previousStartDate, p.previousEndDate];
};

// --- A. tanggal
test("tanggal lokal perangkat, bukan UTC", () => {
  const url = new URL("../src/domain/period.js", import.meta.url).href;
  const code = `import(${JSON.stringify(url)}).then(m=>process.stdout.write(m.localDateTime(new Date("2026-12-31T20:30:00Z"))))`;
  const run = (TZ) => execFileSync(process.execPath, ["-e", code], { env: { ...process.env, TZ } }).toString();
  assert.equal(run("Asia/Jakarta"), "2027-01-01T03:30");
  assert.equal(run("America/New_York"), "2026-12-31T15:30");
});

test("waktu dapat dibekukan", () => {
  assert.equal(getToday(() => new Date(2027, 0, 5, 23, 59)), "2027-01-05");
  assert.equal(localDate(new Date(2026, 2, 7, 0, 0)), "2026-03-07");
  assert.equal(localDateTime(new Date(2026, 2, 7, 9, 5)), "2026-03-07T09:05");
});

test("pergantian tahun, bulan, dan tahun kabisat", () => {
  assert.equal(day("2026-12-31", 1), "2027-01-01");
  assert.equal(day("2028-02-28", 1), "2028-02-29");
  assert.equal(day("2027-02-28", 1), "2027-03-01");
  assert.equal(day("2026-05-01", -1), "2026-04-30");
  assert.equal(daysBetween("2028-02-01", "2028-02-29"), 29);
});

test("tanggal dan rentang divalidasi", () => {
  assert.equal(isValidDate("2028-02-29"), true);
  for (const bad of ["2027-02-29", "2026-04-31", "2026-13-01", "", "26-12-2026", undefined]) assert.equal(isValidDate(bad), false, String(bad));
  assert.equal(isValidRange("2026-12-26", "2026-12-26"), true);
  assert.equal(isValidRange("2026-12-27", "2026-12-26"), false);
  assert.equal(isValidRange("0002-12-01", "2026-12-26"), false);
  assert.equal(isValidRange("2026-01-01", day("2026-01-01", MAX_RANGE_DAYS)), false);
});

test("perbandingan inklusif, mengabaikan jam", () => {
  assert.equal(inRange("2026-12-01T00:00", "2026-12-01", "2026-12-31"), true);
  assert.equal(inRange("2026-12-31T23:59", "2026-12-01", "2026-12-31"), true);
  assert.equal(inRange("2027-01-01T00:00", "2026-12-01", "2026-12-31"), false);
  assert.equal(inRange("2026-11-30T23:59", "2026-12-01", "2026-12-31"), false);
});

// --- B & C. preset dan periode sebelumnya
test("Hari Ini", () => {
  assert.deepEqual(range("today", "2027-01-01"), ["2027-01-01", "2027-01-01", "2026-12-31", "2026-12-31"]);
});

test("7 Hari Terakhir", () => {
  assert.deepEqual(range("last7", "2027-01-03"), ["2026-12-28", "2027-01-03", "2026-12-21", "2026-12-27"]);
});

test("Bulan Ini dibandingkan dengan tanggal yang sama bulan lalu", () => {
  assert.deepEqual(range("thisMonth", "2026-12-26"), ["2026-12-01", "2026-12-26", "2026-11-01", "2026-11-26"]);
  assert.deepEqual(range("thisMonth", "2027-01-05"), ["2027-01-01", "2027-01-05", "2026-12-01", "2026-12-05"]);
});

test("Bulan Ini di akhir bulan: pembanding berhenti di akhir bulan yang lebih pendek", () => {
  assert.deepEqual(range("thisMonth", "2026-12-31"), ["2026-12-01", "2026-12-31", "2026-11-01", "2026-11-30"]);
  assert.deepEqual(range("thisMonth", "2027-03-31"), ["2027-03-01", "2027-03-31", "2027-02-01", "2027-02-28"]);
  assert.deepEqual(range("thisMonth", "2028-03-30"), ["2028-03-01", "2028-03-30", "2028-02-01", "2028-02-29"]);
});

test("Bulan Lalu satu bulan kalender penuh", () => {
  assert.deepEqual(range("lastMonth", "2027-01-15"), ["2026-12-01", "2026-12-31", "2026-11-01", "2026-11-30"]);
  assert.deepEqual(range("lastMonth", "2028-03-01"), ["2028-02-01", "2028-02-29", "2028-01-01", "2028-01-31"]);
});

test("Periode Kustom: pembanding sama panjang dan menempel", () => {
  const p = periodRange("custom", { today: "2027-01-10", from: "2026-12-30", to: "2027-01-02" });
  assert.equal(daysBetween(p.previousStartDate, p.previousEndDate), daysBetween(p.startDate, p.endDate));
  assert.equal(day(p.previousEndDate, 1), p.startDate);
  assert.throws(() => periodRange("custom", { today: "2027-01-10", from: "2027-01-02", to: "2027-01-01" }), RangeError);
  assert.throws(() => periodRange("lainnya", { today: "2027-01-10" }), RangeError);
});

test("pembanding tidak pernah tumpang tindih sepanjang dua tahun", () => {
  for (let k = 0; k < 800; k++) {
    const today = day("2027-01-01", k);
    for (const preset of ["today", "last7", "thisMonth", "lastMonth"]) {
      const p = periodRange(preset, { today });
      assert.ok(p.startDate <= p.endDate && p.previousStartDate <= p.previousEndDate && p.previousEndDate < p.startDate, `${preset} ${today}`);
      if (preset !== "thisMonth") assert.equal(day(p.previousEndDate, 1), p.startDate, `${preset} ${today}`);
    }
  }
});

test("label", () => {
  const p = periodRange("thisMonth", { today: "2026-12-26" });
  assert.deepEqual([p.label, p.previousLabel], ["1–26 Desember 2026", "1–26 Nov"]);
  assert.equal(periodRange("today", { today: "2026-12-26" }).label, "26 Desember 2026");
  assert.equal(periodRange("lastMonth", { today: "2026-12-26" }).previousLabel, "Oktober");
  assert.equal(formatRange("2026-11-28", "2026-12-03"), "28 November–3 Desember 2026");
  assert.equal(formatRange("2026-12-28", "2027-01-03", { year: false }), "28 Desember 2026–3 Januari 2027");
});
