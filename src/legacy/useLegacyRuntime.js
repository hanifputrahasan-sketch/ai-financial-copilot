import { useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useAppActions } from "../app/AppStore.jsx";
import { exposeClock, exposeData, exposeDomain, exposeShell } from "./bridge.js";
import { dataStore, resetDemoFromUrl } from "../store/index.js";
import { PROTOTYPE_JS } from "../services/prototypeSource.js";
import { mountPrototypeRuntime } from "../services/prototypeRuntime.js";

export function useLegacyRuntime() {
  const { navigate, toggleMenu, setUnread } = useAppActions();
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    exposeShell({
      // Handler prototype mengharapkan halaman sudah tergambar saat go() selesai.
      navigate: (id) => flushSync(() => navigate(id)),
      toggleMenu,
      setUnread,
    });
    exposeDomain();
    exposeClock();
    resetDemoFromUrl();
    exposeData(dataStore);
    mountPrototypeRuntime(PROTOTYPE_JS);
    // Error di dalam <script> yang disuntikkan tidak dilempar ke sini, jadi periksa kontraknya.
    if (window.legacyApp) setReady(true);
    else console.error("Runtime prototype gagal dimuat: window.legacyApp tidak tersedia.");
  }, [navigate, toggleMenu, setUnread]);

  return ready;
}
