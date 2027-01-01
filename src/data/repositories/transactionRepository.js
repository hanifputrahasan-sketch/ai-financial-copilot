import { createRepository } from "./createRepository.js";
import { validateTransaction } from "../validation.js";
import { isValidCategory } from "../../domain/transaction.js";

export const createTransactionRepository = (db) =>
  createRepository(db, {
    collection: "transactions",
    prefix: "trx",
    prepend: true,
    validate: validateTransaction,
    defaults: () => ({ method: "Tunai", source: "Manual", note: "", items: [] }),
    // Menu terhapus hanya boleh tetap ada pada item lama, tidak untuk item baru.
    check: (t, doc, previous) => {
      // Rekaman lama dengan pasangan yang tidak cocok tetap bisa dibaca dan diubah kolom lainnya.
      const touched = !previous || previous.type !== t.type || previous.category !== t.category;
      const problems = touched && !isValidCategory(t.type, t.category) ? ["Kategori tidak sesuai dengan jenis transaksi."] : [];
      const old = new Set((previous?.items ?? []).map((i) => i.menuId));
      const usable = (id) => doc.menus.some((m) => m.id === id && (!m.deleted || old.has(id)));
      if (!(t.items ?? []).every((i) => usable(i.menuId))) problems.push("Menu pada item tidak ditemukan.");
      return problems;
    },
  });
