// Konfigurasi navigasi: data saja, tanpa UI. Nilai id sama dengan indeks halaman di prototype.
export const PAGE = Object.freeze({
  DASHBOARD: 0,
  TRANSACTIONS: 1,
  MENU: 2,
  FOOD_COST: 3,
  REPORTS: 4,
  COPILOT: 5,
  INSIGHTS: 6,
  SETTINGS: 7,
  BUSINESS_PROFILE: 8,
  ACCOUNT: 9,
});

export const NAV_ITEMS = Object.freeze({
  [PAGE.DASHBOARD]: { label: "Dashboard", icon: "layout-dashboard" },
  [PAGE.TRANSACTIONS]: { label: "Transaksi", icon: "arrow-left-right" },
  [PAGE.MENU]: { label: "Manajemen Menu", icon: "utensils" },
  [PAGE.FOOD_COST]: { label: "Analisis Food Cost", icon: "pie-chart" },
  [PAGE.REPORTS]: { label: "Laporan Keuangan", icon: "file-text" },
  [PAGE.COPILOT]: { label: "AI Co-Pilot", icon: "sparkles", highlight: true },
  [PAGE.INSIGHTS]: { label: "Insight & Notifikasi", icon: "bell", showsUnread: true },
  [PAGE.SETTINGS]: { label: "Pengaturan", icon: "settings" },
  [PAGE.BUSINESS_PROFILE]: { label: "Profil Bisnis", icon: "store" },
  [PAGE.ACCOUNT]: { label: "Akun Saya", icon: "circle-user" },
});

export const SIDEBAR_GROUPS = Object.freeze([
  { title: "Area utama", pages: [PAGE.DASHBOARD, PAGE.TRANSACTIONS, PAGE.MENU, PAGE.FOOD_COST, PAGE.REPORTS] },
  { title: "Area AI", pages: [PAGE.COPILOT, PAGE.INSIGHTS] },
  { title: "Pengaturan", pages: [PAGE.SETTINGS, PAGE.BUSINESS_PROFILE] },
]);

export const BOTTOM_NAV = Object.freeze([
  { page: PAGE.DASHBOARD },
  { page: PAGE.TRANSACTIONS },
  { action: "add-transaction", label: "Catat", icon: "plus-circle" },
  { page: PAGE.COPILOT, label: "AI" },
  { page: PAGE.INSIGHTS, label: "Insight" },
]);
