import { useLayoutEffect } from "react";
import { useAppState } from "../app/AppStore.jsx";
import { legacy } from "./bridge.js";

// Meminta prototype menggambar satu halaman ke #main.
export default function LegacyPage({ id }) {
  const { visit } = useAppState();

  useLayoutEffect(() => {
    legacy.renderPage(id);
    window.scrollTo(0, 0);
  }, [id, visit]);

  return null;
}
