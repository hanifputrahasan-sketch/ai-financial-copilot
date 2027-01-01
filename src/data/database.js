// Seluruh data bisnis disimpan sebagai SATU dokumen berversi, sehingga tiap penulisan atomik
// dan relasi antar-koleksi tidak pernah tersimpan setengah.
import { DataError } from "./storage/errors.js";
import { KEYS } from "./storage/storageKeys.js";
import { migrate, MIGRATIONS, SCHEMA_VERSION } from "./migrations/index.js";
import { validateBusiness, validateIngredient, validateMenu, validateTransaction } from "./validation.js";

function assertDocument(doc) {
  const fail = () => {
    throw new DataError("corrupt", "Data tersimpan tidak sesuai format aplikasi.");
  };
  if (!doc || typeof doc !== "object" || !Number.isInteger(doc.schemaVersion)) fail();
  return doc;
}

function assertContents(doc) {
  const rules = { transactions: validateTransaction, ingredients: validateIngredient, menus: validateMenu };
  for (const [name, validate] of Object.entries(rules)) {
    if (!Array.isArray(doc[name]) || doc[name].some((r) => !r?.id || validate(r).length))
      throw new DataError("corrupt", `Data tersimpan (${name}) tidak valid.`);
    if (new Set(doc[name].map((r) => r.id)).size !== doc[name].length)
      throw new DataError("corrupt", `Data tersimpan (${name}) memiliki ID ganda.`);
  }
  const menuIds = new Set(doc.menus.map((m) => m.id)); // termasuk yang dihapus lunak
  if (doc.transactions.some((t) => t.items.some((i) => !menuIds.has(i.menuId))))
    throw new DataError("corrupt", "Item transaksi merujuk menu yang tidak ada.");
  const ingredientIds = new Set(doc.ingredients.map((g) => g.id));
  if (doc.menus.some((m) => m.recipe.some((l) => !ingredientIds.has(l.ingredientId))))
    throw new DataError("corrupt", "Resep merujuk bahan yang tidak ada.");
  if (!doc.business || validateBusiness(doc.business).length)
    throw new DataError("corrupt", "Data profil bisnis tidak valid.");
  return doc;
}

/** Migrasi tidak boleh menghilangkan rekaman. Bila suatu saat disengaja, aturannya harus diubah di sini. */
function assertNothingLost(before, after) {
  for (const name of ["transactions", "ingredients", "menus"]) {
    const kept = new Set(after[name].map((r) => r.id));
    if ((before[name] ?? []).some((r) => r.id && !kept.has(r.id)))
      throw new DataError("migration", `Migrasi menghilangkan data (${name}).`);
  }
}

/**
 * Bila data tersimpan tidak bisa dipakai (rusak, versi lebih baru, migrasi gagal, storage tidak ada),
 * database berjalan di memori dengan data demo dan TIDAK menimpa apa pun yang tersimpan.
 */
export function createDatabase({ adapter, seed, version = SCHEMA_VERSION, migrations = MIGRATIONS }) {
  let memory = null; // terisi = mode memori
  let lastGood = null; // dokumen terakhir yang berhasil dibaca atau ditulis
  let status = { persistent: true, code: null, message: "" };

  const degrade = (error) => {
    memory ??= lastGood ? structuredClone(lastGood) : seed();
    status = { persistent: false, code: error.code ?? "unknown", message: error.message };
  };

  const load = () => {
    let doc = adapter.getItem(KEYS.database);
    if (doc === null) {
      doc = seed();
      adapter.setItem(KEYS.database, doc);
      return doc;
    }
    assertDocument(doc);
    if (doc.schemaVersion !== version) {
      const migrated = assertContents(migrate(doc, { target: version, migrations }));
      assertNothingLost(doc, migrated);
      adapter.backup(KEYS.database, KEYS.migrationBackup);
      adapter.setItem(KEYS.database, migrated);
      return migrated;
    }
    return assertContents(doc);
  };

  /** Selalu membaca ulang penyimpanan, agar perubahan dari tab lain tidak tertimpa. */
  function read() {
    if (!memory) {
      try {
        const doc = load();
        lastGood = structuredClone(doc);
        return doc;
      } catch (error) {
        degrade(error);
      }
    }
    return structuredClone(memory);
  }

  /** Baca → ubah salinan → tulis. Bila penulisan gagal, tidak ada yang berubah. */
  function transaction(mutate) {
    const doc = read();
    const result = mutate(doc);
    if (memory) memory = doc;
    else {
      adapter.setItem(KEYS.database, doc);
      lastGood = structuredClone(doc);
    }
    return result;
  }

  /** Mengembalikan data demo setelah menyalin data sekarang ke kunci cadangan. */
  function reset() {
    adapter.backup(KEYS.database, KEYS.resetBackup);
    adapter.setItem(KEYS.database, seed());
    memory = lastGood = null;
    status = { persistent: true, code: null, message: "" };
  }

  return { read, transaction, reset, getStatus: () => status };
}
