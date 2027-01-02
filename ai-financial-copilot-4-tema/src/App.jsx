import React, { useEffect, useRef, useState } from "react";
import "./App.css";
import Navigation from "./components/Navigation";
import TransactionModal from "./components/TransactionModal";
import SkyGrid from "./components/SkyGrid";
import { PROTOTYPE_JS } from "./services/prototypeSource";
import { FIXES_JS } from "./services/fixes";
import ThemeSwitcher from "./components/ThemeSwitcher";
import { mountPrototypeRuntime } from "./services/prototypeRuntime";

const SPOTLIGHT_SELECTOR =
  ".kpi, section, .box, .mc, .ni, .cmd, .qa button, .fin button, .cx, .filt, .set nav, .sum, .warn, .ins, .tip, .tx, .drop, .terms, .state";
const TILT_SELECTOR = ".kpi, .mc, .stats .box, .qg button";

export default function App() {
  const [page, setPage] = useState(0);
  const runtimeMounted = useRef(false);

  // Runtime asli tetap utuh & dicegah agar tidak di-mount 2x oleh StrictMode
  useEffect(() => {
    if (runtimeMounted.current) return;
    runtimeMounted.current = true;
    mountPrototypeRuntime(PROTOTYPE_JS + "\n" + FIXES_JS, setPage);
  }, []);

  // Interaksi Glassmorphism: cursor spotlight & micro 3D tilt
  // (Animasi masuk blur-in cukup ditangani 1 pintu oleh src/index.css)
  useEffect(() => {
    const prefersReduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReduced) return;

    let activeTilt = null;

    const resetTilt = (el) => {
      if (!el) return;
      el.classList.remove("is-tilting");
      el.style.removeProperty("--rx");
      el.style.removeProperty("--ry");
    };

    const onPointerMove = (e) => {
      if (e.pointerType !== "mouse") return;
      const el = e.target instanceof Element ? e.target : null;
      if (!el) return;

      const spot = el.closest(SPOTLIGHT_SELECTOR);
      if (spot) {
        const r = spot.getBoundingClientRect();
        spot.style.setProperty("--mx", `${(e.clientX - r.left).toFixed(1)}px`);
        spot.style.setProperty("--my", `${(e.clientY - r.top).toFixed(1)}px`);
      }

      const tilt = el.closest(TILT_SELECTOR);
      if (tilt !== activeTilt) {
        resetTilt(activeTilt);
        activeTilt = tilt || null;
      }

      if (tilt) {
        const r = tilt.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const px = (e.clientX - r.left) / r.width - 0.5;
          const py = (e.clientY - r.top) / r.height - 0.5;
          tilt.style.setProperty("--rx", `${(-py * 5).toFixed(2)}deg`);
          tilt.style.setProperty("--ry", `${(px * 6).toFixed(2)}deg`);
          tilt.classList.add("is-tilting");
        }
      }
    };

    const onPointerLeaveWindow = () => {
      resetTilt(activeTilt);
      activeTilt = null;
    };

    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeaveWindow);

    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeaveWindow);
      resetTilt(activeTilt);
    };
  }, []);

  return (
    <>
      <div className="ambient-bg" aria-hidden="true">
        <span className="orb orb-1" />
        <span className="orb orb-2" />
        <span className="orb orb-3" />
      </div>
      <Navigation page={page} onNavigate={setPage} />
      <SkyGrid />
      <main id="main" />
      <TransactionModal />
      <ThemeSwitcher />
    </>
  );
}