import { domain } from "../domain/index.js";
import { createLegacyData } from "./dataAdapter.js";

// Satu-satunya jalur komunikasi React <-> prototype. Hapus folder legacy/ saat migrasi selesai.
//   React -> prototype : window.legacyApp (didefinisikan di akhir prototypeSource.js)
//   prototype -> React : window.appShell  (dipasang oleh exposeShell)
//   domain -> prototype: window.domain    (dipasang oleh exposeDomain)
//   data  <-> prototype: window.appData   (dipasang oleh exposeData)
export const legacy = {
  renderPage: (id) => window.legacyApp?.renderPage(id),
  getLeaveGuard: (id) => window.legacyApp?.getLeaveGuard(id) ?? null,
  openTransactionForm: () => window.legacyApp?.openTransactionForm(),
};

/** Harus dipanggil sebelum runtime dipasang: prototype membaca window.domain di baris pertamanya. */
export function exposeDomain() {
  window.domain = domain;
}

/** Sama seperti exposeDomain: harus dipasang sebelum runtime. */
export function exposeData(store) {
  window.appData = createLegacyData(store);
}

export function exposeShell(shell) {
  window.appShell = shell;
}
