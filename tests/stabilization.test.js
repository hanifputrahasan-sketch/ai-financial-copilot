// Fase 1.2.4 Prompt 02: rincian Laba Kotor, selector, urutan transaksi, kategori, jawaban keuangan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPrototype } from "./helpers/loadPrototype.js";
import { rowsForMetric, summarize } from "../src/domain/report.js";
import { CATEGORIES, isValidCategory, latestFirst } from "../src/domain/transaction.js";
import { selectActiveIngredients, selectActiveMenus } from "../src/store/selectors.js";
import { createDataStore } from "../src/store/dataStore.js";
import { createMemoryStorage } from "../src/data/storage/localStorageAdapter.js";
import { createSeed } from "../src/data/seed/initialData.js";

const base = { date: "2026-12-26T10:00", method: "Tunai", source: "Manual", description: "Uji" };
const income = (amount, extra) => ({ ...base, type: "income", category: "Penjualan", amount, ...extra });
const expense = (amount, extra) => ({ ...base, type: "expense", category: "Lainnya", amount, ...extra });

// --- 1 & 2: rincian Laba Kotor
const rows = [
  { v: 1000, k: "Penjualan" }, { v: -300, k: "Bahan baku" }, { v: -50, k: "Kemasan" }, { v: -200, k: "Gaji karyawan" },
];

test("rincian Laba Kotor tanpa beban operasional", () => {
  assert.deepEqual(rowsForMetric(rows, "gross").map((r) => r.k), ["Penjualan", "Bahan baku", "Kemasan"]);
});

test("jumlah rincian sama dengan nilai tiap KPI", () => {
  const totals = summarize(rows);
  for (const metric of ["inc", "out", "hpp", "gross", "opex", "net", "cash"]) {
    const sum = rowsForMetric(rows, metric).reduce((a, r) => a + r.v, 0);
    assert.equal(Math.abs(sum), Math.abs(totals[metric]), metric);
  }
});

test("drawer Laba Kotor pada data demo: baris berjumlah Rp25.850.000", () => {
  const app = loadPrototype();
  app.run("drill('gross')");
  const html = app.run("dr.innerHTML");
  const amounts = [...html.matchAll(/<span class="(?:up|down)">(−?)Rp([\d.]+)<\/span>/g)].map(
    ([, minus, n]) => (minus ? -1 : 1) * Number(n.replaceAll(".", ""))
  );
  assert.equal(amounts.reduce((a, b) => a + b, 0), 25850000);
  assert.match(html, /<h1>Rp25\.850\.000<\/h1>/);
  assert.doesNotMatch(html, /Gaji karyawan|Sewa tempat|Listrik, air, gas/);
});

// --- 3 & 4: selector
test("selector: referensi stabil selama sumber sama, berubah saat data berubah", () => {
  const store = createDataStore();
  const before = store.getSnapshot();
  const menus = selectActiveMenus(before);
  const ingredients = selectActiveIngredients(before);
  assert.equal(selectActiveMenus(before), menus);
  assert.equal(selectActiveIngredients(before), ingredients);

  store.removeMenu(menus[0].id);
  store.removeIngredient(ingredients[0].id);
  const after = store.getSnapshot();
  assert.notEqual(selectActiveMenus(after), menus);
  assert.equal(selectActiveMenus(after).length, menus.length - 1);
  assert.equal(selectActiveIngredients(after).length, ingredients.length - 1);
});

// --- 5 & 6: urutan transaksi terbaru
const row = (name, date) => Object.assign([name, "", 0, "", "", date]);

test("terbaru menurut tanggal; tanggal sama memakai urutan daftar", () => {
  const list = [row("lama", "2026-10-01T09:00"), row("A", "2026-12-26T10:00"), row("B", "2026-12-26T10:00")];
  assert.deepEqual(latestFirst(list).map((x) => [x.t[0], x.i]), [["A", 1], ["B", 2], ["lama", 0]]);
  assert.deepEqual(latestFirst(list), latestFirst(list));
});

test("Dashboard: transaksi bertanggal lama tidak naik meski baru dibuat atau diedit", () => {
  const app = loadPrototype();
  const { value } = app.dataStore.addTransaction(income(1000, { date: "2026-10-10T10:00", description: "Catatan Oktober" }));
  app.dataStore.updateTransaction(value.id, { description: "Catatan Oktober diubah" });
  app.run("hydrate();tab='Transaksi'");
  assert.doesNotMatch(app.run("work()"), /Catatan Oktober/);
});

