import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../src/api/client.js";
import {
  buildIngredientPayload,
  buildMenuPayload,
  buildReplaceRecipePayload,
  compatibleUnitsFor,
  createMasterDataApi,
} from "../src/api/masterDataApi.js";
import { createLedgerApi } from "../src/api/ledgerApi.js";

test("masterDataApi sends decimal strings and validates atomic recipe payloads", async () => {
  const calls = [];
  const client = createApiClient({
    baseUrl: "http://localhost:8080",
    getToken: async () => "jwt-token",
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const api = createMasterDataApi(client);

  await api.createIngredient({
    code: " AYM-01 ",
    name: " Ayam Fillet ",
    base_unit: "kilogram",
    pack_qty: "5.000",
    pack_price: "210000.00",
    supplier_name: "Supplier Jaya",
    supplier_wa: "6281200000001",
  });
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url, "http://localhost:8080/api/ingredients");
  assert.equal(calls[0].body.pack_qty, "5.000");
  assert.equal(calls[0].body.pack_price, "210000.00");
  assert.equal(typeof calls[0].body.pack_price, "string");
  assert.equal(calls[0].body.avg_unit_cost, undefined);

  await api.createMenu({
    name: "Ayam Geprek",
    price_offline: "25000.00",
    price_online: "32000.00",
    online_commission_pct: "20",
    target_margin_pct: "50",
  });
  assert.equal(calls[1].url, "http://localhost:8080/api/menus");
  assert.equal(calls[1].body.price_offline, "25000.00");
  assert.equal(calls[1].body.online_commission_pct, "20");

  await api.replaceRecipe("menu-123", [
    { ingredient_id: "ing-1", qty_required: "250", recipe_unit: "gram" },
    { ingredient_id: "ing-2", qty_required: "0.150", recipe_unit: "kilogram" },
  ]);
  assert.equal(calls[2].method, "PUT");
  assert.equal(calls[2].url, "http://localhost:8080/api/menus/menu-123/recipes");
  assert.deepEqual(calls[2].body, {
    ingredients: [
      { ingredient_id: "ing-1", qty_required: "250", recipe_unit: "gram" },
      { ingredient_id: "ing-2", qty_required: "0.150", recipe_unit: "kilogram" },
    ],
  });

  await api.deleteIngredient("ing-1");
  assert.equal(calls[3].method, "DELETE");
  assert.equal(calls[3].url, "http://localhost:8080/api/ingredients/ing-1");

  assert.throws(() =>
    buildReplaceRecipePayload([
      { ingredient_id: "ing-1", qty_required: "1", recipe_unit: "gram" },
      { ingredient_id: "ing-1", qty_required: "2", recipe_unit: "gram" },
    ])
  );
  assert.throws(() =>
    buildReplaceRecipePayload([{ ingredient_id: "ing-1", qty_required: "0", recipe_unit: "gram" }])
  );
  assert.throws(() =>
    buildReplaceRecipePayload([{ ingredient_id: "ing-1", qty_required: "1", recipe_unit: "sdm" }])
  );
  assert.throws(() => buildIngredientPayload({ name: "X", base_unit: "kg", pack_qty: "abc", pack_price: "1000" }));
  assert.throws(() => buildMenuPayload({ name: "Y", price_offline: "bad", price_online: "1000" }));

  assert.deepEqual(compatibleUnitsFor("kilogram"), ["gram", "kilogram"]);
  assert.deepEqual(compatibleUnitsFor("ml"), ["ml", "liter"]);
  assert.deepEqual(compatibleUnitsFor("pcs"), ["pcs"]);
});

test("ledgerApi passes from/to/category/limit query params cleanly", async () => {
  const urls = [];
  const client = createApiClient({
    baseUrl: "http://localhost:8080",
    getToken: async () => "jwt-token",
    fetchImpl: async (url) => {
      urls.push(url);
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const api = createLedgerApi(client);
  await api.getDashboardSummary();
  await api.getPnlReport({ from: "2027-01-01", to: "2027-01-31" });
  await api.listLedger({ from: "2027-01-01", to: "2027-01-31", category: "Bahan baku", limit: 50 });

  assert.equal(urls[0], "http://localhost:8080/api/dashboard/summary");
  assert.equal(urls[1], "http://localhost:8080/api/reports/pnl?from=2027-01-01&to=2027-01-31");
  assert.equal(
    urls[2],
    "http://localhost:8080/api/ledger?from=2027-01-01&to=2027-01-31&category=Bahan+baku&limit=50"
  );
  assert.throws(() => api.getPnlReport({ from: "2027-01-01" }));
});
