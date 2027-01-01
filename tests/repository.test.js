import { test } from "node:test";
import assert from "node:assert/strict";
import { createDataStore } from "../src/store/dataStore.js";
import { createDatabase } from "../src/data/database.js";
import { createTransactionRepository } from "../src/data/repositories/transactionRepository.js";
import { createMemoryStorage, createStorageAdapter } from "../src/data/storage/localStorageAdapter.js";
import { createSeed } from "../src/data/seed/initialData.js";
import { selectActiveIngredients, selectActiveMenus } from "../src/store/selectors.js";

const sale = { date: "2026-12-26T10:00", type: "income", category: "Penjualan", amount: 150000, description: "Uji" };
const repo = () =>
  createTransactionRepository(createDatabase({ adapter: createStorageAdapter(createMemoryStorage()), seed: createSeed }));

test("CRUD transaksi berdasarkan ID; ID tetap setelah diubah", () => {
  const transactions = repo();
  const before = transactions.getAll().length;
  const created = transactions.create(sale);
  assert.match(created.id, /^trx-/);
  assert.equal(transactions.getAll()[0].id, created.id, "transaksi baru di depan");
  assert.equal(created.method, "Tunai");

  const updated = transactions.update(created.id, { amount: 200000, id: "diganti" });
  assert.equal(updated.id, created.id);
  assert.equal(transactions.getById(created.id).amount, 200000);

  transactions.delete(created.id);
  assert.equal(transactions.getById(created.id), null);
  assert.equal(transactions.getAll().length, before);
  assert.throws(() => transactions.update(created.id, {}), { code: "not_found" });
  assert.throws(() => transactions.delete(created.id), { code: "not_found" });

  transactions.clear();
  assert.deepEqual(transactions.getAll(), []);
});

test("data tidak valid ditolak dan tidak tersimpan", () => {
  const transactions = repo();
  const before = transactions.getAll().length;
  for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: "10" }, { date: "kemarin" }, { type: "x" }, { category: " " }]) {
    assert.throws(() => transactions.create({ ...sale, ...bad }), { code: "invalid" }, JSON.stringify(bad));
  }
  assert.throws(() => transactions.create({ ...sale, items: [{ menuId: "tidak-ada", qty: 1 }] }), { code: "invalid" });
  assert.equal(transactions.getAll().length, before);
});

test("ganti nama menu dan bahan tidak memutus relasi menuId dan ingredientId", () => {
  const store = createDataStore();
  const [menu] = store.getSnapshot().menus;
  const { ingredientId } = menu.recipe[0];
  const sold = store.addTransaction({ ...sale, items: [{ menuId: menu.id, qty: 2, price: menu.price }] }).value;

  assert.ok(store.updateMenu(menu.id, { name: "Nama Baru" }).ok);
  assert.ok(store.updateIngredient(ingredientId, { name: "Beras Premium" }).ok);

  const state = store.getSnapshot();
  const renamed = state.menus.find((m) => m.id === sold.items[0].menuId);
  assert.equal(renamed.name, "Nama Baru");
  assert.deepEqual(renamed.demoSold, menu.demoSold);
  assert.equal(state.ingredients.find((g) => g.id === renamed.recipe[0].ingredientId).name, "Beras Premium");
});

test("hapus bahan dan menu: disembunyikan, relasi lama tetap terbaca", () => {
  const store = createDataStore();
  const [menu] = store.getSnapshot().menus;
  const { ingredientId } = menu.recipe[0];

  assert.ok(store.removeIngredient(ingredientId).ok);
  assert.ok(store.removeMenu(menu.id).ok);

  const state = store.getSnapshot();
  assert.ok(!selectActiveIngredients(state).some((g) => g.id === ingredientId));
  assert.ok(!selectActiveMenus(state).some((m) => m.id === menu.id));
  assert.equal(state.ingredients.find((g) => g.id === ingredientId).deleted, true);
  assert.equal(state.menus.find((m) => m.id === menu.id).recipe[0].ingredientId, ingredientId);
});

test("resep tidak boleh merujuk bahan yang tidak ada", () => {
  const store = createDataStore();
  const result = store.updateMenu(store.getSnapshot().menus[0].id, { recipe: [{ ingredientId: "x", qty: 1, unit: "gram" }] });
  assert.equal(result.ok, false);
  assert.equal(result.code, "invalid");
});

test("riwayat harga dicatat hanya bila harga berubah", () => {
  const store = createDataStore();
  const [menu] = store.getSnapshot().menus;
  store.updateMenu(menu.id, { price: menu.price }, { changedOn: "2026-12-26" });
  store.updateMenu(menu.id, { price: 25000 }, { changedOn: "2026-12-26" });
  assert.deepEqual(store.getSnapshot().menus[0].priceHistory, [{ date: "2026-12-26", from: 22000, to: 25000 }]);
});
