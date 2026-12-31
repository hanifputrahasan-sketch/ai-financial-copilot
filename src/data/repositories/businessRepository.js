// Profil bisnis adalah satu rekaman, bukan koleksi.
import { DataError } from "../storage/errors.js";
import { validateBusiness } from "../validation.js";
import { assertUnchanged } from "./createRepository.js";

export const createBusinessRepository = (db) => ({
  get: () => db.read().business,
  update(changes, { expected } = {}) {
    return db.transaction((doc) => {
      assertUnchanged(doc.business, expected);
      const record = { ...doc.business, ...changes, id: doc.business.id };
      const problems = validateBusiness(record);
      if (problems.length) throw new DataError("invalid", problems.join(" "));
      doc.business = record;
      return record;
    });
  },
});
