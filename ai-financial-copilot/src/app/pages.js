// Satu-satunya tempat yang memetakan id halaman ke komponennya.
import { PAGE } from "./navigation.js";
import DashboardPage from "../features/dashboard/DashboardPage.jsx";
import TransactionsPage from "../features/transactions/TransactionsPage.jsx";
import MenuPage from "../features/menu/MenuPage.jsx";
import FoodCostPage from "../features/food-cost/FoodCostPage.jsx";
import ReportsPage from "../features/reports/ReportsPage.jsx";
import CopilotPage from "../features/copilot/CopilotPage.jsx";
import InsightsPage from "../features/insights/InsightsPage.jsx";
import SettingsPage from "../features/settings/SettingsPage.jsx";
import BusinessProfilePage from "../features/business-profile/BusinessProfilePage.jsx";
import AccountPage from "../features/account/AccountPage.jsx";

export const PAGE_COMPONENTS = Object.freeze({
  [PAGE.DASHBOARD]: DashboardPage,
  [PAGE.TRANSACTIONS]: TransactionsPage,
  [PAGE.MENU]: MenuPage,
  [PAGE.FOOD_COST]: FoodCostPage,
  [PAGE.REPORTS]: ReportsPage,
  [PAGE.COPILOT]: CopilotPage,
  [PAGE.INSIGHTS]: InsightsPage,
  [PAGE.SETTINGS]: SettingsPage,
  [PAGE.BUSINESS_PROFILE]: BusinessProfilePage,
  [PAGE.ACCOUNT]: AccountPage,
});
