import React from "react";
import { useAppState } from "./AppStore.jsx";
import { PAGE_COMPONENTS } from "./pages.js";
import { useBodyClass } from "../hooks/useBodyClass.js";
import { useLegacyRuntime } from "../legacy/useLegacyRuntime.js";
import LegacyDialogs from "../legacy/LegacyDialogs.jsx";
import Sidebar from "../components/layout/Sidebar.jsx";
import BottomNav from "../components/layout/BottomNav.jsx";
import Shade from "../components/layout/Shade.jsx";
import LeaveDialog from "../components/layout/LeaveDialog.jsx";
import StorageNotice from "../components/StorageNotice.jsx";

export default function AppShell() {
  const { page, sidebarCollapsed, menuOpen } = useAppState();
  const ready = useLegacyRuntime();
  useBodyClass("mini", sidebarCollapsed);
  useBodyClass("open", menuOpen);
  const Page = PAGE_COMPONENTS[page];

  return (
    <>
      <Shade />
      <Sidebar />
      <BottomNav />
      {/* #main milik prototype: React tidak pernah merender anak di dalamnya */}
      <main id="main" />
      {ready && <Page key={page} />}
      <LegacyDialogs />
      <LeaveDialog />
      <StorageNotice />
    </>
  );
}
