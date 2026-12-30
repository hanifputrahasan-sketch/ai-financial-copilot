// Satu-satunya modul yang menyentuh Web Storage.
import { DataError } from "./errors.js";
import { NAMESPACE } from "./storageKeys.js";

/** Pengganti di memori: untuk pengujian dan saat localStorage tidak tersedia. */
export function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

export function createStorageAdapter(storage) {
  const access = (fn) => {
    if (!storage) throw new DataError("unavailable", "Penyimpanan browser tidak tersedia.");
    try {
      return fn(storage);
    } catch (error) {
      if (error?.name === "QuotaExceededError" || error?.code === 22)
        throw new DataError("quota", "Penyimpanan browser penuh. Gunakan gambar yang lebih kecil.", error);
      throw new DataError("unavailable", "Penyimpanan browser tidak bisa diakses.", error);
    }
  };

  const readRaw = (key) => access((s) => s.getItem(key));

  return {
    readRaw,
    /** null bila belum ada; DataError "corrupt" bila bukan JSON. */
    getItem(key) {
      const raw = readRaw(NAMESPACE + key);
      if (raw === null) return null;
      try {
        return JSON.parse(raw);
      } catch (error) {
        throw new DataError("corrupt", "Data tersimpan rusak dan tidak bisa dibaca.", error);
      }
    },
    has: (key) => readRaw(NAMESPACE + key) !== null,
    setItem(key, value) {
      access((s) => s.setItem(NAMESPACE + key, JSON.stringify(value)));
    },
    /** Menyalin isi mentah apa adanya, termasuk bila rusak. */
    backup(key, backupKey) {
      const raw = readRaw(NAMESPACE + key);
      if (raw !== null) access((s) => s.setItem(NAMESPACE + backupKey, raw));
    },
    removeItem(key) {
      access((s) => s.removeItem(NAMESPACE + key));
    },
    /** Hanya menghapus kunci milik aplikasi ini. */
    clear() {
      access((s) => {
        const own = Array.from({ length: s.length }, (_, i) => s.key(i)).filter((k) => k.startsWith(NAMESPACE));
        own.forEach((k) => s.removeItem(k));
      });
    },
  };
}
