# Arsitektur Saat Ini — AI Financial Co-Pilot UMKM

## Status setelah Fase 1.2.3
Data bisnis sekarang tersimpan dan berbasis ID. Lihat `DATA_ARCHITECTURE.md`. Bagian lama tentang data yang hilang saat reload tidak berlaku lagi.

## Status setelah Fase 1.2.2 (Domain Layer)
Logika HPP, agregasi, periode, dan format kini ada di `src/domain/`. `src/utils/` sudah dihapus. Data dan asumsi perhitungan tidak berubah. Bagian lama tentang duplikasi `financeCalc.js`/`formatters.js` tidak berlaku lagi.

## Status setelah Fase 1 (React Foundation)
Bagian 1–10 di bawah menggambarkan kondisi **sebelum** Fase 1. Yang sudah berubah:

| Area | Kondisi sekarang |
|---|---|
| Navigasi | Milik React: `app/navigation.js` (konfigurasi), `components/layout/` (sidebar, bottom nav, shade, tooltip, dialog tinggalkan halaman) |
| State | `app/appReducer.js` + `app/AppStore.jsx` (halaman, sidebar, menu mobile, badge, konfirmasi) |
| Halaman | Satu komponen per fitur di `features/`, semuanya masih memakai `LegacyPage` |
| Jembatan | `legacy/bridge.js`: `window.legacyApp` (React → prototype), `window.appShell` (prototype → React) |
| Kepemilikan DOM | React: `#side`, `#bot`, `.shade`, `#stip`, `#leave`, kelas `open`/`mini`. Prototype: isi `#main`, `#dlg`, `#cf`, `#dr`, toast, tooltip grafik, area cetak, `data-app-theme` |

Toast prototype ditempel ke slot `[data-legacy-slot]` di `#leave` bila dialog itu terbuka. Rincian terkini ada di `README.md`.

`window.go` masih ada untuk handler inline prototype, tetapi hanya meneruskan ke `appShell.navigate`. React tidak memakainya.

Audit 29 Desember 2026, commit `33edd70` (branch `main`, working tree bersih). Source code tidak diubah.

## 1. Ringkasan
Aplikasi ini adalah **prototype vanilla JavaScript yang dijalankan di dalam kerangka React**. React hanya merender kerangka kosong; seluruh tampilan, state, dan logika berasal dari `prototypeSource.js`.

```
index.html (CDN: lucide 0.383.0, jsPDF 2.5.1, font Geist)
└─ main.jsx → App.jsx (StrictMode)
     ├─ <Navigation/>        dirender React, lalu DITIMPA render() prototype
     ├─ <main id="main"/>    kosong, diisi innerHTML
     ├─ <TransactionModal/>  3 <dialog> kosong, diisi runtime
     └─ useEffect → mountPrototypeRuntime(PROTOTYPE_JS)
                      └─ <script textContent=…> di <body> (scope global, non-strict)
```

## 2. Validasi temuan awal
| # | Temuan | Hasil |
|---|---|---|
| 1 | App memanggil `mountPrototypeRuntime()` | Benar |
| 2 | Runtime memanipulasi DOM | Benar |
| 3 | `prototypeSource.js` ±117 ribu karakter | Benar (117.264 byte; JS hasil evaluasi 115.616 byte, 406 baris sangat padat) |
| 4 | Sebagian besar halaman placeholder | Lebih tepat: **semua** 10 file halaman hanya `<section>` kosong dan **tidak ada yang diimpor** |
| 5 | `financeCalc.js` punya fungsi kalkulasi | Benar, tetapi **tidak diimpor di mana pun** |
| 6 | `formatters.js` punya format mata uang/tanggal | Benar, tetapi **tidak diimpor di mana pun** |
| 7 | Struktur `components/services/utils` tersedia | Benar |

