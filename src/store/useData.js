import { useSyncExternalStore } from "react";
import { dataStore } from "./index.js";

/** selector harus mengembalikan nilai stabil dari snapshot (bukan array baru hasil filter). */
export function useData(selector) {
  return useSyncExternalStore(dataStore.subscribe, () => selector(dataStore.getSnapshot()));
}
