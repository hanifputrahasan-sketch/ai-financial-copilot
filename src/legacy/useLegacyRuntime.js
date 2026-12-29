import { useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useAppActions } from "../app/AppStore.jsx";
import { exposeShell } from "./bridge.js";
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
    mountPrototypeRuntime(PROTOTYPE_JS);
    setReady(true);
  }, [navigate, toggleMenu, setUnread]);

  return ready;
}