## 3. Tanggung jawab file
| File | Peran | Status |
|---|---|---|
| `src/main.jsx` | Root React, impor `index.css` | Aktif |
| `src/App.jsx` | Kerangka, state `page`, mount runtime | Aktif |
| `src/App.css` | Layout dan sidebar | Aktif |
| `src/index.css` | Gaya seluruh komponen, dark theme, print | Aktif |
| `src/services/prototypeRuntime.js` | Membuat elemen DOM, markup form transaksi, injeksi script, membungkus `window.go` | Aktif |
| `src/services/prototypeSource.js` | Data mock, state, logika, template HTML, event handler | Aktif (inti aplikasi) |
| `components/Navigation.jsx`, `Icon.jsx` | Sidebar dan bottom nav React | Dirender lalu ditimpa |
| `components/TransactionModal.jsx` | Wadah dialog `dlg`, `cf`, `dr` | Aktif (wadah saja) |
| `components/*Page.jsx` (10) | Placeholder, sebagian berisi cuplikan prototype terpotong dalam komentar | Tidak dipakai |
| `utils/financeCalc.js`, `formatters.js` | Fungsi murni salinan prototype | Tidak dipakai |
| `public/`, `src/assets/` | Favicon, ikon; `hero.png`/`react.svg`/`vite.svg` tidak diimpor | Sebagian dipakai |
| `.oxlintrc.json` | Konfigurasi oxlint | oxlint tidak ada di `package.json` |
| `README.md` | Menyebut struktur komponen | Tidak mencerminkan kondisi aktual |

## 4. Ketergantungan modul
`main → App → {Navigation → Icon, TransactionModal, prototypeSource, prototypeRuntime}`. Tidak ada modul lain yang terhubung.

Ketergantungan tersembunyi lewat global dan DOM: `window.go`, `window.openForm`, `window.render`, `window.lucide`, `window.jspdf`, `window.claude` (sisa lingkungan artifact), serta ID `side`, `main`, `bot`, `dlg`, `cf`, `dr`, `f`, `err`.

## 5. Global
- Deklarasi top-level: **77 function, 89 const, 20 let**.
- State global: `page per state read mode tab sort edit src F pg mt MF IF chats cur busy side draft NF`.
- Data global: `P X tx cat ins menu I M SOLD K L INSG NT NSET`.
- Modul setengah terisolasi (IIFE): `SET`, `BP`, `AC`.
- `go` ditimpa berlapis 3 kali (penjaga perubahan belum disimpan untuk halaman 7, 8, 9), lalu dibungkus lagi oleh runtime.
- Akses elemen lewat nama ID implisit (`dlg`, `dr`, `cf`, `f`, `err`, `ocr`, `its`, `say`, `rr`, `tot`, dan lain-lain).

## 6. Manipulasi DOM di luar React
- ±31 penugasan `innerHTML`, ±192 atribut handler inline (`onclick=` dll. di dalam string).
- Listener `document`/`window`: tooltip grafik, tooltip sidebar, `scroll`, `beforeunload` (dua kali). Tidak pernah dilepas.
- `createElement`: shade, toast, tooltip, area cetak, script runtime.
- `document.body` menyimpan state UI (`open`, `mini`, `data-app-theme`).

## 7. Perilaku yang terkonfirmasi di browser
Diuji dengan Chromium headless (Vite dev, lucide dan jsPDF disajikan lokal, font diblokir). Kesepuluh halaman terbuka tanpa error JavaScript.

| Perilaku | Bukti |
|---|---|
| Sidebar React ditimpa | `#side` berisi 11 tombol (10 menu + tombol ciutkan milik prototype) |
| Dashboard tidak ikut berubah | Tambah pemasukan Rp1.000.000: Dashboard tetap Rp45.600.000, perhitungan dari `tx` menjadi Rp46.600.000 |
| Data hilang saat reload | 172 transaksi kembali ke 171 |
| Nama bisnis tidak tersebar | Setelah disimpan "Toko Baru", sidebar tetap "Kedai Rasa Nusantara" |
| Pratinjau kondisi bocor antar halaman | "Error" dipilih di Dashboard ikut tampil di Transaksi |
| Unduh PDF berjalan | `laporan-laba-rugi.pdf` |
| Persistensi | Hanya kunci `copilot-chats` |

