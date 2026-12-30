import React from "react";
import LegacyPage from "../../legacy/LegacyPage.jsx";
import { PAGE } from "../../app/navigation.js";

// Belum dimigrasikan: isi halaman masih digambar prototype ke dalam #main.
export default function FoodCostPage() {
  return <LegacyPage id={PAGE.FOOD_COST} />;
}
