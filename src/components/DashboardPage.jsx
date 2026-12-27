import { useState } from 'react';
import { Icon } from './Icon';
import {
  BENCHMARK_SERIES,
  DASHBOARD_INSIGHTS,
  EXPENSE_CATEGORIES,
  PERIOD_SUMMARY,
} from '../services/mockDataService';
import { COMMAND_EXTRACTIONS, QUICK_ANSWERS } from '../services/copilotService';
import { metaTx } from '../utils/financeCalc';
import { esc, rp } from '../utils/formatters';

function Sparkline({ series, color }) {
  if (!series) {
    return (
      <div className="spark">
        <small>Tren muncul untuk periode lebih dari 1 hari</small>
      </div>
    );
  }
  const lo = Math.min(...series);
  const span = Math.max(...series) - lo || 1;
  const pts = series
    .map((v, k) => `${(k * 100) / (series.length - 1)},${31 - ((v - lo) / span) * 28}`)
    .join(' ');
  return (
    <svg className="spark" viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
      <polyline fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" points={pts} />
    </svg>
  );
}

export function DashboardPage({
  stateView,
  setStateView,
  transactions,
  menuSummary,
  onNavigate,
  onOpenForm,
  onOpenScan,
  onOpenMenuForm,
  onOpenAiDrawer,
  onRunCommand,
  onOpenTxDetail,
  onEditTx,
  onOpenMenuInfo,
}) {
  const [per, setPer] = useState('Bulan Ini');
  const [mode, setMode] = useState('Arus');
  const [tab, setTab] = useState('Transaksi');
  const [sort, setSort] = useState('margin');
  const [cmdText, setCmdText] = useState('');
  const [readIds, setReadIds] = useState([]);
  const [picked, setPicked] = useState(null);

  const d = PERIOD_SUMMARY[per];
  const bench = BENCHMARK_SERIES[per];
  const allChips = [...Object.keys(COMMAND_EXTRACTIONS), ...Object.keys(QUICK_ANSWERS)];

  const renderChart = () => {
    if (!d?.x) {
      return (
        <div className="state">
          Grafik butuh minimal 2 hari data.
          <br />
          <br />
          <button type="button" onClick={() => setPer('7 Hari')}>Lihat 7 hari</button>
        </div>
      );
    }
    const W = window.innerWidth < 600 ? 340 : 640;
    const H = 300;
    const L = 44;
    const p = bench.p;
    const two = mode === 'Arus';
    const top = two ? (per === '7 Hari' ? 2500 : per === 'Bulan Lalu' ? 15000 : 14000) : per === '7 Hari' ? 1200 : 5000;
    const min = two || per !== '7 Hari' ? 0 : -400;
    const y = (v) => 15 + ((top - v) / (top - min)) * 250;
    const s = (W - L) / d.x.length;
    const bw = Math.min(26, s / 3.2);
    const cx = (k) => L + k * s + s / 2;

    return (
      <>
        <svg className="plot" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`Grafik ${d.r}`}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const v = top * t;
            return (
              <g key={t}>
                <line x1={L} x2={W} y1={y(v)} y2={y(v)} stroke="#E5EAF0" />
                <text x="0" y={y(v) + 4} fontSize="11" fill="#667085">
                  {(v / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt
                </text>
              </g>
            );
          })}
          {d.x.map((x, k) => {
            const iVal = d.i[k];
            const eVal = d.e[k];
            const pVal = p[k];
            return (
              <g
                key={x}
                className="hit"
                tabIndex={0}
                aria-label={String(x)}
                onMouseEnter={() => setPicked(k)}
                onFocus={() => setPicked(k)}
                onClick={() => setPicked(k)}
              >
                <rect className="bg" x={L + k * s} y="8" width={s} height="264" rx="6" fill="transparent" />
                {two ? (
                  <>
                    <rect x={cx(k) - bw - 2} y={Math.min(y(iVal), y(0))} width={bw} height={Math.abs(y(iVal) - y(0))} rx="3" fill="#16B8C8" />
                    <rect x={cx(k) + 2} y={Math.min(y(eVal), y(0))} width={bw} height={Math.abs(y(eVal) - y(0))} rx="3" fill="#243B53" />
                  </>
                ) : (
                  <rect x={cx(k) - bw / 2} y={Math.min(y(pVal), y(0))} width={bw} height={Math.abs(y(pVal) - y(0))} rx="3" fill={pVal < 0 ? '#DC4C4C' : '#16A36A'} />
                )}
                <text x={cx(k)} y={H - 6} textAnchor="middle" fontSize="11" fill="#667085">
                  {x}
                </text>
              </g>
            );
          })}
        </svg>
        <div className="row mu">
          {two ? (
            <>
              <span><i className="dot" style={{ background: '#16B8C8' }} />Pendapatan</span>
              <span><i className="dot" style={{ background: '#243B53' }} />Pengeluaran</span>
            </>
          ) : (
            <>
              <span><i className="dot" style={{ background: '#16A36A' }} />Laba</span>
              <span><i className="dot" style={{ background: '#DC4C4C' }} />Rugi</span>
            </>
          )}
        </div>
        <div className="read" aria-live="polite">
          {picked == null ? (
            <span className="mu">Sentuh atau arahkan ke grafik untuk melihat rincian.</span>
          ) : (
            <>
              <b>{per === '7 Hari' ? `${d.x[picked]} Des` : `Tanggal ${d.x[picked]}`}</b>
              <span>Pendapatan <b>{rp(d.i[picked] * 1000)}</b></span>
              <span>Pengeluaran <b>{rp(d.e[picked] * 1000)}</b></span>
              <span>Laba <b>{rp(p[picked] * 1000)}</b></span>
            </>
          )}
        </div>
      </>
    );
  };

  const renderWork = () => {
    let body;
    if (tab === 'Transaksi') {
      body = (
        <>
          {transactions.slice(0, 5).map((t, i) => {
            const [, , src] = metaTx(t);
            return (
              <div className="tx" key={i}>
                <Icon name={t[2] > 0 ? 'arrow-down-left' : 'arrow-up-right'} />
                <button type="button" className="link" style={{ justifyContent: 'flex-start', textAlign: 'left' }} onClick={() => onOpenTxDetail(i)}>
                  <span>
                    {esc(t[0])}
                    <br />
                    <small>{t[3] || '26 Des'}, {t[1].replace(/ · /g, ', ')}</small>
                  </span>
                </button>
                <div className={t[2] > 0 ? 'up' : 'down'}>
                  {t[2] > 0 ? '+' : ''}{rp(t[2])}
                  <br />
                  <button type="button" className="link" onClick={() => onEditTx(i)}>Edit</button>
                </div>
              </div>
            );
          })}
          <button type="button" className="link" onClick={() => onNavigate(1)}>Semua transaksi</button>
        </>
      );
    } else if (tab === 'Menu') {
      const sorted = menuSummary
        .map((m, i) => [m, i])
        .sort(([a], [b]) => (a[3] ? 0 : 1) - (b[3] ? 0 : 1) || (sort === 'margin' ? b[4] - a[4] : b[5] - a[5]));
      body = (
        <>
          <label style={{ margin: '0 0 8px' }}>
            Urutkan
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="margin">Margin tertinggi</option>
              <option value="fc">Food cost tertinggi</option>
            </select>
          </label>
          {sorted.map(([m, i]) => (
            <button type="button" className="row2" key={i} onClick={() => onOpenMenuInfo(i)}>
              <span>{esc(m[0])}<br /><small>{m[1]}</small></span>
              <span style={{ textAlign: 'right' }}>
                {m[3] ? (
                  <>
                    Margin {rp(m[4])}<br />
                    <small className={m[5] > 35 ? 'down' : ''}>Food cost {m[5]}%{m[5] > 35 ? ', tinjau' : ''}</small>
                  </>
                ) : (
                  <small>Belum dapat dihitung</small>
                )}
              </span>
            </button>
          ))}
          <button type="button" className="link" onClick={() => onNavigate(3)}>Analisis lengkap</button>
        </>
      );
    } else {
      body = (
        <>
          <p className="mu">1–26 Desember, total {rp(32750000)}</p>
          {EXPENSE_CATEGORIES.map(([name, val, share]) => (
            <div key={name}>
              <div className="li"><span>{name}</span><span>{rp(val)} <small>{share}%</small></span></div>
              <div className="bar"><i style={{ width: `${parseFloat(share.replace(',', '.'))}%` }} /></div>
            </div>
          ))}
        </>
      );
    }

    return (
      <section className="wa">
        <div className="head">
          <div className="seg">
            {['Transaksi', 'Menu', 'Pengeluaran'].map((t) => (
              <button key={t} type="button" aria-pressed={t === tab} onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
        </div>
        {body}
      </section>
    );
  };

  return (
    <>
      <header>
        <button type="button" className="burger" aria-label="Buka menu" onClick={() => document.body.classList.toggle('open')}>
          <Icon name="menu" />
        </button>
        <div className="title">
          <h1>Selamat siang, Bu Sari</h1>
          <small>Kedai Rasa Nusantara, 26 Desember 2026</small>
        </div>
        <span className="sim"><Icon name="flask-conical" />Data simulasi</span>
        <select aria-label="Pratinjau kondisi tampilan" value={stateView} onChange={(e) => setStateView(e.target.value)}>
          {['Normal', 'Memuat', 'Kosong', 'Error'].map((k) => (
            <option key={k} value={k}>Tampilan: {k}</option>
          ))}
        </select>
      </header>

      <div className="cmd">
        <form onSubmit={(e) => { e.preventDefault(); onRunCommand(cmdText); }}>
          <input value={cmdText} onChange={(e) => setCmdText(e.target.value)} aria-label="Perintah cepat AI" placeholder="Catat transaksi atau tanya bisnis Anda" />
          <button type="submit" className="pri" aria-label="Kirim"><Icon name="send" /></button>
        </form>
        <div className="chips">
          {allChips.map((q) => (
            <button key={q} type="button" onClick={() => onRunCommand(q)}>{q}</button>
          ))}
        </div>
      </div>

      <div className="qa">
        <button type="button" className="pri" onClick={() => onOpenForm({})}><Icon name="plus" />Tambah transaksi</button>
        <button type="button" onClick={onOpenScan}><Icon name="scan-line" />Scan struk</button>
        <button type="button" onClick={onOpenMenuForm}><Icon name="utensils" />Tambah menu</button>
        <button type="button" onClick={onOpenAiDrawer}><Icon name="sparkles" />Tanya AI</button>
      </div>

      <div className="tools">
        <div className="seg" role="group" aria-label="Periode">
          {[...Object.keys(PERIOD_SUMMARY), 'Kustom'].map((k) => (
            <button key={k} type="button" aria-pressed={k === per} onClick={() => { setPer(k); setPicked(null); }}>{k}</button>
          ))}
        </div>
      </div>

      {stateView === 'Memuat' && (<><p className="mu">Memuat ringkasan keuangan…</p><div className="sk" /><div className="sk" /></>)}
      {stateView === 'Kosong' && (<section className="state"><h2>Belum ada transaksi</h2><p>Catat transaksi pertama lewat tombol di atas.</p></section>)}
      {stateView === 'Error' && (<section className="state"><h2>Ringkasan gagal dimuat</h2><p>Periksa koneksi internet Anda.</p><button type="button" onClick={() => setStateView('Normal')}>Coba lagi</button></section>)}
      {stateView === 'Normal' && !d && (
        <section className="state">
          <h2>Rentang kustom</h2>
          <label>Dari<input type="date" defaultValue="2026-12-01" /></label>
          <label>Sampai<input type="date" defaultValue="2026-12-26" /></label>
          <p className="mu">Angka rentang kustom belum tersedia di prototype.</p>
        </section>
      )}

      {stateView === 'Normal' && d && (
        <>
          <div className="fin">
            {['Pendapatan', 'Pengeluaran', 'Laba bersih', 'Saldo kas'].map((label, j) => {
              const c = d.c[j];
              const good = j === 1 ? c < 0 : c > 0;
              return (
                <button type="button" key={label} className={j === 2 ? 'net' : ''} onClick={() => onOpenAiDrawer()}>
                  <small>{label}</small>
                  <b>{rp(d.v[j])}</b>
                  <span className={good ? 'up' : 'down'}>{c > 0 ? '▲ naik' : '▼ turun'} {Math.abs(c).toLocaleString('id-ID')}%</span>{' '}
                  <small>vs {d.vs}</small>
                </button>
              );
            })}
          </div>
          <div className="cc">
            <section className="aa">
              <div className="head">
                <div>
                  <h2>Penasihat bisnis AI</h2>
                  <small>{readIds.length ? 'Sebagian sudah dibaca' : '2 hal perlu perhatian'}, simulasi 1–26 Des</small>
                </div>
                <button type="button" className="link" onClick={() => onNavigate(6)}>Semua</button>
              </div>
              {DASHBOARD_INSIGHTS.map((x, k) => (
                <details key={k} className={`ins ${k ? 'w' : ''}`} open={!k}>
                  <summary>
                    <small>{k ? '◆' : '▲'} {x[0]}{readIds.includes(k) ? ', dibaca' : ''}</small>
                    {x[2]}
                  </summary>
                  <p><b>Alasan</b><br />{x[3]}</p>
                  <p className="rec"><b>Tindakan disarankan</b><br />{x[4]}</p>
                  <p className="row">
                    <button type="button" className="pri" onClick={() => (k ? onOpenMenuInfo(0) : setTab('Pengeluaran'))}>
                      {k ? 'Lihat menu' : 'Lihat rincian'}
                    </button>
                    <button type="button" disabled={readIds.includes(k)} onClick={() => setReadIds((prev) => [...prev, k])}>
                      Tandai dibaca
                    </button>
                  </p>
                </details>
              ))}
            </section>
            <section className="ga">
              <div className="head">
                <div>
                  <h2>{mode === 'Arus' ? 'Pendapatan dan pengeluaran' : 'Tren laba'}</h2>
                  <small>{d.r}</small>
                </div>
                <div className="seg">
                  {['Arus', 'Laba'].map((m) => (
                    <button key={m} type="button" aria-pressed={mode === m} onClick={() => { setMode(m); setPicked(null); }}>{m}</button>
                  ))}
                </div>
              </div>
              {renderChart()}
            </section>
            {renderWork()}
          </div>
        </>
      )}
    </>
  );
}
