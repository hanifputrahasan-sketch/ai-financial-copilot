import { useState } from 'react';
import { Icon } from './Icon';
import { SOLD_COUNTS } from '../services/mockDataService';
import { calcIngredientCost, calcMenuHpp, missingRecipeNote } from '../utils/financeCalc';
import { esc, pct, rp } from '../utils/formatters';

const PERIODS = ['7 hari terakhir', '30 hari terakhir', 'Bulan ini', 'Bulan sebelumnya'];

export function FoodCostPage({ menus, stateView, setStateView, onNavigateMenu, onToast }) {
  const [period, setPeriod] = useState('Bulan ini');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [lo, setLo] = useState(35);
  const [hi, setHi] = useState(45);
  const [statusFilter, setStatusFilter] = useState('');

  const statFor = (f) => (f == null ? 'Belum dapat dihitung' : f <= lo ? 'Terkendali' : f <= hi ? 'Perlu Diperhatikan' : 'Tinggi');
  const tone = { Terkendali: '#16A36A', 'Perlu Diperhatikan': '#E5A000', Tinggi: '#DC4C4C', 'Belum dapat dihitung': '#98a2b3' };

  const all = menus
    .map((m, i) => {
      const h = calcMenuHpp(m);
      const f = h == null ? null : (h / m.p) * 100;
      const st = statFor(f);
      const sold = (SOLD_COUNTS[m.n] || [0, 0, 0, 0])[PERIODS.indexOf(period)];
      return { m, i, n: m.n, c: m.c, p: m.p, h, f, g: h == null ? null : m.p - h, st, sold };
    })
    .filter((x) => (!cat || x.c === cat) && x.n.toLowerCase().includes(q.toLowerCase()));

  const ok = all.filter((x) => x.h != null);
  const no = all.filter((x) => x.h == null);
  const top = [...ok].sort((a, b) => b.g - a.g);
  const fcs = [...ok].sort((a, b) => b.f - a.f);
  const totalHpp = ok.reduce((a, x) => a + x.h * x.sold, 0);
  const watch = ok.filter((x) => x.st !== 'Terkendali');
  const maxF = Math.max(1, ...ok.map((x) => x.f));
  const maxG = Math.max(1, ...ok.map((x) => x.g));
  const rows = all.filter((x) => !statusFilter || x.st === statusFilter);

  const updateThreshold = (key, val) => {
    const nextLo = key === 'lo' ? val : lo;
    const nextHi = key === 'hi' ? val : hi;
    if (!(nextLo > 0 && nextHi > nextLo && nextHi <= 100)) {
      onToast?.('Batas terkendali harus lebih kecil dari batas tinggi (maks. 100).');
      return;
    }
    setLo(nextLo);
    setHi(nextHi);
  };

  return (
    <>
      <header>
        <button type="button" className="burger" aria-label="Buka menu" onClick={() => document.body.classList.toggle('open')}><Icon name="menu" /></button>
        <div className="title">
          <h1>Analisis Food Cost</h1>
          <small>Pantau biaya bahan, harga jual, dan keuntungan setiap menu untuk membantu mengoptimalkan profitabilitas usaha.</small>
        </div>
        <span className="sim">Data simulasi</span>
        <select aria-label="Pratinjau kondisi tampilan" value={stateView} onChange={(e) => setStateView(e.target.value)}>
          {['Normal', 'Memuat', 'Kosong', 'Error'].map((k) => <option key={k} value={k}>Tampilan: {k}</option>)}
        </select>
      </header>

      <div className="filt" style={{ marginTop: 18 }}>
        <label>Periode analisis<select value={period} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map((p) => <option key={p}>{p}</option>)}</select></label>
        <label>Kategori menu<select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Semua</option><option>Makanan</option><option>Minuman</option></select></label>
        <label>Cari menu<input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <label>Batas terkendali (%)<input type="number" value={lo} onChange={(e) => updateThreshold('lo', Number(e.target.value))} /></label>
        <label>Batas tinggi (%)<input type="number" value={hi} onChange={(e) => updateThreshold('hi', Number(e.target.value))} /></label>
      </div>

      <div className="stats">
        <div className="box"><small><Icon name="percent" /> Rata-rata Food Cost</small><b>{ok.length ? pct(ok.reduce((a, x) => a + x.f, 0) / ok.length) : '—'}</b><small>Rata-rata sederhana {ok.length} menu lengkap</small></div>
        <div className="box"><small><Icon name="calculator" /> Total estimasi HPP</small><b>{ok.length ? rp(totalHpp) : '—'}</b><small>Resep × porsi terjual, {period.toLowerCase()}</small></div>
        <div className="box"><small><Icon name="trending-up" /> Margin tertinggi</small><b>{top[0] ? esc(top[0].n) : '—'}</b><small>{top[0] ? `${rp(top[0].g)} per porsi` : 'Belum ada data'}</small></div>
        <div className="box"><small><Icon name="triangle-alert" /> Perlu diperhatikan</small><b>{watch.length} menu</b><small>Food Cost di atas {lo}%</small></div>
      </div>

      {no.length > 0 && (
        <div className="warn">
          <div>
            <b>{no.length} menu belum dapat dihitung</b>
            <br />
            {no.map((x) => `${esc(x.n)}: ${missingRecipeNote(x.m)}`).join(' · ')}
          </div>
          <button type="button" onClick={onNavigateMenu}>Lengkapi di Manajemen Menu</button>
        </div>
      )}

      <div className="g2">
        <section>
          <div className="head"><h2>Food Cost antar-menu</h2><small>Terkendali ≤{lo}%, diperhatikan ≤{hi}%</small></div>
          {fcs.map((x) => (
            <div className="gr" key={x.n}>
              <span>{esc(x.n)}</span>
              <div><div className="hb"><i style={{ width: `${(x.f / maxF) * 100}%`, background: tone[x.st] }} /></div></div>
              <b>{pct(x.f)}</b>
            </div>
          ))}
        </section>
        <section>
          <div className="head"><h2>Ranking margin kotor</h2><small>Tertinggi ke terendah, per porsi</small></div>
          {top.map((x) => (
            <div className="gr" key={x.n}>
              <span>{esc(x.n)}</span>
              <div><div className="hb"><i style={{ width: `${(x.g / maxG) * 100}%`, background: '#172B45' }} /></div></div>
              <b>{rp(x.g)}</b>
            </div>
          ))}
        </section>
      </div>

      <section>
        <div className="head"><h2>Analisis menu</h2></div>
        <div className="filt">
          <label>Status<select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="">Semua</option><option>Terkendali</option><option>Perlu Diperhatikan</option><option>Tinggi</option><option>Belum dapat dihitung</option></select></label>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>Nama menu</th><th>Kategori</th><th>Harga jual</th><th>Estimasi HPP</th><th>Food Cost</th><th>Margin kotor</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((x) => (
                <tr key={x.n}>
                  <td>{esc(x.n)}</td>
                  <td data-l="Kategori">{x.c}</td>
                  <td data-l="Harga jual">{rp(x.p)}</td>
                  <td data-l="Estimasi HPP">{x.h == null ? '—' : rp(x.h)}</td>
                  <td data-l="Food Cost">{pct(x.f)}</td>
                  <td data-l="Margin kotor">{x.g == null ? '—' : rp(x.g)}</td>
                  <td data-l="Status"><span className="st" style={{ borderColor: tone[x.st] }}>{x.st}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
