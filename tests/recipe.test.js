import { test } from "node:test";
import assert from "node:assert/strict";
import {
  averageFoodCost, averageRecipeCost, foodCostPct, foodCostStatus, grossMargin, ingredientCost,
  ingredientIssue, ingredientUsageCost, recipeCost, recipeIssues, referencePrice, totalEstimatedCost, unitPrice,
} from "../src/domain/recipe.js";

const ing = (n, u, price, qty) => ({ n, u, price, qty });
const beras = ing("Beras", "kilogram", 150000, 10);
const telur = ing("Telur", "pcs", 60000, 30);
const minyak = ing("Minyak goreng", "liter", 36000, 2);
const nasiGoreng = {
  r: [
    [beras, 100, "gram"], [telur, 1, "pcs"], [minyak, 30, "ml"],
    [ing("Bawang merah", "gram", 40000, 1000), 20, "gram"], [ing("Cabai", "gram", 60000, 1000), 10, "gram"],
    [ing("Ayam", "kilogram", 650000, 15), 30, "gram"], [ing("Gula", "gram", 40000, 2000), 3, "gram"],
  ],
};

test("konversi satuan", () => {
  assert.equal(ingredientCost(beras, 100, "gram"), 1500);
  assert.equal(ingredientCost(beras, 2, "kilogram"), 30000);
  assert.equal(ingredientCost(minyak, 30, "ml"), 540);
  assert.equal(ingredientCost(ing("Gula", "gram", 40000, 2000), 0.5, "kilogram"), 10000);
});

test("biaya per bahan dibulatkan ke rupiah utuh", () => {
  assert.equal(ingredientCost(ing("X", "gram", 100, 3), 1, "gram"), 33);
  assert.equal(ingredientCost(ing("X", "gram", 50, 100), 1, "gram"), 1);
  assert.equal(unitPrice(ing("X", "gram", 100, 3)), 33);
});

test("data bahan tidak lengkap menghasilkan null beserta alasannya", () => {
  const cases = [
    [ing("A", "gram", null, 1), 1, "gram", "Harga A belum diisi"],
    [{ ...beras, del: true }, 1, "gram", "Beras sudah dihapus"],
    [telur, 1, "gram", "Satuan gram tidak kompatibel dengan pcs (Telur)"],
    [beras, 0, "gram", "Takaran Beras belum diisi"],
    [undefined, 1, "gram", "Bahan tidak ditemukan"],
  ];
  for (const [g, q, u, reason] of cases) {
    assert.equal(ingredientCost(g, q, u), null, reason);
    assert.equal(ingredientIssue(g, q, u), reason);
  }
  assert.equal(ingredientIssue(beras, 1, "gram"), "");
});

test("HPP per porsi, food cost, dan margin", () => {
  const hpp = recipeCost(nasiGoreng);
  assert.equal(hpp, 6800);
  assert.equal(foodCostPct(hpp, 22000).toFixed(2), "30.91");
  assert.equal(grossMargin(hpp, 22000), 15200);
  assert.equal(recipeIssues(nasiGoreng), "");
});

test("resep kosong atau belum lengkap", () => {
  assert.equal(recipeCost({ r: [] }), null);
  assert.equal(recipeIssues({ r: [] }), "Resep belum diisi");
  const incomplete = { r: [[beras, 100, "gram"], [ing("Mie", "gram", null, null), 150, "gram"]] };
  assert.equal(recipeCost(incomplete), null);
  assert.equal(recipeIssues(incomplete), "Harga Mie belum diisi");
  assert.equal(foodCostPct(null, 18000), null);
  assert.equal(grossMargin(null, 18000), null);
});

test("status food cost tepat di ambang", () => {
  const status = (f) => foodCostStatus(f, 35, 45);
  assert.equal(status(35), "Terkendali");
  assert.equal(status(35.1), "Perlu Diperhatikan");
  assert.equal(status(45), "Perlu Diperhatikan");
  assert.equal(status(45.1), "Tinggi");
  assert.equal(status(null), "Belum dapat dihitung");
});

test("harga acuan dibulatkan ke atas per Rp500", () => {
  assert.equal(referencePrice(9500, 35), 27500);
});

test("ringkasan antar-menu dan data kosong", () => {
  const items = [{ m: nasiGoreng, h: 6800, f: 30, sold: 10 }, { m: { r: [[telur, 2, "pcs"]] }, h: 4000, f: 40, sold: 5 }];
  assert.equal(totalEstimatedCost(items), 88000);
  assert.equal(averageFoodCost(items), 35);
  assert.equal(averageRecipeCost([6800, 4001]), 5401);
  assert.deepEqual(ingredientUsageCost(items)[0], ["Telur", 40000]);
  assert.equal(totalEstimatedCost([]), 0);
  assert.equal(averageFoodCost([]), null);
  assert.equal(averageRecipeCost([]), null);
  assert.deepEqual(ingredientUsageCost([]), []);
});
