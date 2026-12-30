// Runtime bridge for the extracted single-file prototype inside React + Vite.
let installed = false;

export function mountPrototypeRuntime(sourceJs) {
  if (installed) return;
  installed = true;

  const ensureEl = (id, tag, attrs = {}) => {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement(tag);
      el.id = id;
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      document.body.appendChild(el);
    }
    return el;
  };

  const dlg = ensureEl("dlg", "dialog");
  if (!dlg.innerHTML.trim()) {
    dlg.innerHTML = `<form id="f" novalidate><h2>Tambah transaksi</h2>
<label>Jenis *<select name="t"><option>Pemasukan</option><option>Pengeluaran</option></select></label>
<label>Nominal (Rp) *<input name="n" type="number" min="1" inputmode="numeric"></label>
<label>Tanggal dan waktu *<input name="d" type="datetime-local" value="2026-12-26T12:00"></label>
<label>Kategori *<select name="k"><option value="">Pilih kategori</option><option>Penjualan</option><option>Bahan baku</option><option>Gaji karyawan</option><option>Sewa tempat</option><option>Listrik, air, gas</option><option>Kemasan</option><option>Lainnya</option></select></label>
<label>Deskripsi *<input name="s"></label>
<label>Metode pembayaran<select name="m"><option>Tunai</option><option>QRIS</option><option>Transfer</option></select></label>
<label>Catatan (opsional)<textarea name="c" rows="2"></textarea></label>
<p class="down" id="err" role="alert"></p>
<div class="row" style="justify-content:flex-end"><button type="button" onclick="dlg.close()">Batal</button><button class="pri">Simpan</button></div></form>`;
  }
  ensureEl("cf", "dialog", { "aria-label": "Konfirmasi hapus" });
  ensureEl("dr", "dialog", { "aria-label": "Panel" });

  // Eksekusi non-strict di scope global agar perilaku identik dengan <script> HTML asli
  if (!document.getElementById("prototype-runtime-script")) {
    const script = document.createElement("script");
    script.id = "prototype-runtime-script";
    script.textContent = sourceJs;
    document.body.appendChild(script);
  }
}
