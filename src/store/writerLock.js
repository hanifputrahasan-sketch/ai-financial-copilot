// localStorage tidak punya transaksi antar-tab: dua tab yang menulis bersamaan bisa saling menimpa.
// Karena itu hanya SATU tab yang boleh menulis, diatur dengan Web Locks API. Tab yang sedang
// dipakai pengguna (fokus, klik, ketik) mengambil alih hak tulis.
// Browser tanpa Web Locks (atau alamat non-secure seperti http://192.168.x.x) tidak dilindungi.
export const LOCK_NAME = "aifc-writer";

export function createWriterLock(locks) {
  let writer = true;
  let holding = false;
  let generation = 0;

  function request(options) {
    const mine = ++generation;
    locks
      .request(LOCK_NAME, options, (lock) => {
        if (mine !== generation) return undefined;
        writer = holding = Boolean(lock);
        return lock ? new Promise(() => {}) : undefined; // dipegang selama tab hidup
      })
      .catch(() => {
        // Ditolak karena direbut tab lain.
        if (mine === generation) writer = holding = false;
      });
  }

  return {
    isWriter: () => !locks || writer,
    claim() {
      if (locks && !holding) request({ steal: true });
    },
    start(target, focused) {
      if (!locks) return;
      if (focused) request({ steal: true });
      else request({ ifAvailable: true });
      for (const type of ["focus", "pointerdown", "keydown"]) target.addEventListener(type, () => this.claim(), true);
    },
  };
}
