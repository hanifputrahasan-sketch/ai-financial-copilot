// CRUD berbasis ID atas satu koleksi di database.
import { DataError } from "../storage/errors.js";

/** `expected` = cap rekaman saat form dibuka. Berbeda berarti sudah diubah di tempat lain. */
export function assertUnchanged(current, expected) {
  if (expected && JSON.stringify(current) !== expected)
    throw new DataError("conflict", "Data ini sudah diubah di tempat lain. Tutup form ini, lalu buka lagi.");
}

export function newId(prefix) {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${random}`;
}

/**
 * softDelete: rekaman diberi `deleted: true` agar relasi lama (resep, item penjualan) tetap terbaca.
 * prepend: rekaman baru ditaruh di depan.
 */
export function createRepository(db, { collection, prefix, validate, defaults, softDelete = false, prepend = false, check }) {
  const assertValid = (record, doc, previous) => {
    const problems = [...validate(record), ...(check?.(record, doc, previous) ?? [])];
    if (problems.length) throw new DataError("invalid", problems.join(" "));
  };
  const find = (doc, id) => doc[collection].findIndex((r) => r.id === id && !r.deleted);

  return {
    getAll: ({ includeDeleted = false } = {}) => db.read()[collection].filter((r) => includeDeleted || !r.deleted),
    getById: (id, { includeDeleted = false } = {}) =>
      db.read()[collection].find((r) => r.id === id && (includeDeleted || !r.deleted)) ?? null,

    create(data) {
      return db.transaction((doc) => {
        const record = { ...defaults(), ...data, id: data.id ?? newId(prefix) };
        if (doc[collection].some((r) => r.id === record.id)) throw new DataError("invalid", "ID sudah dipakai.");
        assertValid(record, doc);
        doc[collection][prepend ? "unshift" : "push"](record);
        return record;
      });
    },

    update(id, changes, { expected } = {}) {
      return db.transaction((doc) => {
        const index = find(doc, id);
        if (index < 0) throw new DataError("not_found", "Data sudah tidak ada.");
        assertUnchanged(doc[collection][index], expected);
        const record = { ...doc[collection][index], ...changes, id };
        assertValid(record, doc, doc[collection][index]);
        doc[collection][index] = record;
        return record;
      });
    },

    delete(id) {
      db.transaction((doc) => {
        const index = find(doc, id);
        if (index < 0) throw new DataError("not_found", "Data sudah tidak ada.");
        if (softDelete) doc[collection][index].deleted = true;
        else doc[collection].splice(index, 1);
      });
    },

    clear() {
      db.transaction((doc) => {
        if (softDelete) doc[collection].forEach((r) => (r.deleted = true));
        else doc[collection] = [];
      });
    },
  };
}
