// Satu-satunya jalur komunikasi React <-> prototype. Hapus folder legacy/ saat migrasi selesai.
//   React -> prototype : window.legacyApp (didefinisikan di akhir prototypeSource.js)
//   prototype -> React : window.appShell  (dipasang oleh exposeShell)
export const legacy = {
  renderPage: (id) => window.legacyApp?.renderPage(id),
  getLeaveGuard: (id) => window.legacyApp?.getLeaveGuard(id) ?? null,
  openTransactionForm: () => window.legacyApp?.openTransactionForm(),
};

export function exposeShell(shell) {
  window.appShell = shell;
}
