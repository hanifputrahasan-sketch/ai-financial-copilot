import { useEffect, useState } from 'react';

const EMPTY = {
  t: 'Pemasukan',
  n: '',
  d: '2026-12-26T12:00',
  k: '',
  s: '',
  m: 'Tunai',
  c: '',
};

export function TransactionModal({ open, initialValues, isEdit, onClose, onSave, onToast }) {
  const [form, setForm] = useState(EMPTY);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) {
      setForm({ ...EMPTY, ...(initialValues || {}) });
      setErr('');
    }
  }, [open, initialValues]);

  if (!open) return null;

  const submit = (e) => {
    e.preventDefault();
    const num = Number(form.n);
    if (!(num > 0) || !form.d || !form.k || !String(form.s || '').trim()) {
      setErr('Isi nominal lebih dari nol, tanggal, kategori, dan deskripsi.');
      onToast?.('Gagal menyimpan. Periksa isian.');
      return;
    }
    onSave(form);
    setErr('');
  };

  return (
    <dialog open aria-label={isEdit ? 'Edit transaksi' : 'Tambah transaksi'}>
      <form onSubmit={submit} noValidate>
        <h2>{isEdit ? 'Edit transaksi' : 'Tambah transaksi'}</h2>
        <label>
          Jenis *
          <select value={form.t} onChange={(e) => setForm({ ...form, t: e.target.value })}>
            <option>Pemasukan</option>
            <option>Pengeluaran</option>
          </select>
        </label>
        <label>
          Nominal (Rp) *
          <input type="number" min="1" inputMode="numeric" value={form.n} onChange={(e) => setForm({ ...form, n: e.target.value })} />
        </label>
        <label>
          Tanggal dan waktu *
          <input type="datetime-local" value={form.d} onChange={(e) => setForm({ ...form, d: e.target.value })} />
        </label>
        <label>
          Kategori *
          <select value={form.k} onChange={(e) => setForm({ ...form, k: e.target.value })}>
            <option value="">Pilih kategori</option>
            <option>Penjualan</option>
            <option>Bahan baku</option>
            <option>Gaji karyawan</option>
            <option>Sewa tempat</option>
            <option>Listrik, air, gas</option>
            <option>Kemasan</option>
            <option>Lainnya</option>
          </select>
        </label>
        <label>
          Deskripsi *
          <input value={form.s} onChange={(e) => setForm({ ...form, s: e.target.value })} />
        </label>
        <label>
          Metode pembayaran
          <select value={form.m} onChange={(e) => setForm({ ...form, m: e.target.value })}>
            <option>Tunai</option>
            <option>QRIS</option>
            <option>Transfer</option>
          </select>
        </label>
        <label>
          Catatan (opsional)
          <textarea rows="2" value={form.c} onChange={(e) => setForm({ ...form, c: e.target.value })} />
        </label>
        {err && <p className="down" role="alert">{err}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose}>Batal</button>
          <button type="submit" className="pri">Simpan</button>
        </div>
      </form>
    </dialog>
  );
}
