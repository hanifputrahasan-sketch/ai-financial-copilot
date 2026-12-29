import React, { useEffect, useState } from "react";
import "./App.css";
import Navigation from "./components/Navigation";
import TransactionModal from "./components/TransactionModal";
import SkyGrid from "./components/SkyGrid";
import { PROTOTYPE_JS } from "./services/prototypeSource";
import { mountPrototypeRuntime } from "./services/prototypeRuntime";

const SPOTLIGHT_SELECTOR =
  ".kpi, section, .box, .mc, .ni, .cmd, .qa button, .fin button, .cx";
const TILT_SELECTOR = ".kpi, .mc, .stats .box";
const STAGGER_SELECTOR = [
  ":scope > header",
  ":scope > section",
  ":scope > .tools",
  ":scope > .cmd",
  ":scope > .qa",
  ":scope > .eq > *",
  ":scope > .fin",
  ":scope > .fin > *",
  ":scope > .cols > *",
  ":scope > .cc > *",
  ":scope > .stats > *",
  ":scope > .mg > *",
  ":scope > .g2 > *",
  ":scope > .cp",
  ":scope > .sum",
  ":scope > .set",
  ":scope > .bp",
  ":scope > .ac",
].join(", ");

export default function App() {
  const [page, setPage] = useState(0);

  // Runtime asli tetap dibiarkan utuh
  useEffect(() => {
    mountPrototypeRuntime(PROTOTYPE_JS, setPage);
  }, []);

  // Transisi lembut saat berpindah halaman
  useEffect(() => {
    const main = document.getElementById("main");
    if (
      !main ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    main.classList.remove("page-enter");
    void main.offsetWidth;
    main.classList.add("page-enter");
  }, [page]);

  // Interaksi Glassmorphism: cursor spotlight, micro 3D tilt, & staggered reveal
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

    // Animasikan elemen baru yang disuntikkan runtime ke #main
    const main = document.getElementById("main");
    let observer = null;
    let rafId = null;

    const animateNewNodes = () => {
      if (!main) return;
      const nodes = main.querySelectorAll(STAGGER_SELECTOR);
      let idx = 0;
      nodes.forEach((node) => {
        if (node.dataset.glassAnimated === "1") return;
        node.dataset.glassAnimated = "1";
        node.style.setProperty("--enter-delay", `${Math.min(idx * 45, 360)}ms`);
        node.classList.add("glass-enter");
        idx += 1;
      });
    };

    const onAnimationEnd = (e) => {
      if (e.animationName === "glassEnter" && e.target instanceof Element) {
        e.target.classList.remove("glass-enter");
      }
    };

    if (main) {
      animateNewNodes();
      main.addEventListener("animationend", onAnimationEnd);
      observer = new MutationObserver(() => {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(animateNewNodes);
      });
      observer.observe(main, { childList: true, subtree: true });
    }

    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeaveWindow);
      if (main) main.removeEventListener("animationend", onAnimationEnd);
      if (observer) observer.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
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
    </>
  );
}