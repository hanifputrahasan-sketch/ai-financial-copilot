import { useMemo, useState } from 'react';
import { Navigation } from './components/Navigation';
import { DashboardPage } from './components/DashboardPage';
import { TransactionsPage } from './components/TransactionsPage';
import { MenuPage } from './components/MenuPage';
import { FoodCostPage } from './components/FoodCostPage';
import { ReportsPage } from './components/ReportsPage';
import { CopilotPage } from './components/CopilotPage';
import { InsightsPage } from './components/InsightsPage';
import { TransactionModal } from './components/TransactionModal';
import {
  createInitialMenuAndIngredients,
  createInitialTransactions,
  MENU_SUMMARY_ROWS,
  PAGES,
} from './services/mockDataService';
import { COMMAND_EXTRACTIONS, QUICK_ANSWERS } from './services/copilotService';
import { metaTx } from './utils/financeCalc';
import { esc, rp } from './utils/formatters';

export default function App() {
  const initialMenuData = useMemo(() => createInitialMenuAndIngredients(), []);
  const [page, setPage] = useState(0);
  const [stateView, setStateView] = useState('Normal');
  const [transactions, setTransactions] = useState(() => createInitialTransactions());
  const [menus, setMenus] = useState(initialMenuData.menus);
  const [ingredients, setIngredients] = useState(initialMenuData.ingredients);
  const [menuSummary, setMenuSummary] = useState(MENU_SUMMARY_ROWS);
  const [toastMsg, setToastMsg] = useState('');

  const [txModal, setTxModal] = useState({ open: false, editIndex: -1, source: 'Manual', values: null });
  const [drawerContent, setDrawerContent] = useState(null);

  const toast = (msg) => {
    setToastMsg(msg);
    window.clearTimeout(window.__copilotToastTimer);
    window.__copilotToastTimer = window.setTimeout(() => setToastMsg(''), 3500);
  };

  const openForm = (values = {}, editIndex = -1, source = 'Manual') => {
    setDrawerContent(null);
    setTxModal({ open: true, editIndex, source, values });
  };

  const handleSaveTx = (form) => {
    const num = Number(form.n);
    const row = [
      form.s.trim(),
      `${form.k} · ${form.m} · ${txModal.source}`,
      form.t === 'Pemasukan' ? num : -num,
      new Date(form.d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }),
      form.c || '',
      form.d,
    ];
    setTransactions((prev) => {
      if (txModal.editIndex < 0) return [row, ...prev];
      const next = [...prev];
      next[txModal.editIndex] = row;
      return next;
    });
    setTxModal({ open: false, editIndex: -1, source: 'Manual', values: null });
    setStateView('Normal');
    toast('Transaksi simulasi disimpan.');
  };

  const handleEditTx = (index) => {
    const t = transactions[index];
    if (!t) return;
    const [k, m, src] = metaTx(t);
    openForm({ t: t[2] > 0 ? 'Pemasukan' : 'Pengeluaran', n: Math.abs(t[2]), k, m, s: t[0], c: t[4] || '', d: t[5] }, index, src);
  };

  const handleDeleteTx = (index) => {
    setTransactions((prev) => prev.filter((_, i) => i !== index));
    setDrawerContent(null);
    toast('Transaksi berhasil dihapus.');
  };

  const openTxDetail = (index) => {
    const t = transactions[index];
    if (!t) return;
    setDrawerContent({
      title: 'Detail transaksi',
      body: (
        <>
          <h1 className={t[2] > 0 ? 'up' : 'down'}>{rp(t[2])}</h1>
          <p>{esc(t[0])}</p>
          <p className="mu">
            {t[2] > 0 ? 'Pemasukan' : 'Pengeluaran'}, {t[3] || '26 Des'}
            <br />
            Kategori, metode, sumber: {t[1]}
            <br />
            Catatan: {esc(t[4] || '—')}
          </p>
          <div className="row">
            <button type="button" className="pri" onClick={() => handleEditTx(index)}>Edit</button>
            <button type="button" style={{ color: 'var(--badt)' }} onClick={() => handleDeleteTx(index)}>Hapus</button>
          </div>
        </>
      ),
    });
  };

  const runCommand = (q) => {
    const clean = String(q || '').trim().replace(/\.$/, '');
    if (!clean) return;
    const cmdKey = Object.keys(COMMAND_EXTRACTIONS).find((k) => k.toLowerCase() === clean.toLowerCase());
    if (cmdKey) {
      const v = COMMAND_EXTRACTIONS[cmdKey];
      setDrawerContent({
        title: 'Periksa hasil ekstraksi',
        body: (
          <>
            <p className="sim">Simulasi AI</p>
            <p>{v.t}<br /><b>{rp(v.n)}</b><br />{v.s}<br />Kategori disarankan: {v.k}</p>
            <div className="row">
              <button type="button" className="pri" onClick={() => openForm(v, -1, 'AI')}>Periksa dan simpan</button>
              <button type="button" onClick={() => setDrawerContent(null)}>Batalkan</button>
            </div>
          </>
        ),
      });
      return;
    }
    const qaKey = Object.keys(QUICK_ANSWERS).find((k) => k.toLowerCase() === clean.toLowerCase());
    setDrawerContent({
      title: 'Tanya AI',
      body: (
        <>
          <p><b>{esc(clean)}</b></p>
          <p>{qaKey ? QUICK_ANSWERS[qaKey] : 'Prototype ini belum terhubung ke AI dan hanya mengenali contoh pertanyaan.'}</p>
        </>
      ),
    });
  };

  const openScan = () => {
    setDrawerContent({
      title: 'Scan struk',
      body: (
        <>
          <p className="mu">Simulasi OCR struk belanja.</p>
          <label>Nama toko<input defaultValue="Toko Sumber Pangan" /></label>
          <label>Total (Rp)<input type="number" defaultValue="258000" /></label>
          <div className="row" style={{ marginTop: 12 }}>
            <button type="button" className="pri" onClick={() => openForm({ t: 'Pengeluaran', n: 258000, k: 'Bahan baku', s: 'Belanja di Toko Sumber Pangan' }, -1, 'OCR')}>
              Tinjau dan simpan
            </button>
          </div>
        </>
      ),
    });
  };

  const openMenuForm = (index) => {
    const existing = menus[index];
    setDrawerContent({
      title: existing ? 'Edit menu' : 'Tambah menu',
      body: (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const name = String(fd.get('nm') || '').trim();
            const price = Number(fd.get('hrg'));
            if (!name || !(price > 0)) return toast('Isi nama dan harga lebih dari nol.');
            const item = {
              n: name,
              c: String(fd.get('kat') || 'Makanan'),
              d: String(fd.get('des') || ''),
              p: price,
              a: fd.get('st') === 'Aktif',
              img: existing?.img || menus[0]?.img || '',
              r: existing?.r || [],
              h: existing?.h || [],
            };
            setMenus((prev) => {
              if (existing) return prev.map((m, i) => (i === index ? item : m));
              return [...prev, item];
            });
            if (!existing) setMenuSummary((prev) => [...prev, [name, '0 porsi', price, null, null, null]]);
            setDrawerContent(null);
            toast('Menu disimpan.');
          }}
        >
          <label>Nama menu *<input name="nm" defaultValue={existing?.n || ''} /></label>
          <label>Kategori<select name="kat" defaultValue={existing?.c || 'Makanan'}><option>Makanan</option><option>Minuman</option></select></label>
          <label>Deskripsi<textarea name="des" defaultValue={existing?.d || ''} /></label>
          <label>Harga jual (Rp) *<input name="hrg" type="number" defaultValue={existing?.p || ''} /></label>
          <label>Status<select name="st" defaultValue={existing?.a === false ? 'Nonaktif' : 'Aktif'}><option>Aktif</option><option>Nonaktif</option></select></label>
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit" className="pri">Simpan</button>
            <button type="button" onClick={() => setDrawerContent(null)}>Batal</button>
          </div>
        </form>
      ),
    });
  };

  const openIngForm = (index) => {
    const existing = ingredients[index];
    setDrawerContent({
      title: existing ? 'Edit bahan baku' : 'Tambah bahan baku',
      body: (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            const name = String(fd.get('nm') || '').trim();
            const price = Number(fd.get('hrg'));
            const qty = Number(fd.get('jml'));
            if (!name || !(price > 0) || !(qty > 0)) return toast('Lengkapi nama, harga, dan jumlah.');
            const item = {
              n: name,
              c: String(fd.get('kat') || 'Bahan pokok'),
              u: String(fd.get('sat') || 'gram'),
              price,
              qty,
              date: String(fd.get('tgl') || '2026-12-26'),
            };
            setIngredients((prev) => {
              if (existing) return prev.map((g, i) => (i === index ? item : g));
              return [...prev, item];
            });
            setDrawerContent(null);
            toast('Bahan baku disimpan.');
          }}
        >
          <label>Nama bahan *<input name="nm" defaultValue={existing?.n || ''} /></label>
          <label>Kategori<select name="kat" defaultValue={existing?.c || 'Bahan pokok'}><option>Bahan pokok</option><option>Protein</option><option>Bumbu</option><option>Minuman</option></select></label>
          <label>Satuan dasar<select name="sat" defaultValue={existing?.u || 'gram'}><option>gram</option><option>kilogram</option><option>ml</option><option>liter</option><option>pcs</option></select></label>
          <label>Harga pembelian (Rp) *<input name="hrg" type="number" defaultValue={existing?.price || ''} /></label>
          <label>Jumlah pembelian *<input name="jml" type="number" step="any" defaultValue={existing?.qty || ''} /></label>
          <label>Tanggal pembelian *<input name="tgl" type="date" defaultValue={existing?.date || '2026-12-26'} /></label>
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit" className="pri">Simpan</button>
            <button type="button" onClick={() => setDrawerContent(null)}>Batal</button>
          </div>
        </form>
      ),
    });
  };

  const openMenuInfo = (index) => {
    const m = menuSummary[index];
    if (!m) return;
    setDrawerContent({
      title: esc(m[0]),
      body: (
        <>
          <p>
            Harga jual <b>{rp(m[2])}</b>
            <br />
            Estimasi HPP: {m[3] ? rp(m[3]) : 'Belum dapat dihitung'}
            <br />
            Margin per porsi: {m[4] ? rp(m[4]) : '—'}
            <br />
            Food cost: {m[5] ? `${m[5]}%` : '—'}
          </p>
          <button type="button" onClick={() => { setDrawerContent(null); setPage(2); }}>Kelola di Manajemen Menu</button>
        </>
      ),
    });
  };

  const openRecipeModal = (index) => {
    const m = menus[index];
    if (!m) return;
    setDrawerContent({
      title: `Resep · ${esc(m.n)}`,
      body: (
        <>
          <p className="mu">Komposisi bahan tercatat:</p>
          {m.r.length ? (
            m.r.map(([g, q, u], i) => (
              <div className="li" key={i}><span>{esc(g.n)}</span><span>{q} {u}</span></div>
            ))
          ) : (
            <p className="mu">Belum ada bahan pada resep ini.</p>
          )}
          <div className="row" style={{ marginTop: 12 }}>
            <button type="button" className="pri" onClick={() => setDrawerContent(null)}>Selesai</button>
          </div>
        </>
      ),
    });
  };

  const navigate = (nextPage) => {
    setPage(nextPage);
    document.body.classList.remove('open');
    window.scrollTo(0, 0);
  };

  const currentPageMeta = PAGES[page];

  return (
    <>
      <Navigation
        page={page}
        onNavigate={navigate}
        onOpenAddTx={() => openForm({})}
        onToggleMini={() => document.body.classList.toggle('mini')}
        onCloseMobile={() => document.body.classList.remove('open')}
      />

      <main id="main">
        {page === 0 && (
          <DashboardPage
            stateView={stateView}
            setStateView={setStateView}
            transactions={transactions}
            menuSummary={menuSummary}
            onNavigate={navigate}
            onOpenForm={openForm}
            onOpenScan={openScan}
            onOpenMenuForm={() => openMenuForm()}
            onOpenAiDrawer={() => runCommand('Berapa laba bulan ini?')}
            onRunCommand={runCommand}
            onOpenTxDetail={openTxDetail}
            onEditTx={handleEditTx}
            onOpenMenuInfo={openMenuInfo}
          />
        )}
        {page === 1 && (
          <TransactionsPage
            stateView={stateView}
            setStateView={setStateView}
            transactions={transactions}
            onOpenForm={openForm}
            onOpenScan={openScan}
            onOpenAiInput={() => runCommand('Terjual 12 es teh 5 ribu per gelas')}
            onOpenDetail={openTxDetail}
            onEditTx={handleEditTx}
            onDeleteTx={handleDeleteTx}
          />
        )}
        {page === 2 && (
          <MenuPage
            menus={menus}
            ingredients={ingredients}
            onOpenMenuForm={openMenuForm}
            onOpenIngForm={openIngForm}
            onDeleteMenu={(i) => { setMenus((prev) => prev.filter((_, idx) => idx !== i)); toast('Menu dihapus.'); }}
            onDeleteIng={(i) => { setIngredients((prev) => prev.filter((_, idx) => idx !== i)); toast('Bahan baku dihapus.'); }}
            onOpenRecipeModal={openRecipeModal}
          />
        )}
        {page === 3 && (
          <FoodCostPage
            menus={menus}
            stateView={stateView}
            setStateView={setStateView}
            onNavigateMenu={() => navigate(2)}
            onToast={toast}
          />
        )}
        {page === 4 && (
          <ReportsPage
            transactions={transactions}
            stateView={stateView}
            setStateView={setStateView}
            onToast={toast}
          />
        )}
        {page === 5 && <CopilotPage transactions={transactions} menus={menus} onToast={toast} />}
        {page === 6 && <InsightsPage onNavigate={navigate} />}
        {(page === 7 || page === 8) && (
          <>
            <header>
              <button type="button" className="burger" aria-label="Buka menu" onClick={() => document.body.classList.toggle('open')}>Menu</button>
              <div><h1>{currentPageMeta[0]}</h1></div>
            </header>
            <section className="state" style={{ marginTop: 16 }}>
              <h2>Halaman ini dibuat setelah Dashboard disetujui</h2>
              <p className="mu">Cakupan: {currentPageMeta[2]}</p>
              <button type="button" className="pri" onClick={() => navigate(0)}>Kembali ke Dashboard</button>
            </section>
          </>
        )}
      </main>

      <TransactionModal
        open={txModal.open}
        initialValues={txModal.values}
        isEdit={txModal.editIndex >= 0}
        onClose={() => setTxModal({ open: false, editIndex: -1, source: 'Manual', values: null })}
        onSave={handleSaveTx}
        onToast={toast}
      />

      {drawerContent && (
        <dialog open id="dr" aria-label={drawerContent.title}>
          <div className="head">
            <h2>{drawerContent.title}</h2>
            <button type="button" aria-label="Tutup" onClick={() => setDrawerContent(null)}>×</button>
          </div>
          {drawerContent.body}
        </dialog>
      )}

      {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
    </>
  );
}
