// Masalah yang ditemukan saat verifikasi Fase 1.2.3.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDataStore } from "../src/store/dataStore.js";
import { createWriterLock } from "../src/store/writerLock.js";
import { createDatabase } from "../src/data/database.js";
import { createMemoryStorage, createStorageAdapter } from "../src/data/storage/localStorageAdapter.js";
import { createSeed } from "../src/data/seed/initialData.js";
import { loadPrototype } from "./helpers/loadPrototype.js";

const sale = { date: "2026-12-26T10:00", type: "income", category: "Penjualan", amount: 5000, description: "Uji" };
const quota = () => {
  throw Object.assign(new Error("penuh"), { name: "QuotaExceededError" });
};

for (const [name, damage] of [
  ["ID ganda", (d) => (d.transactions[1].id = d.transactions[0].id)],
  ["item merujuk menu yang tidak ada", (d) => (d.transactions[0].items = [{ menuId: "x", qty: 1, price: 1 }])],
  ["deskripsi menu bukan teks", (d) => (d.menus[0].description = 5)],
  ["riwayat harga rusak", (d) => (d.menus[0].priceHistory = [{}])],
  ["gambar bukan data URL", (d) => (d.menus[0].image = 'x" onerror="alert(1)')],
]) {
  test(`data tersimpan ditolak: ${name}`, () => {
    const doc = createSeed();
    damage(doc);
    const raw = JSON.stringify(doc);
    const storage = createMemoryStorage({ "aifc:db": raw });
    assert.equal(createDataStore({ storage }).getSnapshot().status.code, "corrupt");
    assert.equal(storage.getItem("aifc:db"), raw);
  });
}

test("menu terhapus: tidak bisa dipakai item baru, item lama tetap bisa disimpan", () => {
  const store = createDataStore();
  const [menu] = store.getSnapshot().menus;
  const items = [{ menuId: menu.id, qty: 1, price: menu.price }];
  const { value } = store.addTransaction({ ...sale, items });
  store.removeMenu(menu.id);
  assert.equal(store.addTransaction({ ...sale, items }).code, "invalid");
  assert.ok(store.updateTransaction(value.id, { note: "masih boleh" }).ok);
});

test("migrasi yang menghilangkan rekaman dibatalkan", () => {
  const raw = JSON.stringify(createSeed());
  const storage = createMemoryStorage({ "aifc:db": raw });
  const migrations = { 1: (doc) => ({ ...doc, transactions: doc.transactions.slice(1) }) };
  const db = createDatabase({ adapter: createStorageAdapter(storage), seed: createSeed, version: 2, migrations });
  db.read();
  assert.equal(db.getStatus().code, "migration");
  assert.equal(storage.getItem("aifc:db"), raw);
});

test("data rusak di tengah sesi: data terakhir pengguna tetap dipakai", () => {
  const storage = createMemoryStorage();
  const store = createDataStore({ storage });
  store.addTransaction({ ...sale, description: "milik saya" });
  storage.setItem("aifc:db", "{rusak");
  store.addTransaction(sale);
  assert.ok(store.getSnapshot().transactions.some((t) => t.description === "milik saya"));
  assert.equal(store.getSnapshot().status.persistent, false);
});

test("gagal tulis memunculkan status, lalu hilang setelah berhasil", () => {
  const storage = createMemoryStorage();
  const store = createDataStore({ storage });
  store.getSnapshot();
  const write = storage.setItem;
  storage.setItem = quota;
  store.addTransaction(sale);
  assert.equal(store.getSnapshot().status.temporary, true);
  storage.setItem = write;
  store.addTransaction(sale);
  assert.equal(store.getSnapshot().status.persistent, true);
});

test("form yang dibuka sebelum perubahan di tab lain tidak menimpanya", () => {
  const storage = createMemoryStorage();
  const tabA = loadPrototype({}, { storage });
  const tabB = loadPrototype({}, { storage });
  tabA.run("openForm({},0)");
  tabB.dataStore.updateTransaction("trx-seed-001", { amount: 999000 });
  const form = { t: "Pemasukan", n: "620000", d: "2026-12-26T18:00", k: "Penjualan", m: "QRIS", s: "dari A", c: "" };
  tabA.run(`globalThis.FormData=function(){return ${JSON.stringify(Object.entries(form))}};f.onsubmit({preventDefault(){}})`);
  assert.equal(tabB.dataStore.getSnapshot().transactions[0].amount, 999000);
  assert.match(tabA.run("err.textContent"), /sudah diubah/);
});

test("tab yang tidak memegang hak tulis ditolak, bukan diam-diam menimpa", () => {
  let writer = false;
  const store = createDataStore({ canWrite: () => writer });
  const before = store.getSnapshot().transactions.length;
  assert.equal(store.addTransaction(sale).code, "not_writer");
  assert.equal(store.getSnapshot().transactions.length, before);
  writer = true;
  assert.ok(store.addTransaction(sale).ok);
});

// Tiruan Web Locks: satu pemegang; `steal` menolak pemegang lama.
function fakeLocks() {
  let release = null;
  return {
    request(_name, { steal, ifAvailable }, callback) {
      if (release && ifAvailable) return Promise.resolve(callback(null));
      if (release && steal) release(new Error("stolen"));
      return new Promise((resolve, reject) => {
        release = reject;
        Promise.resolve().then(() => callback({})).then(resolve, reject);
      });
    },
  };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("hak tulis berpindah ke tab yang dipakai", async () => {
  const locks = fakeLocks();
  const events = { addEventListener() {} };
  const a = createWriterLock(locks);
  const b = createWriterLock(locks);
  a.start(events, true);
  await tick();
  b.start(events, false); // dibuka di latar belakang
  await tick();
  assert.deepEqual([a.isWriter(), b.isWriter()], [true, false]);
  b.claim();
  await tick();
  assert.deepEqual([a.isWriter(), b.isWriter()], [false, true]);
  a.claim();
  await tick();
  assert.deepEqual([a.isWriter(), b.isWriter()], [true, false]);
});

test("tanpa Web Locks tulisan tetap diizinkan", () => {
  assert.equal(createWriterLock(undefined).isWriter(), true);
});
