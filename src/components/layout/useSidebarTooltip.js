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

  const bind = (label) => ({
    title: suppressed === label ? undefined : label,
    "aria-label": label,
    onPointerOver: show(label),
    onFocus: show(label),
    onPointerOut: hide,
    onBlur: hide,
    onPointerLeave: () => setSuppressed(null),
  });

  return { tip, bind, hide };
}
