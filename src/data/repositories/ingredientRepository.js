import { createRepository } from "./createRepository.js";
import { validateIngredient } from "../validation.js";

export const createIngredientRepository = (db) =>
  createRepository(db, {
    collection: "ingredients",
    prefix: "ing",
    softDelete: true, // resep yang memakainya tetap bisa menampilkan nama bahan
    validate: validateIngredient,
    defaults: () => ({ category: "Bahan pokok", lastPurchase: { price: null, qty: null, date: "" } }),
  });
