import { createRepository } from "./createRepository.js";
import { validateMenu } from "../validation.js";

export function createMenuRepository(db) {
  const repository = createRepository(db, {
    collection: "menus",
    prefix: "mnu",
    softDelete: true, // item penjualan lama tetap bisa merujuk menu ini
    validate: validateMenu,
    defaults: () => ({ description: "", active: true, image: "", recipe: [], priceHistory: [], demoSold: null }),
    check: (m, doc) =>
      (m.recipe ?? []).every((l) => doc.ingredients.some((g) => g.id === l.ingredientId))
        ? []
        : ["Bahan pada resep tidak ditemukan."],
  });

  return {
    ...repository,
    /** Perubahan harga jual dicatat di priceHistory dengan tanggal `changedOn`. */
    update(id, changes, { changedOn, expected } = {}) {
      const current = repository.getById(id);
      if (current && changedOn && changes.price !== undefined && changes.price !== current.price) {
        const entry = { date: changedOn, from: current.price, to: changes.price };
        return repository.update(id, { ...changes, priceHistory: [...current.priceHistory, entry] }, { expected });
      }
      return repository.update(id, changes, { expected });
    },
  };
}
