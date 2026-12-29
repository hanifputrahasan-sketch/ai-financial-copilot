import React from "react";
import LegacyPage from "../../legacy/LegacyPage.jsx";
import { PAGE } from "../../app/navigation.js";

// Belum dimigrasikan: isi halaman masih digambar prototype ke dalam #main.
export default function BusinessProfilePage() {
  return <LegacyPage id={PAGE.BUSINESS_PROFILE} />;
}
