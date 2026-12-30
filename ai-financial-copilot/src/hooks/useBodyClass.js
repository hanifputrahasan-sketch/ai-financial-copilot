import { useLayoutEffect } from "react";

export function useBodyClass(name, active) {
  useLayoutEffect(() => {
    document.body.classList.toggle(name, active);
  }, [name, active]);
}
