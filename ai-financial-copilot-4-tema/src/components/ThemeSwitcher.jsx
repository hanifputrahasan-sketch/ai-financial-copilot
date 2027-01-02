import React, { useEffect, useState } from "react";

const THEMES = { cobalt: "Cobalt", hutan: "Hutan", pasar: "Pasar", malam: "Malam" };

const initial = () => {
  let t = new URLSearchParams(window.location.search).get("tema");
  try { t ||= localStorage.getItem("umkm-tema"); } catch { /* penyimpanan diblokir */ }
  return Object.hasOwn(THEMES, t) ? t : "cobalt";
};

export default function ThemeSwitcher() {
  const [theme, setTheme] = useState(initial);
  useEffect(() => {
    document.documentElement.dataset.ui = theme;
    try { localStorage.setItem("umkm-tema", theme); } catch { /* abaikan */ }
  }, [theme]);
  return (
    <label className="ui-switch">
      Tampilan
      <select value={theme} onChange={(e) => setTheme(e.target.value)}>
        {Object.entries(THEMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
    </label>
  );
}
