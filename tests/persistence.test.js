import { test } from "node:test";
import assert from "node:assert/strict";
import { createDataStore } from "../src/store/dataStore.js";
import { createDatabase } from "../src/data/database.js";
import { createMemoryStorage, createStorageAdapter } from "../src/data/storage/localStorageAdapter.js";
import { createSeed } from "../src/data/seed/initialData.js";
import { migrate } from "../src/data/migrations/index.js";

const sale = { date: "2026-12-26T10:00", type: "income", category: "Penjualan", amount: 150000, description: "Tersimpan" };

test("data bertahan setelah inisialisasi ulang; seed hanya saat kosong", () => {
  const storage = createMemoryStorage();
  let seeded = 0;
  const seed = () => (seeded++, createSeed());

  const first = createDataStore({ storage, seed });
  const { value } = first.addTransaction(sale);
  first.removeTransaction("trx-seed-001");

  const second = createDataStore({ storage, seed });
  const transactions = second.getSnapshot().transactions;
  assert.equal(transactions[0].id, value.id);
  assert.ok(!transactions.some((t) => t.id === "trx-seed-001"));
  assert.equal(seeded, 1);
});

test("koleksi yang dikosongkan tidak diisi ulang", () => {
  const storage = createMemoryStorage();
  const doc = { ...createSeed(), transactions: [] };
  storage.setItem("aifc:db", JSON.stringify(doc));
  assert.deepEqual(createDataStore({ storage }).getSnapshot().transactions, []);
});

test("dua instance (tab) tidak saling menimpa", () => {
  const storage = createMemoryStorage();
  const a = createDataStore({ storage });
  const b = createDataStore({ storage });
  a.getSnapshot();
  b.getSnapshot();
  a.addTransaction({ ...sale, description: "dari A" });
  b.addTransaction({ ...sale, description: "dari B" });
  b.reload();
  assert.deepEqual(b.getSnapshot().transactions.slice(0, 2).map((t) => t.description), ["dari B", "dari A"]);
});

for (const [name, raw] of [
  ["JSON rusak", "{rusak"],
  ["bentuk salah", '{"schemaVersion":1,"transactions":"x"}'],
  ["versi lebih baru", JSON.stringify({ ...createSeed(), schemaVersion: 99 })],
]) {
  test(`${name}: mode memori, data lama tidak ditimpa`, () => {
    const storage = createMemoryStorage({ "aifc:db": raw });
    const store = createDataStore({ storage });
    assert.equal(store.getSnapshot().status.persistent, false);
    assert.ok(store.getSnapshot().status.message);
    assert.ok(store.addTransaction(sale).ok, "aplikasi tetap bisa dipakai");
    assert.equal(store.getSnapshot().transactions[0].description, "Tersimpan");
    assert.equal(storage.getItem("aifc:db"), raw);
  });
}

test("penyimpanan penuh: aksi gagal dan data tidak berubah", () => {
  const storage = createMemoryStorage();
  const store = createDataStore({ storage });
  const count = store.getSnapshot().transactions.length;
  storage.setItem = () => {
    throw Object.assign(new Error("penuh"), { name: "QuotaExceededError" });
  };
  const result = store.addTransaction(sale);
  assert.equal(result.ok, false);
  assert.equal(result.code, "quota");
  assert.equal(store.getSnapshot().transactions.length, count);
});

test("migrasi berurutan, membuat cadangan, dan mempertahankan data", () => {
  const old = createSeed();
  const storage = createMemoryStorage({ "aifc:db": JSON.stringify(old) });
  const migrations = { 1: (doc) => ({ ...doc, business: { ...doc.business, name: doc.business.name + " v2" } }) };
  const db = createDatabase({ adapter: createStorageAdapter(storage), seed: createSeed, version: 2, migrations });
  const doc = db.read();
  assert.equal(doc.schemaVersion, 2);
  assert.equal(doc.business.name, "Kedai Rasa Nusantara v2");
  assert.equal(doc.transactions.length, old.transactions.length);
  assert.equal(storage.getItem("aifc:db:backup-migration"), JSON.stringify(old));
});

test("migrasi gagal: data lama utuh dan status menjelaskan", () => {
  const raw = JSON.stringify(createSeed());
  const storage = createMemoryStorage({ "aifc:db": raw });
  const migrations = { 1: () => { throw new Error("boom"); } };
  const db = createDatabase({ adapter: createStorageAdapter(storage), seed: createSeed, version: 2, migrations });
  db.read();
  assert.equal(db.getStatus().code, "migration");
  assert.equal(storage.getItem("aifc:db"), raw);
  assert.throws(() => migrate({ schemaVersion: 1 }, { target: 2, migrations: {} }), { code: "migration" });
});

test("riwayat chat lama disalin ke kunci baru tanpa dihapus", () => {
  const old = JSON.stringify([{ id: 1, title: "lama", d: "2026-12-26", m: [] }]);
  const storage = createMemoryStorage({ "copilot-chats": old });
  assert.equal(createDataStore({ storage }).loadChats()[0].title, "lama");
  assert.equal(storage.getItem("aifc:chats"), old);
  assert.equal(storage.getItem("copilot-chats"), old);
});

test("reset demo membuat cadangan dan tidak mengimpor ulang chat lama", () => {
  const storage = createMemoryStorage({ "copilot-chats": "[]" });
  const store = createDataStore({ storage });
  store.addTransaction(sale);
  const before = storage.getItem("aifc:db");
  assert.ok(store.resetDemo().ok);
  assert.equal(storage.getItem("aifc:db:backup-reset"), before);
  assert.equal(store.getSnapshot().transactions.length, createSeed().transactions.length);
  assert.equal(store.loadChats(), null);
});
