import { createRepository } from "./createRepository.js";
import { validateTransaction } from "../validation.js";

export const createTransactionRepository = (db) =>
  createRepository(db, {
    collection: "transactions",
    prefix: "trx",
    prepend: true,
    validate: validateTransaction,
    defaults: () => ({ method: "Tunai", source: "Manual", note: "", items: [] }),
    // Menu terhapus hanya boleh tetap ada pada item lama, tidak untuk item baru.
    check: (t, doc, previous) => {
      const old = new Set((previous?.items ?? []).map((i) => i.menuId));
      const usable = (id) => doc.menus.some((m) => m.id === id && (!m.deleted || old.has(id)));
      return (t.items ?? []).every((i) => usable(i.menuId)) ? [] : ["Menu pada item tidak ditemukan."];
    },
  });
