// Perilaku prototype harus sama dengan rekaman yang dibuat SEBELUM migrasi domain (Fase 1.2.2).
// Jangan membuat ulang fixture hanya agar tes lolos: selidiki dulu penyebab selisihnya.
// Prompt 03 memperbarui 5 entri saja: halaman0, dashboard7Hari, dashboardBulanLalu (KPI kini dari
// transaksi), laporan (tanggal "Dibuat"), laporanKustom (batas min/max tanggal dihapus).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadPrototype } from "./helpers/loadPrototype.js";
import { characterize } from "./helpers/scenarios.js";

const baseline = JSON.parse(readFileSync(new URL("./fixtures/prototype-baseline.json", import.meta.url)));
const actual = characterize(() => loadPrototype());

for (const name of Object.keys(baseline)) {
  test(`parity: ${name}`, () => assert.deepEqual(actual[name], baseline[name]));
}

test("parity: tidak ada skenario tanpa rekaman", () => {
  assert.deepEqual(Object.keys(actual), Object.keys(baseline));
});
