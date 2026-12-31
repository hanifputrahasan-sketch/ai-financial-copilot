# AI Financial Co-Pilot UMKM

Prototype aplikasi keuangan untuk usaha kuliner. Semua data masih simulasi, belum ada backend atau AI sungguhan.

Proyek sedang dimigrasikan bertahap dari prototype JavaScript ke React: kerangka aplikasi sudah React, isi halaman masih digambar prototype.

## Teknologi
- React 19, Vite 6, JavaScript (ES Modules), CSS
- State: React Context + `useReducer`
- Penyimpanan: `localStorage` untuk transaksi, menu, bahan baku, profil bisnis, dan riwayat Co-Pilot. Akun dan Pengaturan belum disimpan. Reset data demo: buka dengan `?reset-demo`
- Dimuat lewat CDN di `index.html`: lucide 0.383.0 (ikon), jsPDF 2.5.1 (unduh PDF), font Geist. Tanpa internet, ikon dan PDF tidak berfungsi
- Pengujian: `node:test`

## Instalasi
Butuh Node.js 18, 20, atau 22+ (diuji dengan Node 22).

```bash
npm ci
```

Jangan menyalin `node_modules` antar sistem operasi; binary Vite berbeda di Windows dan Linux.

## Menjalankan
```bash
npm run dev       # server pengembangan
npm run build     # hasil produksi ke dist/
npm run preview   # melihat hasil build
npm run test      # pengujian node:test
```

## Struktur folder
```
src/
  main.jsx, App.jsx
  app/            AppShell, AppStore (context), appReducer, navigation (konfigurasi), pages (peta halaman)
  components/     Icon, layout/ (Sidebar, BottomNav, NavButton, Shade, LeaveDialog, tooltip)
  features/       satu folder per halaman (10), masing-masing XxxPage.jsx
  legacy/         bridge, LegacyPage, LegacyDialogs, useLegacyRuntime
  data/           seed, storage adapter, repositories, migrations, validation
  store/          dataStore, selectors, useData
  hooks/          useBodyClass
                  (juga demoIdentity.js untuk sidebar)
  services/       prototypeSource.js (prototype), prototypeRuntime.js (pemasang)
  domain/         logika bisnis murni: money, period, transaction, recipe, report (+ index)
  index.css, App.css
tests/            pengujian node:test
docs/             audit, inventaris fitur, roadmap
```

## Arsitektur

### Alur navigasi
1. Tombol sidebar atau bottom nav memanggil `navigate(id)` dari `useAppActions()`. Tombol di dalam halaman prototype memanggil `go(id)`, yang meneruskan ke `navigate`.
2. Jika halaman sekarang punya perubahan belum disimpan, `LeaveDialog` meminta konfirmasi.
3. State `page` berubah, lalu `LegacyPage` meminta prototype menggambar halaman itu ke `#main`.

State `page` di React adalah sumber kebenaran. Variabel `page` di prototype hanya disalin dari sana saat menggambar.

### Jembatan React ↔ prototype
Hanya lewat `src/legacy/bridge.js`.

| Arah | Objek | Isi |
|---|---|---|
| React → prototype | `window.legacyApp` | `renderPage`, `getLeaveGuard`, `openTransactionForm` |
| prototype → React | `window.appShell` | `navigate`, `toggleMenu`, `setUnread` |
| domain → prototype | `window.domain` | seluruh fungsi `src/domain/`, dipasang sebelum runtime |

### Data dan persistensi
Prototype hanya memegang proyeksi data; perubahan dikirim lewat `window.appData` berdasarkan ID. Rincian ada di [docs/DATA_ARCHITECTURE.md](docs/DATA_ARCHITECTURE.md).

### Periode
`domain/period.js` adalah satu-satunya sumber rentang tanggal untuk Dashboard, Laporan, dan AI Co-Pilot; ketiganya berbagi satu periode aktif. Tanggal mengikuti kalender lokal perangkat. "Bulan Ini" dibandingkan dengan tanggal yang sama bulan lalu; preset lain dengan periode tepat sebelumnya. "Sekarang" dibaca dari `window.appClock`, yang dibekukan di pengujian dan bisa diganti dari console untuk simulasi, misalnya `appClock=()=>new Date(2026,11,26,12)` lalu pindah halaman.

### Domain layer
Semua perhitungan ada di `src/domain/` dan tidak mengenal DOM, `window`, atau React. Prototype mengambilnya lewat alias (`cost`, `hpp`, `agg`, dan seterusnya) di baris pertama `prototypeSource.js`.

Asumsi yang masih berlaku: "HPP" laporan = pembelian bahan baku + kemasan pada periode itu (bukan HPP aktual). Akibatnya laba bersih estimasi sama angkanya dengan arus kas bersih.

`tests/parity.test.js` membandingkan perilaku prototype dengan rekaman sebelum migrasi (`tests/fixtures/`). Jika gagal, selidiki penyebabnya; fixture hanya diperbarui bila perubahan perilaku memang disengaja. Hash HTML dan format tanggal mengikuti data ICU Node (direkam dengan Node 22).

### Kepemilikan DOM
| Pemilik | Elemen |
|---|---|
| React | `#side`, `#bot`, `.shade`, `#stip`, `#leave`, kelas `body.open` dan `body.mini` |
| Prototype | isi `#main`, isi `#dlg` `#cf` `#dr`, `#tip`, `#print`, `data-app-theme` |
| Dipakai bersama secara eksplisit | toast ditempel prototype ke slot `[data-legacy-slot]` di `#leave` bila dialog itu terbuka |

React membuat elemen `#main`, `#dlg`, `#cf`, `#dr` kosong dan tidak pernah merender anak di dalamnya.

### Catatan pengembangan
- Prototype disuntikkan sebagai `<script>` sekali per muat halaman. **Setelah mengubah `prototypeSource.js`, muat ulang browser**; hot reload tidak menerapkannya.
- Di mode dev, StrictMode menjalankan effect dua kali saat komponen dipasang, sehingga satu halaman bisa digambar dua kali. Tidak terjadi di build produksi.
- Memigrasikan halaman: ganti `<LegacyPage/>` di `features/<nama>/` dengan komponen React, dan beri wadah sendiri di `AppShell`, jangan merender ke `#main`. Kosongkan `#main` saat halaman React aktif.
