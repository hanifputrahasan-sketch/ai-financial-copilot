// Modul API Master Data: bahan baku (/api/ingredients), menu (/api/menus), dan resep (/api/menus/{id}/recipes).
// Seluruh nilai moneter dan kuantitas dikirim/diterima sebagai string desimal (tanpa float JS).
import { apiClient } from "./client.js";
import { normalizeDecimalString } from "./money.js";

export const ALLOWED_UNITS = Object.freeze(["gram", "kilogram", "ml", "liter", "pcs"]);

const UNIT_GROUPS = Object.freeze({
  gram: "mass",
  kilogram: "mass",
  ml: "volume",
  liter: "volume",
  pcs: "count",
});

/** Kembalikan daftar satuan resep yang kompatibel dengan `base_unit` bahan baku. */
export function compatibleUnitsFor(baseUnit) {
  const key = String(baseUnit || "").trim().toLowerCase();
  const group = UNIT_GROUPS[key];
  if (!group) return [];
  return ALLOWED_UNITS.filter((u) => UNIT_GROUPS[u] === group);
}

function cleanOptionalText(val) {
  if (val === undefined) return undefined;
  if (val === null) return "";
  return String(val).trim();
}

export function buildIngredientPayload(input, { isUpdate = false } = {}) {
  const payload = {};
  if (!isUpdate || input.name !== undefined) payload.name = String(input.name ?? "").trim();
  if (!isUpdate || input.base_unit !== undefined) payload.base_unit = String(input.base_unit ?? "").trim().toLowerCase();
  if (input.code !== undefined) payload.code = cleanOptionalText(input.code);
  if (input.supplier_name !== undefined) payload.supplier_name = cleanOptionalText(input.supplier_name);
  if (input.supplier_wa !== undefined) payload.supplier_wa = cleanOptionalText(input.supplier_wa);

  if (!isUpdate || input.pack_qty !== undefined) {
    const qty = normalizeDecimalString(input.pack_qty);
    if (qty === null) throw new Error("pack_qty harus berupa angka desimal string yang valid.");
    payload.pack_qty = qty;
  }
  if (!isUpdate || input.pack_price !== undefined) {
    const price = normalizeDecimalString(input.pack_price);
    if (price === null) throw new Error("pack_price harus berupa angka desimal string yang valid.");
    payload.pack_price = price;
  }
  return payload;
}

export function buildMenuPayload(input, { isUpdate = false } = {}) {
  const payload = {};
  if (!isUpdate || input.name !== undefined) payload.name = String(input.name ?? "").trim();
  if (!isUpdate || input.price_offline !== undefined) {
    const pOff = normalizeDecimalString(input.price_offline);
    if (pOff === null) throw new Error("price_offline harus berupa angka desimal string yang valid.");
    payload.price_offline = pOff;
  }
  if (!isUpdate || input.price_online !== undefined) {
    const pOn = normalizeDecimalString(input.price_online);
    if (pOn === null) throw new Error("price_online harus berupa angka desimal string yang valid.");
    payload.price_online = pOn;
  }
  if (input.online_commission_pct !== undefined && input.online_commission_pct !== "") {
    const comm = normalizeDecimalString(input.online_commission_pct);
    if (comm === null) throw new Error("online_commission_pct harus berupa angka desimal string yang valid.");
    payload.online_commission_pct = comm;
  }
  if (input.target_margin_pct !== undefined && input.target_margin_pct !== "") {
    const target = normalizeDecimalString(input.target_margin_pct);
    if (target === null) throw new Error("target_margin_pct harus berupa angka desimal string yang valid.");
    payload.target_margin_pct = target;
  }
  return payload;
}

export function buildReplaceRecipePayload(items) {
  const seen = new Set();
  const ingredients = (items || []).map((item) => {
    const ingredientId = String(item.ingredient_id || "").trim();
    if (!ingredientId) throw new Error("Setiap baris resep wajib memilih bahan baku.");
    if (seen.has(ingredientId)) {
      throw new Error("Bahan baku yang sama tidak boleh dipilih lebih dari sekali dalam satu resep.");
    }
    seen.add(ingredientId);

    const qty = normalizeDecimalString(item.qty_required);
    if (qty === null || qty.startsWith("-") || /^0+(\.0+)?$/.test(qty)) {
      throw new Error("qty_required pada resep harus lebih besar dari 0.");
    }
    const unit = String(item.recipe_unit || "").trim().toLowerCase();
    if (!ALLOWED_UNITS.includes(unit)) {
      throw new Error(`Satuan resep '${unit}' tidak didukung.`);
    }
    return { ingredient_id: ingredientId, qty_required: qty, recipe_unit: unit };
  });
  return { ingredients };
}

export function createMasterDataApi(client = apiClient) {
  return {
    listIngredients: (opts) => client.get("/api/ingredients", opts),
    getIngredient: (id, opts) => client.get(`/api/ingredients/${encodeURIComponent(id)}`, opts),
    createIngredient: (input, opts) =>
      client.post("/api/ingredients", buildIngredientPayload(input, { isUpdate: false }), opts),
    updateIngredient: (id, input, opts) =>
      client.patch(`/api/ingredients/${encodeURIComponent(id)}`, buildIngredientPayload(input, { isUpdate: true }), opts),
    deleteIngredient: (id, opts) => client.del(`/api/ingredients/${encodeURIComponent(id)}`, opts),

    listMenus: (opts) => client.get("/api/menus", opts),
    getMenu: (id, opts) => client.get(`/api/menus/${encodeURIComponent(id)}`, opts),
    createMenu: (input, opts) =>
      client.post("/api/menus", buildMenuPayload(input, { isUpdate: false }), opts),
    updateMenu: (id, input, opts) =>
      client.patch(`/api/menus/${encodeURIComponent(id)}`, buildMenuPayload(input, { isUpdate: true }), opts),
    deleteMenu: (id, opts) => client.del(`/api/menus/${encodeURIComponent(id)}`, opts),

    replaceRecipe: (menuId, items, opts) =>
      client.put(
        `/api/menus/${encodeURIComponent(menuId)}/recipes`,
        buildReplaceRecipePayload(items),
        opts
      ),
  };
}

export const masterDataApi = createMasterDataApi();
