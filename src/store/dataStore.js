// Penghubung repository dengan aplikasi. UI hanya memakai store ini, bukan repository.
import { createDatabase } from "../data/database.js";
import { createSeed } from "../data/seed/initialData.js";
import { createStorageAdapter, createMemoryStorage } from "../data/storage/localStorageAdapter.js";
import { DataError } from "../data/storage/errors.js";
import { KEYS } from "../data/storage/storageKeys.js";
import { migrateLegacyChats } from "../data/migrations/index.js";
import { createTransactionRepository } from "../data/repositories/transactionRepository.js";
import { createMenuRepository } from "../data/repositories/menuRepository.js";
import { createIngredientRepository } from "../data/repositories/ingredientRepository.js";
import { createBusinessRepository } from "../data/repositories/businessRepository.js";

export function createDataStore({ storage = createMemoryStorage(), seed = createSeed, canWrite = () => true } = {}) {
  const adapter = createStorageAdapter(storage);
  const db = createDatabase({ adapter, seed });
  const repositories = {
    transactions: createTransactionRepository(db),
    menus: createMenuRepository(db),
    ingredients: createIngredientRepository(db),
    business: createBusinessRepository(db),
  };
  const listeners = new Set();
  let snapshot = null;
  let writeFailure = null; // penulisan terakhir gagal (penuh atau tidak bisa diakses)

  const build = () => {
    const doc = db.read();
    return {
      transactions: doc.transactions,
      menus: doc.menus, // termasuk yang dihapus; saring lewat selectors
      ingredients: doc.ingredients,
      business: doc.business,
      status: db.getStatus().persistent && writeFailure ? writeFailure : db.getStatus(),
    };
  };
  const getSnapshot = () => (snapshot ??= build());

  /** external = perubahan yang bukan berasal dari aksi UI ini (tab lain, reset). */
  const refresh = (external = false) => {
    snapshot = null;
    listeners.forEach((listener) => listener({ external }));
  };

  const action = (run) => {
    if (!canWrite())
      return { ok: false, code: "not_writer", error: "Aplikasi sedang aktif di tab lain. Klik halaman ini, lalu coba lagi." };
    try {
      const value = run();
      writeFailure = null;
      refresh();
      return { ok: true, value };
    } catch (error) {
      if (!(error instanceof DataError)) throw error;
      if (error.code === "quota" || error.code === "unavailable") {
        writeFailure = { persistent: false, temporary: true, code: error.code, message: error.message };
        refresh();
      }
      return { ok: false, code: error.code, error: error.message };
    }
  };

  return {
    getSnapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reload: () => refresh(true),

    addTransaction: (data) => action(() => repositories.transactions.create(data)),
    updateTransaction: (id, changes, options) => action(() => repositories.transactions.update(id, changes, options)),
    removeTransaction: (id) => action(() => repositories.transactions.delete(id)),
    addMenu: (data) => action(() => repositories.menus.create(data)),
    updateMenu: (id, changes, options) => action(() => repositories.menus.update(id, changes, options)),
    removeMenu: (id) => action(() => repositories.menus.delete(id)),
    addIngredient: (data) => action(() => repositories.ingredients.create(data)),
    updateIngredient: (id, changes, options) => action(() => repositories.ingredients.update(id, changes, options)),
    removeIngredient: (id) => action(() => repositories.ingredients.delete(id)),
    updateBusiness: (changes, options) => action(() => repositories.business.update(changes, options)),

    /** null = belum ada riwayat (prototype membuat contoh). */
    loadChats() {
      try {
        migrateLegacyChats(adapter);
        return adapter.getItem(KEYS.chats);
      } catch (error) {
        if (error.code === "corrupt") adapter.backup(KEYS.chats, KEYS.chatsBackup);
        return null;
      }
    },
    saveChats(chats) {
      try {
        adapter.setItem(KEYS.chats, chats);
      } catch {
        // Riwayat chat tidak penting untuk data keuangan; abaikan bila penyimpanan gagal.
      }
    },

    /** Kembali ke data demo; data sekarang disalin ke kunci cadangan lebih dulu. */
    resetDemo() {
      const result = action(() => {
        adapter.backup(KEYS.chats, KEYS.chatsBackup);
        db.reset();
        adapter.setItem(KEYS.chats, null);
      });
      if (result.ok) refresh(true);
      return result;
    },
  };
}