## 8. Duplikasi business logic dan data
| Hal | Lokasi |
|---|---|
| HPP: `cost/why/hpp/miss` vs `calcIngredientCost/...` | prototype vs `financeCalc.js` |
| `agg`, `chg`, `meta` vs `aggregateTransactions`, `chg`, `metaTx` | idem |
| `rp pct esc q_ day tgl` | prototype vs `formatters.js`; `rp` dan `pct` dideklarasikan terpisah dari salinan utils |
| Data menu: `menu` (Dashboard) vs `M` (Menu/Food Cost) | Nama berbeda: "Ayam Bakar Madu"/"Nasi Ayam Bakar", "Soto Betawi"/"Mie Goreng" |
| Ringkasan: `P`, `X`, `cat`, `ins`, `INSG` (angka jadi) vs hasil hitung `tx` | Cocok pada data awal, menyimpang setelah ada perubahan |
| Validasi nomor telepon dan aturan password | `SET`, `BP`, `AC` |
| Dialog konfirmasi | `ask`, `sure`, `confirm_`, 3 penjaga `go`, `removeLogo` |

Catatan: `missingRecipeNote` di utils mengembalikan teks cadangan bila tidak ada masalah, sedangkan `miss` mengembalikan string kosong. `metaTx` punya nilai default yang tidak ada di `meta`. Samakan lewat pengujian sebelum utils dipakai.

## 9. Masalah teknis menurut prioritas
**P0 — menghambat migrasi**
1. Dua pemilik DOM: React dan `innerHTML` menulis `#side`, `#bot`, `#main`. State `page` di React praktis tidak berpengaruh, dan bisa berbeda dari halaman asli saat penjaga navigasi menahan perpindahan (`window.page` selalu `undefined`).
2. Semua logika bergantung pada scope global dan handler inline.
3. Tidak ada pengujian; kesamaan perilaku tidak bisa dibuktikan otomatis.
4. `dist/` di ZIP berasal dari source lain (lihat bagian 10). Pastikan tidak ada versi source yang lebih baru sebelum refactor.

**P1**

5. Dashboard memakai angka tetap, bukan `tx`.
6. Transaksi, menu, resep, dan profil tidak persisten.
7. Logika ganda, dan utils yang ada tidak dipakai.
8. `Icon.jsx` menghasilkan `<i data-lucide>` yang **diganti** `lucide.createIcons()`; node milik React hilang dan akan bermasalah begitu komponen React benar-benar dipakai.

**P2**

9. Transaksi dan menu diidentifikasi lewat indeks array, bukan ID.
10. Tanggal dikunci (26 Des 2026) di banyak tempat; label tahun "2026" ditempel manual di tabel.
11. Kelas `.bot` dipakai untuk bottom nav dan gelembung chat (risiko tabrakan gaya).
12. `esc` hanya mengubah `<`. Uji sisipan `<img onerror>` pada deskripsi tidak tereksekusi, tetapi escaping ini rapuh; JSX akan menggantikannya.
13. Ketergantungan CDN tanpa SRI; eksekusi lewat script inline akan diblokir CSP ketat.
14. Data profil bisnis dan akun tidak dipakai halaman lain.

## 10. Baseline build
| Skenario | Hasil |
|---|---|
| `node_modules` bawaan ZIP, di Linux | **Gagal**: `vite: Permission denied`; binary rollup/esbuild hanya untuk Windows (masalah lingkungan) |
| Salinan bersih dari Git, `npm ci && npm run build` (Node 22.24, npm 10.9) | **Berhasil**: 35 modul; JS 345,23 kB (gzip 109,05), CSS 24,59 kB (gzip 6,23); `npm audit` 0 kerentanan |

Versi terpasang: react/react-dom 19.3.1, vite 6.4.6, @vitejs/plugin-react 4.7.0.

`dist/` di ZIP berisi JS ±686 kB dengan jsPDF dan html2canvas ter-bundle, tanpa `window.go` maupun `PROTOTYPE`, dan `index.html`-nya berbeda. `package.json` tidak mencantumkan jsPDF. Jadi `dist/` bukan hasil source saat ini. `dist/` diabaikan Git dan tidak saya timpa.
