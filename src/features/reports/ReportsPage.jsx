import React, { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import LegacyPage from "../../legacy/LegacyPage.jsx";
import { PAGE } from "../../app/navigation.js";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import {
  formatPercentString,
  formatRupiahString,
  ledgerApi,
  normalizeDecimalString,
} from "../../api/index.js";
import { localDate } from "../../domain/period.js";
import "../auth/auth.css";

function defaultMonthRange() {
  const today = localDate();
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

function TrendBadge({ change }) {
  if (!change) return <span className="rp-trend neutral">—</span>;
  const status = change.trend_status || "neutral";
  const arrow = status === "up" ? "▲" : status === "down" ? "▼" : "•";
  const text =
    change.change_pct === null || change.change_pct === undefined
      ? "Pembanding nol"
      : `${arrow} ${formatPercentString(change.change_pct)}`;
  return <span className={`rp-trend ${status}`}>{text}</span>;
}

function ReportsLive() {
  const { toggleMenu } = useAppActions();
  const { profile, updateProfile } = useAuth();
  const [range, setRange] = useState(defaultMonthRange);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = useCallback(async (from, to) => {
    setLoading(true);
    setMsg(null);
    try {
      const data = await ledgerApi.getPnlReport({ from, to });
      setReport(data);
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat laporan laba rugi." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(range.from, range.to);
  }, []); // Muat awal bulan berjalan

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!range.from || !range.to) {
      setMsg({ type: "err", text: "Tanggal mulai dan selesai wajib diisi." });
      return;
    }
    load(range.from, range.to);
  };

  // `GET /api/reports/pnl` membaca `settings.assume_hpp` dari server; toggle mengubah profil lalu memuat ulang.
  const handleToggleAssumeHpp = async () => {
    const s = profile?.business?.settings || {};
    const nextAssume = !(report?.current?.assume_hpp ?? s.assume_hpp ?? true);
    const nextSettings = {
      assume_hpp: nextAssume,
      food_cost_low_pct: normalizeDecimalString(s.food_cost_low_pct ?? "35") ?? "35",
      food_cost_high_pct: normalizeDecimalString(s.food_cost_high_pct ?? "45") ?? "45",
      price_spike_threshold_pct: normalizeDecimalString(s.price_spike_threshold_pct ?? "30") ?? "30",
      confidence_threshold: normalizeDecimalString(s.confidence_threshold ?? "0.85") ?? "0.85",
      margin_drop_alert_pp: normalizeDecimalString(s.margin_drop_alert_pp ?? "5") ?? "5",
    };
    setToggling(true);
    setMsg(null);
    try {
      await updateProfile({ settings: nextSettings });
      await load(range.from, range.to);
      setMsg({
        type: "ok",
        text: `Pengaturan assume_hpp diubah menjadi ${nextAssume ? "Aktif" : "Nonaktif"} di server.`,
      });
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memperbarui pengaturan assume_hpp." });
    } finally {
      setToggling(false);
    }
  };

  const cur = report?.current;
  const prev = report?.previous;
  const cmp = report?.comparison;

  const rows = report
    ? [
        { label: "Pemasukan", cur: cur.income, prev: prev.income, change: cmp.income },
        { label: "HPP Kas (Bahan baku & Kemasan)", cur: cur.hpp_kas, prev: prev.hpp_kas, change: cmp.hpp_kas, note: cur.assume_hpp ? "Dipakai sebagai pengurang laba kotor" : `Efektif ${formatRupiahString(cur.effective_hpp_kas)} (assume_hpp nonaktif)` },
        { label: "Laba Kotor (Basis Kas)", cur: cur.gross_profit, prev: prev.gross_profit, change: null },
        { label: "Beban Operasional (Opex)", cur: cur.opex, prev: prev.opex, change: cmp.opex },
        { label: "Total Pengeluaran (Kas Keluar)", cur: cur.total_outflow, prev: prev.total_outflow, change: cmp.total_outflow },
        { label: "Laba Bersih (Basis Kas)", cur: cur.net_profit, prev: prev.net_profit, change: cmp.net_profit, bold: true },
      ]
    : [];

  return (
    <section aria-label="Laporan Keuangan">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>Laporan Laba Rugi (Basis Kas)</h1>
          <small>
            Sumber data: <code>GET /api/reports/pnl</code>. Seluruh angka &amp; tren berasal dari server (tanpa float JS).
          </small>
        </div>
      </div>

      {msg && (
        <div className={`rp-alert ${msg.type}`} role="status">
          {msg.text}
        </div>
      )}

      <div className="rp-card">
        <form onSubmit={handleSubmit} className="row" style={{ alignItems: "flex-end", gap: 12 }}>
          <label className="rp-field" style={{ minWidth: 170 }}>
            Dari Tanggal
            <input
              type="date"
              value={range.from}
              onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
              required
            />
          </label>
          <label className="rp-field" style={{ minWidth: 170 }}>
            Sampai Tanggal
            <input
              type="date"
              value={range.to}
              onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
              required
            />
          </label>
          <button type="submit" className="pri" disabled={loading}>
            {loading ? "Memuat…" : "Tampilkan Laporan"}
          </button>
          <button
            type="button"
            disabled={loading || toggling || !report}
            onClick={handleToggleAssumeHpp}
            style={{ marginLeft: "auto" }}
          >
            Asumsi HPP Kas: {cur?.assume_hpp ? "Aktif" : "Nonaktif"}
          </button>
        </form>
      </div>

      {loading && !report ? (
        <div className="rp-card">
          <p className="rp-empty">Memuat laporan laba rugi…</p>
        </div>
      ) : report ? (
        <>
          <div className="rp-kpi-grid">
            <div className="rp-kpi">
              <small>Pemasukan</small>
              <b>{formatRupiahString(cur.income)}</b>
              <TrendBadge change={cmp.income} />
            </div>
            <div className="rp-kpi">
              <small>
                HPP Kas <span className="rp-pill-tag">Basis Kas</span>
              </small>
              <b>{formatRupiahString(cur.effective_hpp_kas)}</b>
              <TrendBadge change={cmp.hpp_kas} />
            </div>
            <div className="rp-kpi">
              <small>Beban Operasional (Opex)</small>
              <b>{formatRupiahString(cur.opex)}</b>
              <TrendBadge change={cmp.opex} />
            </div>
            <div className="rp-kpi accent">
              <small>Laba Bersih</small>
              <b>{formatRupiahString(cur.net_profit)}</b>
              <TrendBadge change={cmp.net_profit} />
            </div>
          </div>

          <div className="rp-card">
            <h2>
              Perbandingan Periode: {report.from} s.d. {report.to}
            </h2>
            <p className="rp-desc">
              Periode pembanding otomatis dari server (panjang hari sama):{" "}
              <b>
                {cmp.previous_from} s.d. {cmp.previous_to}
              </b>
              . Untuk biaya, penurunan ditandai hijau (<code>trend_status: &quot;up&quot;</code>).
            </p>
            <div className="rp-table-wrap">
              <table className="rp-table">
                <thead>
                  <tr>
                    <th>Komponen</th>
                    <th className="num">Periode Saat Ini</th>
                    <th className="num">Periode Sebelumnya</th>
                    <th className="num">Perubahan</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.label}>
                      <td>
                        {r.bold ? <b>{r.label}</b> : r.label}
                        {r.note && <small style={{ display: "block" }}>{r.note}</small>}
                      </td>
                      <td className="num">{r.bold ? <b>{formatRupiahString(r.cur)}</b> : formatRupiahString(r.cur)}</td>
                      <td className="num">{formatRupiahString(r.prev)}</td>
                      <td className="num">
                        {r.change ? <TrendBadge change={r.change} /> : <span className="rp-trend neutral">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

export default function ReportsPage() {
  const { status } = useAuth();
  if (status !== "authenticated") {
    return <LegacyPage id={PAGE.REPORTS} />;
  }
  return <ReportsLive />;
}
