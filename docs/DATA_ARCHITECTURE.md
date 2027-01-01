# Arsitektur Data (Fase 1.2.3)

## Kondisi sebelumnya
Data dibuat di dalam prototype: `tx` (array posisi), `M`, `I`, `SOLD` (berkunci nama menu), profil di dalam IIFE. Diubah langsung dengan `push`/`splice`, hilang saat refresh, identitas memakai indeks array. Hanya riwayat chat yang disimpan.

## Alur sekarang
```
prototype ──window.appData──► legacy/dataAdapter ──► store/dataStore ──► repositories ──► database ──► storage adapter
   ▲                                  (proyeksi)          │
   └──────────── hydrate() ◄──────────────────────────────┘
React (StorageNotice) ── useData(selector) ──► store
```
Array `tx`, `M`, `I` di prototype hanyalah proyeksi yang diisi ulang setelah tiap perubahan. Sumber kebenaran ada di penyimpanan.

## Model
- Transaksi: `{id, date, type, category, method, source, amount, description, note, items:[{menuId, qty, price}]}`
- Menu: `{id, name, category, price, description, active, image, recipe:[{ingredientId, qty, unit}], priceHistory:[{date, from, to}], demoSold, deleted?}`
- Bahan: `{id, name, category, unit, lastPurchase:{price, qty, date}, deleted?}`
- Profil: `{id:"business", name, type, otherType, address, phone, logo, currency, timezone}`

Nilai `category` tetap berbahasa Indonesia ("Penjualan", "Bahan baku") karena domain layer memakainya. `items` sudah divalidasi tetapi belum diisi UI. Saldo awal belum ada (menunggu keputusan Fase 1.2.4).

## Penyimpanan
| Kunci | Isi |
|---|---|
| `aifc:db` | satu dokumen `{schemaVersion, transactions, menus, ingredients, business}` |
| `aifc:chats` | riwayat Co-Pilot (disalin sekali dari `copilot-chats`, kunci lama dibiarkan) |
| `aifc:db:backup-migration`, `aifc:db:backup-reset`, `aifc:chats:backup` | cadangan |

Satu dokumen membuat setiap penulisan atomik. Tiap operasi membaca ulang penyimpanan sebelum menulis.

## Multi-tab
`localStorage` tidak punya transaksi antar-tab: baca-ubah-tulis dari dua tab yang bersamaan bisa saling menimpa (terbukti: 40 dari 80 tulisan hilang pada uji serentak). Mitigasi:
- **Satu penulis** (`store/writerLock.js`, Web Locks). Tab yang difokuskan atau diklik mengambil hak tulis; tab lain ditolak dengan pesan.
- **Cek konflik**: form menyimpan cap rekaman saat dibuka; bila sudah berubah, simpan ditolak.

Batasan: tanpa Web Locks (browser lama atau alamat non-secure seperti `http://192.168.x.x`) perlindungan satu penulis tidak aktif. Riwayat chat tidak dilindungi (tulisan terakhir menang). Jaminan penuh butuh IndexedDB atau server.

## Migrasi
`SCHEMA_VERSION = 1`. Belum ada migrasi data karena ini skema pertama yang disimpan. Untuk perubahan berikutnya: naikkan versi dan tambahkan `MIGRATIONS[versiLama]`. Data dicadangkan sebelum ditimpa.

Data rusak, versi lebih baru, migrasi gagal, atau storage diblokir: aplikasi berjalan di memori dengan data demo, menampilkan peringatan, dan tidak menimpa data tersimpan.

## Pemeriksaan saat membaca
Ditolak (mode memori, tidak ditimpa): bentuk atau tipe salah, ID ganda, resep atau item yang merujuk ID tidak ada, gambar yang bukan data URL. Migrasi yang menghilangkan rekaman dibatalkan.

## Kategori menurut jenis
Daftarnya di `domain/transaction.js` (`CATEGORIES`). Form hanya menawarkan kategori yang sesuai, dan repository menolak pasangan yang salah saat rekaman dibuat atau jenis/kategorinya diubah. Data lama yang tidak cocok tetap terbaca.

## Relasi saat dihapus
Menu dan bahan dihapus secara lunak (`deleted: true`), sehingga resep tetap bisa menyebut bahan yang sudah dihapus. Transaksi dihapus permanen.

## Reset data demo
Buka aplikasi dengan `?reset-demo`, lalu konfirmasi. Data lama disalin ke kunci cadangan (belum ada UI untuk memulihkannya).
