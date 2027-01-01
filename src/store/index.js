// Instance store untuk browser.
import { createDataStore } from "./dataStore.js";
import { createWriterLock } from "./writerLock.js";
import { NAMESPACE } from "../data/storage/storageKeys.js";

function browserStorage() {
  try {
    return window.localStorage; // bisa melempar SecurityError bila penyimpanan diblokir
  } catch {
    return null;
  }
}

const writerLock = createWriterLock(navigator.locks);
writerLock.start(window, document.hasFocus());

export const dataStore = createDataStore({ storage: browserStorage(), canWrite: writerLock.isWriter });

// Perubahan dari tab lain.
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key.startsWith(NAMESPACE)) dataStore.reload();
});

/** Buka aplikasi dengan ?reset-demo untuk kembali ke data demo (dengan konfirmasi). */
export function resetDemoFromUrl() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("reset-demo")) return;
  url.searchParams.delete("reset-demo");
  window.history.replaceState(null, "", url);
  if (window.confirm("Kembalikan semua data ke data demo? Data sekarang disimpan sebagai cadangan.")) {
    const result = dataStore.resetDemo();
    if (!result.ok) window.alert(result.error);
  }
}
