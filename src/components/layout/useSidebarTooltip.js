import { useState } from "react";

// Tooltip saat label sidebar tersembunyi. title dilepas selama tooltip tampil
// agar tooltip bawaan browser tidak ikut muncul (perilaku sama dengan prototype).
export function useSidebarTooltip() {
  const [tip, setTip] = useState(null);
  const [suppressed, setSuppressed] = useState(null);

  const show = (label) => (event) => {
    const target = event.currentTarget;
    const span = target.querySelector("span");
    if (!span || getComputedStyle(span).display !== "none") return setTip(null);
    const rect = target.getBoundingClientRect();
    setTip({ label, left: rect.right + 10, top: rect.top + rect.height / 2 });
    setSuppressed(label);
  };
  const hide = () => setTip(null);
  const restoreTitle = () => setSuppressed(null);
  const reset = () => {
    hide();
    restoreTitle();
  };

  const bind = (label) => ({
    title: suppressed === label ? undefined : label,
    // Hanya saat title dilepas, agar isi tombol (mis. badge belum dibaca) tetap terbaca pembaca layar.
    "aria-label": suppressed === label ? label : undefined,
    onPointerOver: show(label),
    onFocus: show(label),
    onPointerOut: hide,
    onBlur: reset,
    onPointerLeave: restoreTitle,
  });

  return { tip, bind, hide };
}
