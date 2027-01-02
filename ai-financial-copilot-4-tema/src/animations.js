import { useEffect, useState } from "react";

/**
 * Optional React hook jika ingin memakai Count-Up manual di komponen tertentu.
 */
export function useCountUp(target, duration = 900) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setValue(target);
      return;
    }

    let start = null;
    let raf;
    const step = (ts) => {
      if (!start) start = ts;
      const progress = Math.min((ts - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(target * eased));
      if (progress < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return value;
}

const NUM_SELECTORS =
  ".kpi b, .kpi strong, .fin b, .fin strong, .stats b, .stats strong, .sum b, .sum strong, .km b, .km strong";
const NUMBER_RE =
  /^([+-]?\s*(?:Rp\.?\s*)?[+-]?\s*)(\d[\d.,]*)(\s*(?:%|jt|rb|M|k|menu|transaksi|item)?)$/i;

function parseDisplayValue(raw) {
  const trimmed = raw.trim();
  const match = trimmed.match(NUMBER_RE);
  if (!match) return null;

  const [, prefix, numRaw, suffix] = match;
  if (!/^(?:\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)$/.test(numRaw)) {
    return null;
  }

  let value = 0;
  let decimals = 0;
  let hasDotThousands = false;
  let decimalSep = ",";

  if (numRaw.includes(",")) {
    const [intRaw, decRaw = ""] = numRaw.split(",");
    hasDotThousands = intRaw.includes(".");
    decimals = decRaw.length;
    decimalSep = ",";
    value = parseFloat(`${intRaw.replace(/\./g, "")}.${decRaw}`);
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(numRaw)) {
    hasDotThousands = true;
    decimals = 0;
    value = parseInt(numRaw.replace(/\./g, ""), 10);
  } else if (numRaw.includes(".")) {
    const [, decRaw = ""] = numRaw.split(".");
    decimals = decRaw.length;
    decimalSep = ".";
    value = parseFloat(numRaw);
  } else {
    value = parseInt(numRaw, 10);
  }

  if (!Number.isFinite(value) || value === 0) return null;

  return { raw: trimmed, prefix, suffix, value, decimals, hasDotThousands, decimalSep };
}

function formatLike(num, info) {
  const fixed = info.decimals > 0 ? num.toFixed(info.decimals) : Math.round(num).toString();
  const [intPart, decPart] = fixed.split(".");
  const grouped = info.hasDotThousands
    ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
    : intPart;
  const numberText = info.decimals > 0 ? `${grouped}${info.decimalSep}${decPart}` : grouped;
  return `${info.prefix}${numberText}${info.suffix}`;
}

export function initDashboardAnimations() {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  if (window.__copilotAnimInit) return;
  window.__copilotAnimInit = true;

  const animState = new WeakMap();

  function animateNumber(el) {
    if (!el || el.children.length > 0) return;

    const raw = (el.textContent || "").trim();
    const state = animState.get(el);

    if (state && (raw === state.currentRendered || raw === state.targetRaw)) return;

    const info = parseDisplayValue(raw);
    if (!info) return;

    if (state?.rafId) cancelAnimationFrame(state.rafId);

    const fromValue = state?.lastNumeric ?? 0;
    const duration = state ? 680 : 920;
    const nextState = {
      targetRaw: raw,
      currentRendered: formatLike(fromValue, info),
      lastNumeric: fromValue,
      rafId: 0,
    };
    animState.set(el, nextState);

    let start = null;
    const step = (ts) => {
      if (!el.isConnected) return;
      if (!start) start = ts;
      const progress = Math.min((ts - start) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = fromValue + (info.value - fromValue) * eased;

      if (progress < 1) {
        const formatted = formatLike(current, info);
        nextState.currentRendered = formatted;
        nextState.lastNumeric = current;
        el.textContent = formatted;
        nextState.rafId = requestAnimationFrame(step);
      } else {
        nextState.currentRendered = raw;
        nextState.lastNumeric = info.value;
        el.textContent = raw;
      }
    };

    el.textContent = nextState.currentRendered;
    nextState.rafId = requestAnimationFrame(step);
  }

  function scanNumbers(root = document) {
    root.querySelectorAll(NUM_SELECTORS).forEach(animateNumber);
  }

  const startObserver = () => {
    const root = document.getElementById("root") || document.body;
    scanNumbers(root);

    let scheduled = false;
    const observer = new MutationObserver((mutations) => {
      let hasChildChange = false;
      for (const m of mutations) {
        if (m.type === "characterData") {
          const el = m.target.parentElement?.closest?.(NUM_SELECTORS);
          if (el) animateNumber(el);
        } else if (m.type === "childList" && m.addedNodes.length > 0) {
          hasChildChange = true;
        }
      }
      if (hasChildChange && !scheduled) {
        scheduled = true;
        requestAnimationFrame(() => {
          scheduled = false;
          scanNumbers(root);
        });
      }
    });

    observer.observe(root, { childList: true, subtree: true, characterData: true });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }
}

initDashboardAnimations();