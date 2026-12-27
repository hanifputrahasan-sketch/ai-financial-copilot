import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { EXPENSE_CATEGORIES } from '../services/mockDataService';
import { metaTx } from '../utils/financeCalc';
import { esc, rp } from '../utils/formatters';

const DEFAULT_FILTER = { j: 'Semua', from: '2026-12-01', to: '2026-12-31', k: '', m: '', q: '' };

export function TransactionsPage({
  stateView,
  setStateView,
  transactions,
  onOpenForm,
  onOpenScan,
  onOpenAiInput,
  onOpenDetail,
  onEditTx,
  onDeleteTx,
}) {
  const [filter, setFilter] = useState(DEFAULT_FILTER);
  const [pg, setPg] = useState(1);

  const filteredBase = useMemo(() => {
    return transactions
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => {
        const [k, m] = metaTx(t);
        const d = t[5].slice(0, 10);
        return (
          (!filter.from || d >= filter.from) &&
          (!filter.to || d <= filter.to) &&
          (!filter.k || k === filter.k) &&
          (!filter.m || m === filter.m) &&
          t[0].toLowerCase().includes(filter.q.toLowerCase())
        );
      });
  }, [transactions, filter]);

  const incomeSum = filteredBase.reduce((a, { t }) => a + (t[2] > 0 ? Math.abs(t[2]) : 0), 0);
  const expenseSum = filteredBase.reduce((a, { t }) => a + (t[2] < 0 ? Math.abs(t[2]) : 0), 0);

  const rows = useMemo(() => {
    return filteredBase
      .filter(({ t }) => filter.j === 'Semua' || (filter.j === 'Pemasukan') === (t[2] > 0))
      .sort((a, b) => b.t[5].localeCompare(a.t[5]));
  }, [filteredBase, filter.j]);

  const totalPages = Math.max(1, Math.ceil(rows.length / 10));
  const safePage = Math.min(pg, totalPages);
  const pageRows = rows.slice(safePage * 10 - 10, safePage * 10);

  return (
    <>
      <header>
        <button type="button" className="burger" aria-label="Buka menu" onClick={() => document.body.classList.toggle('open')}>
          <Icon name="menu" />
        </button>
        <div className="title">
          <h1>Transaksi</h1>
          <small>Kelola dan pantau seluruh pemasukan serta pengeluaran bisnismu.</small>
        </div>
        <button type="button" onClick={onOpenAiInput}><Icon name="sparkles" />Input dengan AI</button>
        <button type="button" onClick={onOpenScan}><Icon name="scan-line" />Scan Struk</button>
        <button type="button" className="pri" onClick={() => onOpenForm({})}><Icon name="plus" />Tambah Transaksi</button>
      </header>

      <div className="row" style={{ marginTop: 12 }}>
        <span className="sim">Data simulasi</span>
        <select aria-label="Pratinjau kondisi tampilan" value={stateView} onChange={(e) => setStateView(e.target.value)}>
          {['Normal', 'Memuat', 'Kosong', 'Error'].map((k) => (
            <option key={k} value={k}>Tampilan: {k}</option>
          ))}
        </select>
      </div>

      {stateView === 'Memuat' && (<><p className="mu">Memuat transaksi…</p><div className="sk" /><div className="sk" /></>)}
      {stateView === 'Kosong' && (<section className="state"><h2>Belum ada transaksi</h2><p>Catat transaksi pertama Anda.</p><button type="button" className="pri" onClick={() => onOpenForm({})}>Catat transaksi</button></section>)}
      {stateView === 'Error' && (<section className="state"><h2>Transaksi gagal dimuat</h2><p>Periksa koneksi internet Anda.</p><button type="button" onClick={() => setStateView('Normal')}>Coba lagi</button></section>)}

      {stateView === 'Normal' && (
        <>
          <div className="stats">
            <div className="box"><small>Total pemasukan</small><b className="up">{rp(incomeSum)}</b></div>
            <div className="box"><small>Total pengeluaran</small><b className="down">{rp(expenseSum)}</b></div>
            <div className="box"><small>Selisih</small><b>{rp(incomeSum - expenseSum)}</b></div>
            <div className="box"><small>Jumlah transaksi</small><b>{filteredBase.length}</b></div>
          </div>

          <section>
            <div className="seg">
              {['Semua', 'Pemasukan', 'Pengeluaran'].map((j) => (
                <button key={j} type="button" aria-pressed={filter.j === j} onClick={() => { setFilter({ ...filter, j }); setPg(1); }}>{j}</button>
              ))}
            </div>

            <div className="filt">
              <label>Cari deskripsi<input type="search" value={filter.q} onChange={(e) => { setFilter({ ...filter, q: e.target.value }); setPg(1); }} /></label>
              <label>Dari<input type="date" value={filter.from} onChange={(e) => { setFilter({ ...filter, from: e.target.value }); setPg(1); }} /></label>
              <label>Sampai<input type="date" value={filter.to} onChange={(e) => { setFilter({ ...filter, to: e.target.value }); setPg(1); }} /></label>
              <label>
                Kategori
                <select value={filter.k} onChange={(e) => { setFilter({ ...filter, k: e.target.value }); setPg(1); }}>
                  <option value="">Semua</option>
                  {['Penjualan', ...EXPENSE_CATEGORIES.map((c) => c[0])].map((v) => <option key={v}>{v}</option>)}
                </select>
              </label>
              <label>
                Metode pembayaran
                <select value={filter.m} onChange={(e) => { setFilter({ ...filter, m: e.target.value }); setPg(1); }}>
                  <option value="">Semua</option>
                  {['Tunai', 'QRIS', 'Transfer'].map((v) => <option key={v}>{v}</option>)}
                </select>
              </label>
            </div>

            {rows.length ? (
              <>
                <table className="tt">
                  <thead>
                    <tr>
                      {['No', 'Tanggal', 'Deskripsi', 'Kategori', 'Jenis', 'Metode', 'Nominal', 'Sumber', 'Aksi'].map((h) => (
                        <th key={h} className={h === 'Nominal' ? 'num' : ''}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map(({ t, i }, r) => {
                      const [k, m, src] = metaTx(t);
                      const cls = t[2] > 0 ? 'up' : 'down';
                      return (
                        <tr key={i}>
                          <td className="no">{safePage * 10 - 9 + r}</td>
                          <td>{t[3]} 2026</td>
                          <td>{esc(t[0])}</td>
                          <td>{k}</td>
                          <td className={cls}>{t[2] > 0 ? '↓ Pemasukan' : '↑ Pengeluaran'}</td>
                          <td>{m}</td>
                          <td className={`num ${cls}`}>{t[2] > 0 ? '+' : ''}{rp(t[2])}</td>
                          <td>{src}</td>
                          <td className="acts">
                            <button type="button" aria-label="Detail" title="Detail" onClick={() => onOpenDetail(i)}><Icon name="eye" /></button>{' '}
                            <button type="button" aria-label="Edit" title="Edit" onClick={() => onEditTx(i)}><Icon name="pencil" /></button>{' '}
                            <button type="button" aria-label="Hapus" title="Hapus" onClick={() => onDeleteTx(i)}><Icon name="trash-2" /></button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
                  <small>{safePage * 10 - 9}–{Math.min(safePage * 10, rows.length)} dari {rows.length} transaksi</small>
                  <div className="row">
                    <button type="button" disabled={safePage === 1} onClick={() => setPg((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                    <span>{safePage} / {totalPages}</span>
                    <button type="button" disabled={safePage === totalPages} onClick={() => setPg((p) => Math.min(totalPages, p + 1))}>Berikutnya</button>
                  </div>
                </div>
              </>
            ) : (
              <div className="state">
                <h2>Tidak ada transaksi yang cocok</h2>
                <button type="button" onClick={() => { setFilter(DEFAULT_FILTER); setPg(1); }}>Hapus semua filter</button>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