test("Dashboard: tombol pada daftar terbaru menunjuk transaksi yang benar", () => {
  const app = loadPrototype();
  app.dataStore.addTransaction(income(1000, { date: "2026-10-10T10:00" })); // menggeser indeks
  app.run("hydrate();tab='Transaksi'");
  const first = Number(app.run("work()").match(/detail\((\d+)\)/)[1]);
  assert.equal(app.run(`tx[${first}].id`), "trx-seed-001");
});

// --- 7 & 8: kategori
test("kategori harus sesuai jenis transaksi", () => {
  assert.equal(isValidCategory("income", "Penjualan"), true);
  assert.equal(isValidCategory("income", "Bahan baku"), false);
  assert.equal(isValidCategory("expense", "Penjualan"), false);
  assert.equal(isValidCategory("expense", "Lainnya"), true);
  const store = createDataStore();
  const count = store.getSnapshot().transactions.length;
  for (const category of CATEGORIES.expense.filter((c) => c !== "Lainnya")) {
    assert.equal(store.addTransaction(income(1, { category })).code, "invalid", `pemasukan ${category}`);
  }
  assert.equal(store.addTransaction(expense(1, { category: "Penjualan" })).code, "invalid");
  assert.equal(store.getSnapshot().transactions.length, count);
  assert.ok(createSeed().transactions.every((t) => isValidCategory(t.type, t.category)));
});

test("data lama yang tidak cocok tetap terbaca; perubahan kategori harus valid", () => {
  const doc = createSeed();
  doc.transactions[0].category = "Bahan baku"; // pemasukan lama dengan kategori pengeluaran
  const store = createDataStore({ storage: createMemoryStorage({ "aifc:db": JSON.stringify(doc) }) });
  assert.equal(store.getSnapshot().status.persistent, true);
  assert.ok(store.updateTransaction("trx-seed-001", { note: "boleh" }).ok);
  assert.equal(store.updateTransaction("trx-seed-001", { category: "Sewa tempat" }).code, "invalid");
  assert.ok(store.updateTransaction("trx-seed-001", { category: "Penjualan" }).ok);
});

test("form menolak pasangan jenis dan kategori yang salah", () => {
  const app = loadPrototype();
  const form = { t: "Pemasukan", n: "5000", d: "2026-12-26T10:00", k: "Bahan baku", m: "Tunai", s: "salah", c: "" };
  app.run(`globalThis.FormData=function(){return ${JSON.stringify(Object.entries(form))}};f.onsubmit({preventDefault(){}})`);
  assert.match(app.run("err.textContent"), /Kategori tidak sesuai/);
  assert.equal(app.run("tx.length"), 171);
});

// --- 9, 10, 11: jawaban kondisi keuangan. Laba estimasi demo Desember = Rp12.850.000.
const answers = (change) => {
  const app = loadPrototype();
  if (change) assert.ok(app.dataStore.addTransaction(change).ok);
  app.run("hydrate()");
  return {
    overview: app.run("answer(QL[0])"),
    decline: app.run("answer(QL[1])").t,
    quick: app.run("QA['Berapa laba bulan ini?']"),
  };
};
const positive = /lebih tinggi|masih untung|tidak menurun|laba bersih/i;

test("rugi: semua jawaban menyatakan kerugian, tanpa nada positif", () => {
  const { overview, decline, quick } = answers(expense(90000000));
  for (const text of [overview.t, decline, quick]) {
    assert.match(text, /kerugian Rp77\.150\.000/);
    assert.doesNotMatch(text, positive);
  }
  assert.ok(overview.sum.some(([label, value]) => label === "Rugi (estimasi)" && value.startsWith("−Rp77.150.000")));
});

test("untung: menyatakan untung, teks data demo tidak berubah", () => {
  const { overview, quick } = answers();
  assert.match(overview.t, /laba bulan ini lebih tinggi/);
  assert.equal(quick, "Laba bersih 1–26 Desember Rp12.850.000, naik 8% dari Rp11.900.000 pada 1–26 November.");
  assert.doesNotMatch(overview.t + quick, /rugi/i);
});

test("untung tetapi lebih rendah dari bulan lalu: tidak diklaim lebih tinggi", () => {
  const { overview, quick } = answers(expense(5000000));
  assert.match(overview.t, /masih untung Rp7\.850\.000.*lebih rendah/);
  assert.match(quick, /turun/);
});

test("nol: tidak menyatakan untung atau rugi", () => {
  const { overview, decline, quick } = answers(expense(12850000));
  for (const text of [overview.t, decline, quick]) {
    assert.match(text, /impas/);
    assert.doesNotMatch(text, /untung|rugi/i);
  }
});
