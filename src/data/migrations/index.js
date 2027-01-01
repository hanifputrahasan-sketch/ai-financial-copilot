import { DataError } from "../storage/errors.js";
import { KEYS, LEGACY_CHATS_KEY } from "../storage/storageKeys.js";

export const SCHEMA_VERSION = 1;

/**
 * MIGRATIONS[n] mengubah dokumen versi n menjadi versi n+1 (fungsi murni).
 * Belum ada isinya: versi 1 adalah skema pertama yang disimpan.
 */
export const MIGRATIONS = Object.freeze({});

export function migrate(document, { target = SCHEMA_VERSION, migrations = MIGRATIONS } = {}) {
  if (document.schemaVersion > target)
    throw new DataError("unsupported_version", "Data dibuat oleh versi aplikasi yang lebih baru.");
  let current = structuredClone(document);
  for (let version = current.schemaVersion; version < target; version++) {
    const step = migrations[version];
    if (!step) throw new DataError("migration", `Tidak ada migrasi dari versi data ${version}.`);
    try {
      current = { ...step(current), schemaVersion: version + 1 };
    } catch (error) {
      throw new DataError("migration", `Migrasi data dari versi ${version} gagal.`, error);
    }
  }
  return current;
}

/** Menyalin riwayat chat dari kunci lama ke kunci ber-namespace. Kunci lama dibiarkan. */
export function migrateLegacyChats(adapter) {
  if (adapter.has(KEYS.chats)) return;
  try {
    const old = JSON.parse(adapter.readRaw(LEGACY_CHATS_KEY));
    if (Array.isArray(old)) adapter.setItem(KEYS.chats, old);
  } catch {
    // Riwayat lama rusak: biarkan di tempatnya.
  }
}
