import { useState } from 'react';
import { Icon } from './Icon';
import { calcIngredientCost, calcMenuHpp, missingRecipeNote } from '../utils/financeCalc';
import { esc, money, rp } from '../utils/formatters';

export function MenuPage({ menus, ingredients, onOpenMenuForm, onOpenIngForm, onDeleteMenu, onDeleteIng, onOpenRecipeModal }) {
  const [tab, setTab] = useState('Daftar Menu');
  const [mq, setMq] = useState('');
  const [mc, setMc] = useState('');
  const [ma, setMa] = useState('');
  const [ms, setMs] = useState('Nama A–Z');
  const [iq, setIq] = useState('');
  const [icCat, setIcCat] = useState('');

  const hpps = menus.map(calcMenuHpp).filter((v) => v != null);
  const activeCount = menus.filter((m) => m.a).length;

  const filteredMenus = menus
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.n.toLowerCase().includes(mq.toLowerCase()) && (!mc || m.c === mc) && (!ma || (ma === 'Aktif') === m.a))
    .sort((a, b) =>
      ms[0] === 'N'
        ? a.m.n.localeCompare(b.m.n) * (ms.endsWith('Z–A') ? -1 : 1)
        : (a.m.p - b.m.p) * (ms.endsWith('tertinggi') ? -1 : 1)
    );

  const filteredIngs = ingredients
    .map((g, i) => ({ g, i }))
    .filter(({ g }) => !g.del && g.n.toLowerCase().includes(iq.toLowerCase()) && (!icCat || g.c === icCat));

  return (
    <>
      <header>
        <button type="button" className="burger" aria-label="Buka menu" onClick={() => document.body.classList.toggle('open')}><Icon name="menu" /></button>
        <div className="title">
          <h1>Manajemen Menu</h1>
          <small>Kelola daftar menu, bahan baku, dan resep untuk memahami biaya serta keuntungan setiap produk.</small>
        </div>
        <button type="button" onClick={() => onOpenIngForm()}><Icon name="plus" />Tambah Bahan Baku</button>
        <button type="button" className="pri" onClick={() => onOpenMenuForm()}><Icon name="plus" />Tambah Menu</button>
      </header>

      <div className="stats">
        <div className="box"><small>Total menu</small><b>{menus.length}</b><small>Data simulasi</small></div>
        <div className="box"><small>Menu aktif</small><b>{activeCount}</b><small>Data simulasi</small></div>
        <div className="box"><small>Menu nonaktif</small><b>{menus.length - activeCount}</b><small>Data simulasi</small></div>
        <div className="box">
          <small>Rata-rata estimasi HPP</small>
          <b>{hpps.length ? rp(Math.round(hpps.reduce((a, b) => a + b, 0) / hpps.length)) : '—'}</b>
          <small>Dari {hpps.length} dari {menus.length} menu yang lengkap</small>
        </div>
      </div>

      <div className="seg" style={{ marginBottom: 14 }}>
        {['Daftar Menu', 'Bahan Baku', 'Resep'].map((t) => (
          <button key={t} type="button" aria-pressed={t === tab} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>

      {tab === 'Daftar Menu' && (
        <>
          <div className="filt">
            <label>Cari menu<input type="search" value={mq} onChange={(e) => setMq(e.target.value)} /></label>
            <label>Kategori<select value={mc} onChange={(e) => setMc(e.target.value)}><option value="">Semua</option><option>Makanan</option><option>Minuman</option></select></label>
            <label>Status<select value={ma} onChange={(e) => setMa(e.target.value)}><option value="">Semua</option><option>Aktif</option><option>Nonaktif</option></select></label>
            <label>Urutkan<select value={ms} onChange={(e) => setMs(e.target.value)}><option>Nama A–Z</option><option>Nama Z–A</option><option>Harga terendah</option><option>Harga tertinggi</option></select></label>
          </div>
          <div className="mg">
            {filteredMenus.map(({ m, i }) => {
              const h = calcMenuHpp(m);
              return (
                <article className="mc" key={i}>
                  <img src={m.img} alt={m.n} />
                  <div>
                    <h2>{esc(m.n)}</h2>
                    <small>{m.c}, {m.a ? '● Aktif' : '○ Nonaktif'}</small>
                    <p><b>{rp(m.p)}</b></p>
                    <p className="mu">Estimasi HPP: {money(h)}<br />Estimasi margin: {h == null ? '—' : rp(m.p - h)}</p>
                    <div className="row">
                      <button type="button" onClick={() => onOpenRecipeModal(i)}>Resep</button>
                      <button type="button" onClick={() => onOpenMenuForm(i)}>Edit</button>
                      <button type="button" aria-label={`Hapus ${m.n}`} onClick={() => onDeleteMenu(i)}><Icon name="trash-2" /></button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {tab === 'Bahan Baku' && (
        <section>
          <div className="filt">
            <label>Cari bahan<input type="search" value={iq} onChange={(e) => setIq(e.target.value)} /></label>
            <label>Kategori<select value={icCat} onChange={(e) => setIcCat(e.target.value)}><option value="">Semua</option><option>Bahan pokok</option><option>Protein</option><option>Bumbu</option><option>Minuman</option></select></label>
            <button type="button" className="pri" onClick={() => onOpenIngForm()}>Tambah Bahan Baku</button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Nama bahan</th><th>Satuan</th><th>Harga beli</th><th>Jumlah</th><th>Tanggal</th><th>Harga per satuan</th><th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredIngs.map(({ g, i }) => (
                  <tr key={i}>
                    <td>{esc(g.n)}</td>
                    <td data-l="Satuan">{g.u}</td>
                    <td data-l="Harga beli">{g.price ? rp(g.price) : '—'}</td>
                    <td data-l="Jumlah">{g.qty ? `${g.qty.toLocaleString('id-ID')} ${g.u}` : '—'}</td>
                    <td data-l="Tanggal">{g.date ? new Date(g.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td>
                    <td data-l="Per satuan">{g.price && g.qty ? `${rp(Math.round(g.price / g.qty))}/${g.u}` : 'Belum tersedia'}</td>
                    <td data-l="Aksi" style={{ whiteSpace: 'nowrap' }}>
                      <button type="button" aria-label="Edit" onClick={() => onOpenIngForm(i)}><Icon name="pencil" /></button>{' '}
                      <button type="button" aria-label="Hapus" onClick={() => onDeleteIng(i)}><Icon name="trash-2" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'Resep' && (
        <>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <p className="mu">Estimasi biaya dihitung berdasarkan resep dan harga bahan baku yang tercatat.</p>
            <button type="button" className="pri" onClick={() => onOpenRecipeModal(0)}>Edit Resep</button>
          </div>
          <div className="mg">
            {menus.map((m, i) => {
              const h = calcMenuHpp(m);
              return (
                <section key={i}>
                  <h2>{esc(m.n)}</h2>
                  <small>{m.r.length} bahan</small>
                  {m.r.map(([g, q, u], idx) => (
                    <div className="li" key={idx}>
                      <span>{esc(g.n)}<br /><small>{q} {u}</small></span>
                      <span>{money(calcIngredientCost(g, q, u))}</span>
                    </div>
                  ))}
                  <div className="li"><b>Estimasi HPP per porsi</b><b>{money(h)}</b></div>
                  {h == null && <p className="down">{missingRecipeNote(m)}</p>}
                  <p className="row"><button type="button" onClick={() => onOpenRecipeModal(i)}>Edit</button></p>
                </section>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
