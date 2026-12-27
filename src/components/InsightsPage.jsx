import { useState } from 'react';
import { Icon } from './Icon';
import { INITIAL_INSIGHTS, INITIAL_NOTIFICATIONS } from '../services/mockDataService';
import { esc } from '../utils/formatters';

const CAT_ICON = {
  Pendapatan: 'trending-down',
  Pengeluaran: 'wallet',
  'Food Cost': 'pie-chart',
  'Profitabilitas Menu': 'utensils',
  'Aktivitas Transaksi': 'arrow-left-right',
};

export function InsightsPage({ onNavigate }) {
  const [insights, setInsights] = useState(INITIAL_INSIGHTS);
  const [notifications, setNotifications] = useState(INITIAL_NOTIFICATIONS);
  const [tab, setTab] = useState('Insight');
  const [statusFilter, setStatusFilter] = useState('Semua');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [q, setQ] = useState('');

  const live = insights.filter((x) => !x.a);
  const unread = live.filter((x) => !x.r).length;

  const markAll = () => {
    setInsights((prev) => prev.map((x) => ({ ...x, r: true })));
    setNotifications((prev) => prev.map((n) => ({ ...n, r: true })));
  };

  const toggleRead = (id) => setInsights((prev) => prev.map((x) => (x.id === id ? { ...x, r: !x.r } : x)));
  const toggleArchive = (id) => setInsights((prev) => prev.map((x) => (x.id === id ? { ...x, a: !x.a } : x)));

  const filteredInsights = live
    .filter((x) => {
      if (statusFilter === 'Belum Dibaca' && x.r) return false;
      if (statusFilter === 'Sudah Dibaca' && !x.r) return false;
      if (priorityFilter && x.p !== priorityFilter) return false;
      const hay = `${x.t} ${x.s} ${x.rec}`.toLowerCase();
      return hay.includes(q.toLowerCase());
    })
    .sort((a, b) => ({ Penting: 0, Perhatian: 1, Info: 2 }[a.p] - { Penting: 0, Perhatian: 1, Info: 2 }[b.p]));

  return (
    <>
      <header>
        <button type="button" className="burger" aria-label="Buka menu" onClick={() => document.body.classList.toggle('open')}><Icon name="menu" /></button>
        <div className="title">
          <h1>Insight & Notifikasi</h1>
          <small>Pantau perkembangan bisnis dan temukan hal penting yang perlu kamu perhatikan.</small>
        </div>
        <span className="sim">{unread} belum dibaca</span>
        <button type="button" className="pri" onClick={markAll}><Icon name="check-check" />Tandai Semua Dibaca</button>
      </header>

      <div className="sum">
        <div><b>{live.length}</b><small>Total Insight</small></div>
        <div><b>{unread}</b><small>Belum Dibaca</small></div>
        <div><b>{live.filter((x) => x.p === 'Penting').length}</b><small>Prioritas Penting</small></div>
        <div><b>{live.filter((x) => x.p === 'Perhatian').length}</b><small>Perlu Perhatian</small></div>
      </div>

      <div className="seg" style={{ marginBottom: 12 }}>
        {['Insight', 'Notifikasi'].map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t} ({t === 'Insight' ? unread : notifications.filter((n) => !n.r).length} baru)
          </button>
        ))}
      </div>

      {tab === 'Insight' ? (
        <>
          <div className="filt">
            <label>Cari insight<input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            <label>Status<select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option>Semua</option><option>Belum Dibaca</option><option>Sudah Dibaca</option><option>Diarsipkan</option></select></label>
            <label>Prioritas<select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}><option value="">Semua Prioritas</option><option>Penting</option><option>Perhatian</option><option>Info</option></select></label>
          </div>
          <section style={{ padding: 0 }}>
            {filteredInsights.map((x) => (
              <article className={`ni p-${x.p}`} key={x.id}>
                <Icon name={CAT_ICON[x.c] || 'bell'} />
                <div>
                  <small><span className={`st pr-${x.p}`}>{x.p}</span> {x.c} · {x.r ? 'Sudah dibaca' : <b>● Belum dibaca</b>}</small>
                  <h2 style={x.r ? { fontWeight: 500 } : undefined}>{esc(x.t)}</h2>
                  <p>{esc(x.s)}</p>
                  <p className="rc"><b>Tindakan:</b> {esc(x.rec)}</p>
                  <small>Periode {x.per}, dibuat {x.w}</small>
                  <div className="row">
                    <button type="button" onClick={() => onNavigate(x.go)}>Buka Halaman Terkait</button>
                    <button type="button" onClick={() => toggleRead(x.id)}>{x.r ? 'Tandai belum dibaca' : 'Tandai sudah dibaca'}</button>
                    <button type="button" onClick={() => toggleArchive(x.id)}>{x.a ? 'Pulihkan' : 'Arsipkan'}</button>
                  </div>
                </div>
              </article>
            ))}
          </section>
        </>
      ) : (
        <section style={{ padding: 0 }}>
          {notifications.map((n) => (
            <button
              type="button"
              className="ni nt"
              key={n.id}
              onClick={() => {
                setNotifications((prev) => prev.map((item) => (item.id === n.id ? { ...item, r: true } : item)));
                if (n.page) onNavigate(n.page);
              }}
            >
              <Icon name={n.ic} />
              <span>{n.r ? n.t : <b>● {n.t}</b>}<br /><small>{n.type}, {n.d}</small></span>
            </button>
          ))}
        </section>
      )}
    </>
  );
}
