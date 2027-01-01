import React from "react";
import { useAppState } from "./AppStore.jsx";
import { PAGE } from "./navigation.js";
import { PAGE_COMPONENTS } from "./pages.js";
import { useBodyClass } from "../hooks/useBodyClass.js";
import { useLegacyRuntime } from "../legacy/useLegacyRuntime.js";
import LegacyDialogs from "../legacy/LegacyDialogs.jsx";
import Sidebar from "../components/layout/Sidebar.jsx";
import BottomNav from "../components/layout/BottomNav.jsx";
import Shade from "../components/layout/Shade.jsx";
import LeaveDialog from "../components/layout/LeaveDialog.jsx";
import StorageNotice from "../components/StorageNotice.jsx";
import { useAuth } from "../features/auth/AuthContext.jsx";
import LoginPage from "../features/auth/LoginPage.jsx";
import OnboardingPage from "../features/auth/OnboardingPage.jsx";
import "../features/auth/auth.css";

// Halaman React asli yang selalu tidak memakai #main prototype.
const ALWAYS_REACT_PAGES = new Set([PAGE.SETTINGS, PAGE.BUSINESS_PROFILE, PAGE.ACCOUNT]);
// Halaman yang memakai React API saat authenticated, dan fallback LegacyPage saat mode demo offline.
const LIVE_REACT_PAGES = new Set([
  PAGE.DASHBOARD,
  PAGE.TRANSACTIONS,
  PAGE.MENU,
  PAGE.FOOD_COST,
  PAGE.REPORTS,
  PAGE.COPILOT,
  PAGE.INSIGHTS,
]);

function AuthenticatedShell() {
  const { page, sidebarCollapsed, menuOpen } = useAppState();
  const { status, demoPreview, exitDemoPreview, envStatus } = useAuth();
  const ready = useLegacyRuntime();
  useBodyClass("mini", sidebarCollapsed);
  useBodyClass("open", menuOpen);
  const Page = PAGE_COMPONENTS[page];
  const isReactPage =
    ALWAYS_REACT_PAGES.has(page) || (status === "authenticated" && LIVE_REACT_PAGES.has(page));

  return (
    <>
      <Shade />
      <Sidebar />
      <BottomNav />
      {demoPreview && status === "unconfigured" && (
        <div className="rp-banner" role="status">
          <span>
            Mode Demo Lokal aktif — isi <code>.env.local</code> ({envStatus.missing.join(", ")}) untuk koneksi backend &amp; Auth.
          </span>
          <button type="button" style={{ minHeight: 28, padding: "2px 10px" }} onClick={exitDemoPreview}>
            Kembali ke Setup
          </button>
        </div>
      )}
      {/* #main milik prototype: React tidak pernah merender anak di dalamnya */}
      <main id="main" hidden={isReactPage} style={demoPreview ? { paddingTop: 60 } : undefined} />
      {isReactPage ? (
        <div className="react-page-shell" style={demoPreview ? { paddingTop: 60 } : undefined}>
          <Page key={page} />
        </div>
      ) : (
        ready && <Page key={page} />
      )}
      <LegacyDialogs />
      <LeaveDialog />
      <StorageNotice />
    </>
  );
}

export default function AppShell() {
  const { status, demoPreview, authError, retryProfile, signOut } = useAuth();

  if (status === "loading") {
    return (
      <div className="rp-auth-wrap">
        <div className="rp-auth-card" style={{ textAlign: "center" }}>
          <h2>Memeriksa sesi login…</h2>
          <p className="mu" style={{ marginTop: 6 }}>Menghubungi Supabase Auth dan backend.</p>
        </div>
      </div>
    );
  }

  if (status === "unconfigured" && !demoPreview) {
    return <LoginPage />;
  }

  if (status === "unauthenticated") {
    return <LoginPage />;
  }

  if (status === "needs_onboarding") {
    return <OnboardingPage />;
  }

  if (status === "backend_error") {
    return (
      <div className="rp-auth-wrap">
        <div className="rp-auth-card">
          <h2>Gagal terhubung ke backend</h2>
          <div className="rp-alert err" role="alert" style={{ marginTop: 12 }}>
            {authError || "Pastikan server backend berjalan dan konfigurasi CORS mengizinkan origin frontend."}
          </div>
          <div className="rp-actions">
            <button type="button" onClick={signOut}>Keluar</button>
            <button type="button" className="pri" onClick={retryProfile}>Coba Lagi</button>
          </div>
        </div>
      </div>
    );
  }

  return <AuthenticatedShell />;
}
