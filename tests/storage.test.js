import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryStorage, createStorageAdapter } from "../src/data/storage/localStorageAdapter.js";

const code = (expected) => (error) => error.code === expected;

test("menyimpan, membaca, dan menghapus dengan namespace", () => {
  const storage = createMemoryStorage();
  const adapter = createStorageAdapter(storage);
  assert.equal(adapter.getItem("x"), null);
  adapter.setItem("x", { a: 1 });
  assert.equal(storage.getItem("aifc:x"), '{"a":1}');
  assert.deepEqual(adapter.getItem("x"), { a: 1 });
  adapter.removeItem("x");
  assert.equal(adapter.getItem("x"), null);
});

test("JSON rusak dilaporkan sebagai corrupt, isinya tidak diubah", () => {
  const storage = createMemoryStorage({ "aifc:x": "{bukan json" });
  assert.throws(() => createStorageAdapter(storage).getItem("x"), code("corrupt"));
  assert.equal(storage.getItem("aifc:x"), "{bukan json");
});

test("storage tidak ada, diblokir, atau penuh", () => {
  assert.throws(() => createStorageAdapter(null).getItem("x"), code("unavailable"));
  const blocked = { getItem() { throw new Error("SecurityError"); } };
  assert.throws(() => createStorageAdapter(blocked).getItem("x"), code("unavailable"));
  const full = createMemoryStorage();
  full.setItem = () => {
    throw Object.assign(new Error("penuh"), { name: "QuotaExceededError" });
  };
  assert.throws(() => createStorageAdapter(full).setItem("x", 1), code("quota"));
});

test("clear hanya menghapus kunci aplikasi", () => {
  const storage = createMemoryStorage({ "aifc:a": "1", "aifc:b": "2", lain: "3" });
  createStorageAdapter(storage).clear();
  assert.equal(storage.length, 1);
  assert.equal(storage.getItem("lain"), "3");
});
