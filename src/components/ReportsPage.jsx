import { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Icon } from './Icon';
import { aggregateTransactions, chg, metaTx } from '../utils/financeCalc';
import { day, esc, nil, pct, rp, tgl } from '../utils/formatters';

const PERIOD_RANGES = {
  'Hari Ini': ['2026-12-26', '2026-12-26', '2026-12-25', '2026-12-25'],
  '7 Hari Terakhir': ['2026-12-20', '2026-12-26', '2026-12-13', '2026-12-19'],
  'Bulan Ini': ['2026-12-01', '2026-12-26', '2026-11-01', '2026-11-26'],
  'Bulan Lalu': ['2026-11-01', '2026-11-30', '2026-10-01', '2026-10-31'],
  'Rentang Kustom': null,
};

export function ReportsPage({ transactions, stateView, setStateView, onToast }) {
  const [tab, setTab] = useState('Laba Rugi');
  const [per, setPer] = useState('Bulan Ini');
  const [aDate, setADate] = useState('2026-12-01');
  const [bDate, setBDate] = useState('2026-12-26');
  const [assumeHpp, setAssumeHpp] = useState(true);

  const reportData = useMemo(() => {
    const [a, b, c, d] = PERIOD_RANGES[per] || (() => {
      const n = (Date.parse(bDate) - Date.parse(aDate)) / 864e5 + 1;
      return [aDate, bDate, day(aDate, -n), day(aDate, -1)];
    })();
    const between = (start, end) =>
      transactions
        .map((t, i) => ({ i, t, d: t[5].slice(0, 10), v: t[2], k: metaTx(t)[0], m: metaTx(t)[1] }))
        .filter((x) => x.d >= start && x.d <= end);
    const rows = between(a, b);
    const prev = c >= '2026-11-01' ? between(c, d) : [];
    return { a, b, c, d, rows, A: aggregateTransactions(rows, assumeHpp), B: prev.length ? aggregateTransactions(prev, assumeHpp) : null };
  }, [transactions, per, aDate, bDate, assumeHpp]);

  const exportPdf = () => {
    const { a, b, A } = reportData;
    const doc = new jsPDF();
    doc.setFontSize(14);
    doc.text(`Laporan ${tab} - Kedai Rasa Nusantara`, 16, 20);
    doc.setFontSize(11);
    const lines = [
      ['Periode', `${tgl(a)} - ${tgl(b)}`],
      ['Pendapatan', nil(A.inc)],
      ['Pengeluaran', nil(A.out)],
      ['Laba Bersih (estimasi)', nil(A.net)],
      ['Arus Kas Bersih', rp(A.cash)],
    ];
    lines.forEach(([k, v], idx) => {
      doc.text(k, 16, 36 + idx * 8);
      doc.text(String(v).replace(/−/g, '-'), 194, 36 + idx * 8, { align: 'right' });
    });
    doc.save(`laporan-${tab.toLowerCase().replace(/\s+/g, '-')}.pdf`);
    onToast?.('PDF berhasil diunduh.');
  };

  const metrics = [
    ['inc', 'Total Pendapatan', 1],
    ['out', 'Total Pengeluaran', -1],
    ['net', 'Laba Bersih', 1],
    ['cash', 'Arus Kas Bersih', 1],
  ];

  return (
    <>
      <header>
        <button type="button" className="burger" aria-label="Buka menu" onClick={() => document.body.classList.toggle('open')}><Icon name="menu" /></button>
        <div className="title">
          <h1>Laporan Keuangan</h1>
          <small>Pantau pendapatan, pengeluaran, dan keuntungan bisnis Anda melalui laporan keuangan yang mudah dipahami.</small>
        </div>
        <button type="button" onClick={() => window.print()}><Icon name="printer" />Cetak</button>
        <button type="button" className="pri" onClick={exportPdf}><Icon name="download" />Unduh PDF</button>
      </header>

      <div className="tools">
        <div className="row">
          <select aria-label="Periode laporan" value={per} onChange={(e) => setPer(e.target.value)}>
            {Object.keys(PERIOD_RANGES).map((k) => <option key={k}>{k}</option>)}
          </select>
          {per === 'Rentang Kustom' && (
            <>
              <input type="date" value={aDate} onChange={(e) => setADate(e.target.value)} />
              <input type="date" value={bDate} onChange={(e) => setBDate(e.target.value)} />
            </>
          )}
        </div>
        <select aria-label="Pratinjau kondisi tampilan" value={stateView} onChange={(e) => setStateView(e.target.value)}>
          {['Normal', 'Memuat', 'Kosong', 'Error'].map((k) => <option key={k} value={k}>Tampilan: {k}</option>)}
        </select>
      </div>

      <div className="stats">
        {metrics.map(([key, label, good]) => {
          const val = reportData.A[key];
          const prev = reportData.B?.[key];
          const d = chg(val, prev);
          return (
            <div className="box" key={key}>
              <small>{label}</small>
              <b>{nil(val)}</b>
              <small className={d == null ? '' : d * good > 0 ? 'up' : d ? 'down' : ''}>
                {d == null ? 'Perbandingan belum tersedia' : `${d > 0 ? '▲ naik' : '▼ turun'} ${pct(Math.abs(d))}`}
              </small>
            </div>
          );
        })}
      </div>

      <div className="seg tabs">
        {['Laba Rugi', 'Arus Kas', 'Pengeluaran'].map((t) => (
          <button key={t} type="button" aria-pressed={t === tab} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>

      <section style={{ marginBottom: 16 }}>
        <div className="head">
          <h2>Ringkasan {tab}</h2>
          {tab === 'Laba Rugi' && (
            <label style={{ margin: 0, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={assumeHpp} onChange={(e) => setAssumeHpp(e.target.checked)} />
              Asumsi HPP
            </label>
          )}
        </div>
        <div className="row2"><span>Pendapatan</span><b>{nil(reportData.A.inc)}</b></div>
        <div className="row2"><span>HPP (estimasi)</span><b>{nil(reportData.A.hpp)}</b></div>
        <div className="row2 tot"><span>Laba Kotor</span><b>{nil(reportData.A.gross)}</b></div>
        <div className="row2"><span>Beban Operasional</span><b>{nil(reportData.A.opex)}</b></div>
        <div className="row2 tot"><span>Laba Bersih</span><b>{nil(reportData.A.net)}</b></div>
      </section>

      <section id="lt">
        <div className="head"><h2>Rincian transaksi</h2><small>{reportData.rows.length} transaksi</small></div>
        <table>
          <thead><tr><th>Tanggal</th><th>Keterangan</th><th>Kategori</th><th>Nominal</th></tr></thead>
          <tbody>
            {reportData.rows.slice(0, 15).map((x) => (
              <tr key={x.i}>
                <td>{tgl(x.d)}</td>
                <td data-l="Keterangan">{esc(x.t[0])}</td>
                <td data-l="Kategori">{x.k}</td>
                <td data-l="Nominal" className={x.v > 0 ? 'up' : 'down'}>{x.v > 0 ? '+' : ''}{rp(x.v)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
