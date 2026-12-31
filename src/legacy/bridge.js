import { domain } from "../domain/index.js";
import { createLegacyData } from "./dataAdapter.js";

// Satu-satunya jalur komunikasi React <-> prototype. Hapus folder legacy/ saat migrasi selesai.
//   React -> prototype : window.legacyApp (didefinisikan di akhir prototypeSource.js)
//   prototype -> React : window.appShell  (dipasang oleh exposeShell)
//   domain -> prototype: window.domain    (dipasang oleh exposeDomain)
//   data  <-> prototype: window.appData   (dipasang oleh exposeData)
//   waktu -> prototype : window.appClock  (dipasang oleh exposeClock; bisa diganti untuk simulasi)
export const legacy = {
  renderPage: (id) => window.legacyApp?.renderPage(id),
  getLeaveGuard: (id) => window.legacyApp?.getLeaveGuard(id) ?? null,
  openTransactionForm: () => window.legacyApp?.openTransactionForm(),
};

/** Harus dipanggil sebelum runtime dipasang: prototype membaca window.domain di baris pertamanya. */
export function exposeDomain() {
  window.domain = domain;
}

/** Dipasang sebelum runtime dan exposeData. */
export function exposeClock(now = () => new Date()) {
  window.appClock = now;
}

/** Sama seperti exposeDomain: harus dipasang sebelum runtime. */
export function exposeData(store) {
  window.appData = createLegacyData(store, { now: () => window.appClock() });
}

export function exposeShell(shell) {
  window.appShell = shell;
}
