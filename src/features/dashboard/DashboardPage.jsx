import React, { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import LegacyPage from "../../legacy/LegacyPage.jsx";
import { PAGE } from "../../app/navigation.js";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import { formatPercentString, formatRupiahString, ledgerApi } from "../../api/index.js";
import "../auth/auth.css";

const REFRESH_EVENTS = new Set([
  "document_status",
  "margin_alert_created",
  "margin_alert_narrative_ready",
  "margin_alert_dismissed",
  "proposal_executed",
]);

function foodCostBadge(status) {
  if (status === "TERKENDALI") return { cls: "ok", label: "Terkendali" };
  if (status === "PERLU_DIPERHATIKAN") return { cls: "warn", label: "Perlu Diperhatikan" };
  if (status === "TINGGI") return { cls: "err", label: "Tinggi" };
  return { cls: "", label: "Belum dihitung" };
}

function DashboardLive() {
  const { navigate, toggleMenu } = useAppActions();
  const { sseStatus, subscribeSse } = useAuth();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const data = await ledgerApi.getDashboardSummary();
      setSummary(data);
    } catch (err) {
      setErrorMsg(err?.message || "Gagal memuat ringkasan dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Refresh otomatis dari SSE saat transaksi diposting atau analisis margin selesai.
  useEffect(() => {
    return subscribeSse((ev) => {
      if (!ev || !REFRESH_EVENTS.has(ev.event)) return;
      if (
        ev.event === "document_status" &&
        ev.data?.pipeline_status &&
        !["POSTED", "ANALYZED", "PENDING_REVIEW", "EXECUTED"].includes(ev.data.pipeline_status)
      ) {
        return;
      }
      load();
    });
  }, [subscribeSse, load]);

  const pnl = summary?.cash_pnl_all_time;
  const menus = Array.isArray(summary?.menu_hpp_summaries) ? summary.menu_hpp_summaries : [];

  return (
    <section aria-label="Dashboard">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>Dashboard</h1>
          <small>Sumber data deterministik: <code>GET /api/dashboard/summary</code> (0 perhitungan float di frontend).</small>
        </div>
        <span className={`rp-badge ${sseStatus === "connected" ? "ok" : "warn"}`}>
          {sseStatus === "connected" ? "Live SSE" : "SSE offline"}
        </span>
        <button type="button" onClick={load} disabled={loading}>
          <Icon name="refresh-cw" />
          Segarkan
        </button>
      </div>

      {errorMsg && (
        <div className="rp-alert err" role="alert">
          {errorMsg}
        </div>
      )}

      {loading && !summary ? (
        <div className="rp-card">
          <p className="rp-empty">Memuat ringkasan bisnis…</p>
        </div>
      ) : summary ? (
        <>
          <div className="rp-kpi-grid">
            <div className="rp-kpi accent">
              <small>Saldo Kas Akhir</small>
              <b>{formatRupiahString(summary.ending_cash_balance)}</b>
              <small>Saldo awal: {formatRupiahString(summary.opening_balance)}</small>
            </div>
            <div className="rp-kpi">
              <small>Total Pemasukan (Basis Kas)</small>
              <b>{formatRupiahString(pnl?.income)}</b>
              <small>Sepanjang waktu tercatat di ledger</small>
            </div>
            <div className="rp-kpi">
              <small>Total Pengeluaran (Basis Kas)</small>
              <b>{formatRupiahString(pnl?.total_outflow)}</b>
              <small>Opex: {formatRupiahString(pnl?.opex)}</small>
            </div>
            <div className="rp-kpi">
              <small>
                HPP Kas <span className="rp-pill-tag">Basis Kas</span>
              </small>
              <b>{formatRupiahString(pnl?.hpp_kas)}</b>
              <small>
                {pnl?.assume_hpp
                  ? "Aktif (Bahan baku & Kemasan)"
                  : `Nonaktif — efektif ${formatRupiahString(pnl?.effective_hpp_kas)}`}
              </small>
            </div>
          </div>

          <div className="rp-kpi-grid">
            <div className="rp-kpi">
              <small>Laba Kotor (Basis Kas)</small>
              <b>{formatRupiahString(pnl?.gross_profit)}</b>
              <small>Pemasukan − HPP Kas efektif</small>
            </div>
            <div className="rp-kpi">
              <small>Laba Bersih (Basis Kas)</small>
              <b>{formatRupiahString(pnl?.net_profit)}</b>
              <small>Pemasukan − total kas keluar</small>
            </div>
            <div className="rp-kpi">
              <small>Antrean Review Transaksi</small>
              <b>{summary.pending_review_count}</b>
              <button type="button" className="link" onClick={() => navigate(PAGE.TRANSACTIONS)}>
                Buka Transaksi →
              </button>
            </div>
            <div className="rp-kpi">
              <small>Peringatan Margin Terbuka</small>
              <b>{summary.open_margin_alerts_count}</b>
              <button type="button" className="link" onClick={() => navigate(PAGE.INSIGHTS)}>
                Buka Insight &amp; Notifikasi →
              </button>
            </div>
          </div>

          <div className="rp-card">
            <div className="rp-header" style={{ marginBottom: 8 }}>
              <div className="rp-title">
                <h2>
                  Ringkasan HPP Menu <span className="rp-pill-tag">Basis Resep</span>
                </h2>
                <small>
                  <b>HPP Menu</b> (<code>hpp_menu</code>) adalah biaya per porsi dari resep × <code>avg_unit_cost</code>,{" "}
                  berbeda dari <b>HPP Kas</b> (<code>hpp_kas</code>) yang dihitung dari kas keluar kategori Bahan baku &amp; Kemasan.
                </small>
              </div>
              <button type="button" onClick={() => navigate(PAGE.MENU)}>
                Kelola Menu &amp; Resep
              </button>
            </div>

            {menus.length === 0 ? (
              <p className="rp-empty">Belum ada menu terdaftar.</p>
            ) : (
              <div className="rp-table-wrap">
                <table className="rp-table">
                  <thead>
                    <tr>
                      <th>Menu</th>
                      <th className="num">HPP Menu (Resep)</th>
                      <th className="num">Harga Offline</th>
                      <th className="num">Food Cost (Off)</th>
                      <th>Status</th>
                      <th className="num">Margin Off</th>
                      <th className="num">Margin On</th>
                    </tr>
                  </thead>
                  <tbody>
                    {menus.map((m) => {
                      const badge = foodCostBadge(m.food_cost_offline_status);
                      return (
                        <tr key={m.menu_item_id}>
                          <td><b>{m.name}</b></td>
                          <td className="num">
                            {m.hpp_menu != null ? formatRupiahString(m.hpp_menu) : "Resep belum lengkap"}
                          </td>
                          <td className="num">{formatRupiahString(m.price_offline)}</td>
                          <td className="num">{formatPercentString(m.food_cost_offline_pct)}</td>
                          <td>
                            <span className={`rp-badge ${badge.cls}`}>{badge.label}</span>
                          </td>
                          <td className="num">{formatPercentString(m.margin_offline_pct)}</td>
                          <td className="num">{formatPercentString(m.margin_online_pct)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}

export default function DashboardPage() {
  const { status } = useAuth();
  if (status !== "authenticated") {
    return <LegacyPage id={PAGE.DASHBOARD} />;
  }
  return <DashboardLive />;
}
