// Aturan bentuk data. Tidak lebih ketat daripada form yang ada. Mengembalikan daftar masalah.
import { UNITS } from "../domain/recipe.js";

const text = (v) => typeof v === "string" && v.trim().length > 0;
const positive = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
const strings = (...values) => values.every((v) => typeof v === "string");
// Dipasang langsung ke <img src="...">, jadi hanya data URL gambar tanpa tanda kutip.
const image = (v) => v === "" || (typeof v === "string" && v.startsWith("data:image/") && !v.includes('"'));
const list = (checks) => checks.filter(([ok]) => !ok).map(([, message]) => message);

export const validateTransaction = (t) =>
  list([
    [/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(t.date) && !Number.isNaN(Date.parse(t.date)), "Tanggal tidak valid."],
    [t.type === "income" || t.type === "expense", "Jenis transaksi tidak valid."],
    [positive(t.amount), "Nominal harus lebih dari nol."],
    [text(t.category), "Kategori wajib diisi."],
    [text(t.description), "Deskripsi wajib diisi."],
    [text(t.method), "Metode pembayaran wajib diisi."],
    [
      Array.isArray(t.items) &&
        t.items.every((i) => text(i?.menuId) && positive(i.qty) && (i.price === undefined || (Number.isFinite(i.price) && i.price >= 0))),
      "Item penjualan tidak valid.",
    ],
    [strings(t.source, t.note), "Sumber dan catatan harus berupa teks."],
  ]);

export const validateIngredient = (g) =>
  list([
    [text(g.name), "Nama bahan wajib diisi."],
    [UNITS.includes(g.unit), "Satuan tidak dikenal."],
    [strings(g.category, g.lastPurchase?.date), "Kategori atau tanggal beli tidak valid."],
    [g.lastPurchase && (g.lastPurchase.price === null || positive(g.lastPurchase.price)), "Harga beli tidak valid."],
    [g.lastPurchase && (g.lastPurchase.qty === null || positive(g.lastPurchase.qty)), "Jumlah beli tidak valid."],
  ]);

export const validateMenu = (m) =>
  list([
    [text(m.name), "Nama menu wajib diisi."],
    [text(m.category), "Kategori menu wajib diisi."],
    [positive(m.price), "Harga jual harus lebih dari nol."],
    [
      Array.isArray(m.recipe) && m.recipe.every((l) => text(l.ingredientId) && positive(l.qty) && UNITS.includes(l.unit)),
      "Baris resep tidak valid.",
    ],
    [
      Array.isArray(m.priceHistory) && m.priceHistory.every((h) => text(h?.date) && positive(h.from) && positive(h.to)),
      "Riwayat harga tidak valid.",
    ],
    [strings(m.description) && typeof m.active === "boolean", "Deskripsi atau status menu tidak valid."],
    [image(m.image), "Gambar menu tidak valid."],
  ]);

export const validateBusiness = (b) =>
  list([
    [text(b.name), "Nama bisnis wajib diisi."],
    [text(b.type), "Jenis usaha wajib diisi."],
    [strings(b.otherType, b.address, b.phone, b.currency, b.timezone), "Data profil harus berupa teks."],
    [image(b.logo), "Logo tidak valid."],
  ]);
