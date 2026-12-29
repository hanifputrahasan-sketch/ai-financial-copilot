# Roadmap Refactoring

**Status:** tahap 3 (shell React) selesai. Tahap 0 sebagian (screenshot acuan dibuat saat verifikasi, belum disimpan di repo). Tahap 1–2 (uji logika dan lapisan data) belum, dan sebaiknya selesai sebelum tahap 4.

## Prinsip
- Satu halaman per langkah; tampilan, kelas CSS, dan perilaku tetap sama.
- `prototypeSource.js` dan `prototypeRuntime.js` tidak dihapus.
- Tanpa dependensi baru tanpa persetujuan. Cukup React, Context + `useReducer`, dan `node:test`.
- Bug yang sudah ada dipertahankan saat migrasi; perbaikannya diputuskan terpisah.

## Struktur yang direkomendasikan
```
src/
  app/          App.jsx, routes.js (indeks halaman), LegacyHost.jsx
  features/
    dashboard/ transactions/ menu/ food-cost/ reports/
    copilot/ insights/ settings/ business-profile/ account/
      XxxPage.jsx, components/, useXxx.js
  components/   ui bersama: Icon, Drawer, ConfirmDialog, Toast, PageHeader, StateView
  domain/       fungsi murni: finance, recipe, report, format
  data/
    seed/       data mock, nilai identik
    repositories/  transactionRepo, menuRepo, chatRepo, profileRepo (API async)
    storage/    localStorageAdapter.js  (kelak: apiAdapter.js)
  store/        context + reducer
  services/     prototypeSource.js, prototypeRuntime.js (tetap di tempat)
```
Aliran: `UI → hook → store → repository → adapter`; `domain/` tidak mengenal React maupun DOM. Repository dibuat async sejak awal agar penggantian ke API tidak mengubah UI.

## Strategi hidup berdampingan
1. React memegang navigasi. `LegacyHost` menyediakan `#main` hanya untuk halaman yang belum dimigrasi; halaman React dirender di wadah terpisah.
2. Data yang dipakai bersama (`tx`, `M`, `I`, `NSET`, `read`) punya **satu pemilik** pada satu waktu, diakses lewat jembatan eksplisit (misalnya `window.__legacy`).
3. Ini memerlukan **perubahan kecil dan terarah** pada `render()` di prototype serta runtime (tidak menulis `#side`/`#bot`/`#main` untuk halaman yang sudah pindah). Perlu persetujuan Anda.

## Tahapan
| Tahap | Isi | Bergantung pada | Selesai bila |
|---|---|---|---|
| 0 | Konfirmasi source terbaru; screenshot acuan 10 halaman (desktop/mobile, terang/gelap); daftar uji manual | — | Acuan tersimpan |
| 1 | Uji karakterisasi HPP, agregasi, format (`node:test`); samakan utils dengan prototype, pindahkan ke `domain/` | 0 | Angka identik |
| 2 | Salin data mock ke `data/seed`; repository dan adapter | 1 | Nilai identik, belum mengubah UI |
| 3 | Shell: `Icon` berbasis SVG React, Navigation React jadi pemilik tunggal, `LegacyHost`, Toast/Drawer/Confirm | 0 | Sidebar identik, badge dan tooltip berjalan |
| 4 | Akun Saya (pilot, paling terisolasi) | 3 | Penjaga perubahan dan `beforeunload` setara |
| 5 | Profil Bisnis | 4 | Sama |
| 6 | Pengaturan; `NSET` ke store | 5 | Tema dan notifikasi setara |
| 7 | Insight & Notifikasi; `read` ke store | 6 | Badge dan sinkron Dashboard setara |
| 8 | Transaksi dan form (`tx` pindah ke store, tambah ID stabil) | 2, 3 | CRUD, filter, AI, scan setara; halaman legacy membaca dari store |
| 9 | Manajemen Menu (`M`, `I`) | 8 | CRUD dan HPP setara |
| 10 | Food Cost (`K.lo`, `SOLD`) | 9 | Angka setara |
| 11 | Laporan Keuangan dan PDF | 8 | Angka dan PDF setara |
| 12 | Dashboard | 7, 8, 9 | Tampilan setara |
| 13 | AI Co-Pilot (pertahankan kunci `copilot-chats`) | 8, 10 | Riwayat lama terbaca |
| 14 | Nonaktifkan mount legacy (file tetap ada) | 4–13 | Build dan uji lolos |

Urutan 9 → 8 → 7 pada halaman pengaturan mengikuti lapisan pembungkus `go` dari luar ke dalam.

## Risiko
| Risiko | Mitigasi |
|---|---|
| Dua salinan data menyimpang | Satu pemilik per data, pindah sekaligus dengan jembatan |
| `lucide.createIcons()` mengubah node React | Tahap 3 lebih dulu |
| CSS bergantung pada ID dan struktur DOM | Pertahankan ID, kelas, urutan elemen |
| StrictMode menjalankan effect dua kali | Effect idempoten dengan cleanup |
| Listener global menumpuk | Pindah ke effect dengan cleanup saat fiturnya migrasi |

## Keputusan yang menunggu Anda
1. Apakah ada source lain yang menghasilkan `dist/`?
2. Boleh mengubah kecil `render()` dan runtime untuk hidup berdampingan?
3. Dashboard tetap angka tetap, atau kelak dihitung dari `tx`? (mengubah business logic)
4. Persistensi transaksi/menu ke localStorage, kapan? (perubahan perilaku)
5. lucide/jsPDF tetap dari CDN, atau dipasang lewat npm? (dependensi baru)
