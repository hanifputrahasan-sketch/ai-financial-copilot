# Inventaris Fitur

Semua fitur berada di `src/services/prototypeSource.js` dan **100% bergantung pada prototype lama**. File `components/*Page.jsx` belum berisi implementasi. Nomor = indeks halaman.

## 0. Dashboard — `dash, chart, work, fin, kpiInfo`
- **Tampilan:** 4 kartu ringkasan, penasihat AI, grafik arus/laba, panel Transaksi/Menu/Pengeluaran, kotak perintah, aksi cepat.
- **Interaksi berjalan:** ganti periode, mode grafik, detail titik grafik, detail KPI, tandai insight dibaca, buka form/scan/AI, pratinjau Normal/Memuat/Kosong/Error.
- **Logika:** pemilihan data dan penggambaran SVG; angka ringkasan tidak dihitung.
- **Data dummy:** `P, X, cat, ins, menu`, 5 transaksi pertama `tx`.
- **Simulasi/belum ada:** rentang Kustom tanpa angka; "Sebagian sudah dibaca" hanya sesi.

## 1. Transaksi — `txPage, drawList, openForm, detail, editTx, ask, aiInput, scan`
- **Tampilan:** statistik, filter, tabel berhalaman (10 baris), form, detail, konfirmasi hapus.
- **Berjalan:** tambah, edit, hapus, cari, filter tanggal/kategori/metode/jenis, paginasi.
- **Logika:** total pemasukan/pengeluaran/selisih, validasi form.
- **Data dummy:** `tx` (171 baris: Des 1–26 dan Nov).
- **Simulasi:** Input AI hanya mengenali 2 kalimat (`CMD`); Scan struk selalu menampilkan hasil contoh. Tidak persisten.

## 2. Manajemen Menu — `menuPage, drawM, menuForm, drawI, ingForm, recipes, recForm`
- **Tampilan:** tab Daftar Menu, Bahan Baku, Resep.
- **Berjalan:** CRUD menu, bahan, resep; unggah foto (data URL); filter dan urut; riwayat harga jual.
- **Logika:** konversi satuan, biaya bahan, HPP, alasan data belum lengkap.
- **Data dummy:** `I` (12 bahan), `M` (6 menu), gambar SVG buatan `art()`.
- **Catatan:** tidak persisten; menu baru juga didorong ke array `menu` Dashboard, tetapi edit/hapus tidak disinkronkan.

## 3. Analisis Food Cost — `fcPage, drawF, fcDetail`
- **Tampilan:** statistik, 3 grafik batang, insight, tabel menu, detail komposisi biaya.
- **Berjalan:** periode, kategori, cari, status, urut, ambang terkendali/tinggi (35/45).
- **Logika:** food cost, margin, status, total estimasi HPP, kontributor terbesar.
- **Data dummy:** `M, I`, porsi terjual `SOLD`.
- **Simulasi:** "Insight AI" berbasis aturan; porsi terjual tidak berasal dari transaksi.

## 4. Laporan Keuangan — `lapPage, drawL, table, drill, preview_, savePdf`
- **Tampilan:** KPI, tab Laba Rugi/Arus Kas/Pengeluaran, grafik, tabel, perbandingan periode.
- **Berjalan:** periode dan rentang kustom (1 Nov–26 Des), asumsi HPP, drill-down, filter, pindah ke Transaksi, unduh PDF, cetak.
- **Logika:** `agg, range, buckets, cats, chg` (paling matang, dihitung dari `tx`).
- **Data dummy:** `tx`.
- **Simulasi:** "Terakhir diperbarui" tetap; insight berbasis aturan.

## 5. AI Co-Pilot — `cpPage, cpSend, answer, facts, history_`
- **Tampilan:** chat, pertanyaan cepat, riwayat, panel konteks/insight.
- **Berjalan:** kirim pesan, percakapan baru, hapus riwayat (localStorage).
- **Logika:** `facts()` menghitung dari `tx` dan `M`.
- **Data dummy:** 4 percakapan awal, periode tetap.
- **Simulasi:** tidak ada model AI; hanya 12 pertanyaan contoh (+1 variasi); lampiran belum ada.

## 6. Insight & Notifikasi — `inPage, drawN, inOpen, ntOpen`
- **Tampilan:** ringkasan, tab Insight/Notifikasi, filter, detail dengan grafik.
- **Berjalan:** dibaca/belum, arsip/pulihkan, tandai semua, filter, badge sidebar, pengaturan jenis notifikasi.
- **Logika:** filter dan urut prioritas saja.
- **Data dummy:** `INSG` (6), `NT` (5), angka sudah jadi.
- **Simulasi:** tidak ada insight yang dibangkitkan dari data.

## 7. Pengaturan — `SET`
- **Tampilan:** Umum, Preferensi Tampilan, Notifikasi, Keamanan.
- **Berjalan:** tema terang/gelap, simpan/reset sesi, penjaga perubahan, validasi password.
- **Logika:** pemetaan toggle ke `NSET`.
- **Data dummy:** `DEF`.
- **Simulasi:** simpan dan ubah password palsu; format tanggal/zona waktu belum diterapkan; email belum ada.

## 8. Profil Bisnis — `BP`
- **Tampilan:** kartu identitas, form informasi dan preferensi.
- **Berjalan:** edit, validasi nomor, logo (PNG/JPG/WebP ≤2 MB), batal, penjaga perubahan.
- **Data dummy:** `DEMO`.
- **Simulasi:** simpan hanya sesi; belum memengaruhi halaman lain.

## 9. Akun Saya — `AC`
- **Tampilan:** foto, informasi pribadi, keamanan, sesi.
- **Berjalan:** edit, validasi, unggah/hapus foto, penjaga perubahan.
- **Data dummy:** "Sari Wulandari".
- **Simulasi:** simpan dan password palsu; tidak ada autentikasi. Password tidak disimpan.

## Peta ketergantungan antarfitur
```
                 tx (Transaksi) ──► Laporan ──(toTx: F, pg)──► Transaksi
                   │      └───────► AI Co-Pilot (facts)
                   └─ 5 baris ────► Dashboard ◄── P, X, cat, ins (tetap)
I + M (Menu) ──► Food Cost ──(calc, K.lo)──► AI Co-Pilot
                     └──(mt, go)──► Menu
menu (mock terpisah) ──► Dashboard ◄── push saat tambah menu
Insight ◄──read[]──► Dashboard
Pengaturan ──NSET──► Notifikasi
Profil Bisnis, Akun Saya: berdiri sendiri
Bersama: drawer, dialog cf, toast, rp, pct, esc, state, render, go
```
