import React, { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import LegacyPage from "../../legacy/LegacyPage.jsx";
import { PAGE } from "../../app/navigation.js";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import {
  alertsApi,
  buildManualWaUrl,
  formatPercentString,
  formatRupiahString,
  masterDataApi,
  normalizeDecimalString,
} from "../../api/index.js";
import "../auth/auth.css";

const STRATEGY_LABELS = {
  PRICE_ADJUST: "Opsi A — Penyesuaian Harga",
  BUNDLING: "Opsi B — Paket Bundling",
  SUPPLIER_NEGOTIATION: "Opsi C — Negosiasi Supplier",
};

const ALERT_SSE_EVENTS = new Set([
  "margin_alert_created",
  "margin_alert_narrative_ready",
  "margin_alert_dismissed",
  "proposal_executed",
]);

function statusBadgeClass(st) {
  if (st === "OPEN" || st === "PENDING_APPROVAL") return "warn";
  if (st === "RESOLVED" || st === "APPROVED" || st === "OVERRIDDEN") return "ok";
  return "";
}

function SimulationSummary({ proposal }) {
  const s = proposal?.simulation_payload || {};
  if (proposal.strategy_type === "PRICE_ADJUST") {
    return (
      <div>
        <div className="rp-kv"><span>Kanal</span><b>{s.channel || "—"}</b></div>
        <div className="rp-kv"><span>HPP Menu</span><b>{formatRupiahString(s.hpp_menu)}</b></div>
        <div className="rp-kv"><span>Target Margin</span><b>{formatPercentString(s.target_margin_pct)}</b></div>
        <div className="rp-kv"><span>Komisi Online</span><b>{formatPercentString(s.commission_pct)}</b></div>
        <div className="rp-kv"><span>Harga Eksak</span><b>{formatRupiahString(s.exact_price)}</b></div>
        <div className="rp-kv"><span>Saran (bulat Rp500)</span><b>{formatRupiahString(s.suggested_price_rounded_500)}</b></div>
      </div>
    );
  }
  if (proposal.strategy_type === "BUNDLING") {
    return (
      <div>
        <div className="rp-kv"><span>Kanal</span><b>{s.channel || "—"}</b></div>
        <div className="rp-kv"><span>Total HPP Menu</span><b>{formatRupiahString(s.total_hpp_menu)}</b></div>
        <div className="rp-kv"><span>Harga Bundling</span><b>{formatRupiahString(s.bundle_price)}</b></div>
        <div className="rp-kv"><span>Net Revenue</span><b>{formatRupiahString(s.net_rev_bundle)}</b></div>
        <div className="rp-kv"><span>Margin Bundling</span><b>{formatPercentString(s.bundle_margin_pct)}</b></div>
        {s.note && <small style={{ display: "block", marginTop: 4 }}>{s.note}</small>}
      </div>
    );
  }
  return (
    <div>
      <div className="rp-kv"><span>Kanal</span><b>{s.channel || "—"}</b></div>
      <div className="rp-kv"><span>Diskon Target</span><b>{formatPercentString(s.discount_pct)}</b></div>
      <div className="rp-kv"><span>Harga Bahan Lama</span><b>{formatRupiahString(s.old_unit_cost)}</b></div>
      <div className="rp-kv"><span>Setelah Diskon</span><b>{formatRupiahString(s.discounted_unit_cost)}</b></div>
      <div className="rp-kv"><span>HPP Lama → Baru</span><b>{formatRupiahString(s.old_hpp_menu)} → {formatRupiahString(s.new_hpp_menu)}</b></div>
      <div className="rp-kv"><span>Margin Lama → Baru</span><b>{formatPercentString(s.old_margin_pct)} → {formatPercentString(s.new_margin_pct)}</b></div>
      <div className="rp-kv"><span>Pemulihan Margin</span><b>{s.margin_recovery_pp != null ? `${String(s.margin_recovery_pp).replace(".", ",")} pp` : "—"}</b></div>
    </div>
  );
}

function InsightsLive() {
  const { toggleMenu, setUnread } = useAppActions();
  const { sseStatus, subscribeSse } = useAuth();

  const [statusFilter, setStatusFilter] = useState("OPEN");
  const [alerts, setAlerts] = useState([]);
  const [ingredientsById, setIngredientsById] = useState({});
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState("");
  const [msg, setMsg] = useState(null);
  const [retryCountdown, setRetryCountdown] = useState(0);

  // Per-proposal input state (override diskon supplier & catatan pengesahan)
  const [discountOverrides, setDiscountOverrides] = useState({});
  const [notesByProposal, setNotesByProposal] = useState({});

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const t = setTimeout(() => setRetryCountdown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [retryCountdown]);

  const loadAlerts = useCallback(async (filter = statusFilter) => {
    setLoading(true);
    try {
      const data = await alertsApi.listAlerts({
        status: filter === "ALL" ? undefined : filter,
        limit: 50,
      });
      const list = Array.isArray(data) ? data : [];
      setAlerts(list);
      if (filter === "OPEN") {
        setUnread(list.length);
      }
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat peringatan margin." });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, setUnread]);

  useEffect(() => {
    loadAlerts(statusFilter);
    masterDataApi
      .listIngredients()
      .then((items) => {
        const map = {};
        (Array.isArray(items) ? items : []).forEach((g) => {
          map[g.id] = g;
        });
        setIngredientsById(map);
      })
      .catch(() => {});
  }, []); // Muat awal

  useEffect(() => {
    return subscribeSse((ev) => {
      if (!ev || !ALERT_SSE_EVENTS.has(ev.event)) return;
      loadAlerts(statusFilter);
    });
  }, [subscribeSse, loadAlerts, statusFilter]);

  const handleApiError = (err, fallback) => {
    if (err?.status === 429) {
      const secs = err.retryAfterSecs || 0;
      if (secs > 0) setRetryCountdown(secs);
      setMsg({
        type: "warn",
        text: `${err.message}${secs > 0 ? ` (tunggu ${secs} detik)` : ""}`,
      });
      return;
    }
    if (err?.status === 409) {
      setMsg({ type: "warn", text: `Konflik: ${err.message}` });
      loadAlerts(statusFilter);
      return;
    }
    setMsg({ type: "err", text: err?.message || fallback });
  };

  const handleApproveProposal = async (alert, proposal) => {
    const label = STRATEGY_LABELS[proposal.strategy_type] || proposal.strategy_type;
    if (
      !window.confirm(
        `Setujui "${label}" untuk menu "${alert.menu_name}"?\n\n` +
          `Proposal lain pada alert ini akan otomatis ditolak dan draf pesan WA siap salin akan dibuat (TIDAK dikirim otomatis).`
      )
    ) {
      return;
    }

    const input = {};
    const note = notesByProposal[proposal.id];
    if (note && note.trim()) {
      input.resolution_note = note.trim();
    }
    if (proposal.strategy_type === "SUPPLIER_NEGOTIATION") {
      const rawDisc = discountOverrides[proposal.id];
      if (rawDisc !== undefined && String(rawDisc).trim() !== "") {
        const normalized = normalizeDecimalString(rawDisc);
        if (normalized === null || normalized.startsWith("-")) {
          setMsg({ type: "err", text: "Diskon supplier harus berupa angka desimal valid (0 sampai < 100)." });
          return;
        }
        input.supplier_discount_pct = normalized;
      }
    }

    setMsg(null);
    setBusyKey(`approve:${proposal.id}`);
    try {
      const res = await alertsApi.approveProposal(alert.id, proposal.id, input);
      const sourceText = res?.draft_generated_by_llm
        ? "Draf WA disusun AI (drafting_agent)."
        : "Draf WA memakai templat deterministik (fallback kuota/LLM).";
      setMsg({
        type: "ok",
        text: `Proposal disetujui (${res?.proposal?.approval_status || "APPROVED"}). ${sourceText} Silakan salin dan kirim manual.`,
      });
      await loadAlerts(statusFilter);
      // Jika filter saat ini OPEN, alert sudah pindah ke RESOLVED — tampilkan detail terbaru bila masih di layar
      if (statusFilter === "OPEN") {
        setStatusFilter("RESOLVED");
        await loadAlerts("RESOLVED");
      }
    } catch (err) {
      handleApiError(err, "Gagal menyetujui proposal.");
    } finally {
      setBusyKey("");
    }
  };

  const handleRejectProposal = async (alert, proposal) => {
    const label = STRATEGY_LABELS[proposal.strategy_type] || proposal.strategy_type;
    if (!window.confirm(`Tolak "${label}" untuk menu "${alert.menu_name}"?`)) {
      return;
    }
    setMsg(null);
    setBusyKey(`reject:${proposal.id}`);
    try {
      await alertsApi.rejectProposal(alert.id, proposal.id);
      setMsg({ type: "ok", text: `Proposal "${label}" ditolak.` });
      await loadAlerts(statusFilter);
    } catch (err) {
      handleApiError(err, "Gagal menolak proposal.");
    } finally {
      setBusyKey("");
    }
  };

  const handleDismissAlert = async (alert) => {
    if (!window.confirm(`Tutup/abaikan peringatan margin untuk "${alert.menu_name}" (${alert.channel})?`)) {
      return;
    }
    setMsg(null);
    setBusyKey(`dismiss:${alert.id}`);
    try {
      await alertsApi.dismissAlert(alert.id);
      setMsg({ type: "ok", text: `Alert untuk "${alert.menu_name}" ditutup (DISMISSED).` });
      await loadAlerts(statusFilter);
    } catch (err) {
      handleApiError(err, "Gagal menutup peringatan margin.");
    } finally {
      setBusyKey("");
    }
  };

  const handleCopyDraft = async (text) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        setMsg({ type: "ok", text: "Draf pesan WhatsApp disalin ke clipboard. Periksa kembali sebelum dikirim manual." });
      } else {
        setMsg({ type: "warn", text: "Clipboard tidak tersedia di browser ini. Silakan salin teks draf secara manual." });
      }
    } catch {
      setMsg({ type: "warn", text: "Gagal menyalin otomatis. Silakan blok & salin teks draf secara manual." });
    }
  };

  return (
    <section aria-label="Insight & Peringatan Margin">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>Insight &amp; Peringatan Margin</h1>
          <small>
            Gerbang persetujuan <b>PENDING_APPROVAL</b> (<code>GET /api/alerts</code>) — draf WA dan perubahan strategi tidak pernah dikirim otomatis.
          </small>
        </div>
        <span className={`rp-badge ${sseStatus === "connected" ? "ok" : "warn"}`}>
          {sseStatus === "connected" ? "Live SSE" : "SSE offline"}
        </span>
      </div>

      {msg && (
        <div className={`rp-alert ${msg.type}`} role="status">
          {msg.text}
          {retryCountdown > 0 && <b> — tunggu {retryCountdown}d.</b>}
        </div>
      )}

      <div className="rp-card">
        <div className="row" style={{ alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div className="row" style={{ gap: 8 }}>
            <label className="rp-field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              Status Alert:
              <select
                style={{ width: "auto", minWidth: 160 }}
                value={statusFilter}
                onChange={(e) => {
                  const next = e.target.value;
                  setStatusFilter(next);
                  loadAlerts(next);
                }}
              >
                <option value="OPEN">OPEN (Perlu Tindakan)</option>
                <option value="RESOLVED">RESOLVED (Disetujui)</option>
                <option value="DISMISSED">DISMISSED (Diabaikan)</option>
                <option value="ALL">Semua Status</option>
              </select>
            </label>
          </div>
          <button type="button" onClick={() => loadAlerts(statusFilter)} disabled={loading}>
            <Icon name="refresh-cw" />
            Muat Ulang
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rp-card">
          <p className="rp-empty">Memuat peringatan margin…</p>
        </div>
      ) : alerts.length === 0 ? (
        <div className="rp-card">
          <p className="rp-empty">
            Tidak ada peringatan margin pada filter <b>{statusFilter}</b>. Peringatan muncul otomatis setelah pembelian bahan menaikkan HPP dan menurunkan margin menu ≥ ambang pengaturan.
          </p>
        </div>
      ) : (
        alerts.map((alert) => {
          const isOpen = alert.status === "OPEN";
          const proposals = Array.isArray(alert.proposals) ? alert.proposals : [];
          const dismissBusy = busyKey === `dismiss:${alert.id}`;

          return (
            <article key={alert.id} className="rp-card">
              <div className="rp-review-head">
                <div>
                  <h2 style={{ fontSize: 17 }}>
                    {alert.menu_name}{" "}
                    <span className="rp-pill-tag">{alert.channel}</span>
                  </h2>
                  <div className="mu" style={{ marginTop: 4 }}>
                    HPP Menu: <b>{formatRupiahString(alert.old_hpp)}</b> → <b>{formatRupiahString(alert.new_hpp)}</b>
                    {" · "}Margin: <b>{formatPercentString(alert.old_margin_pct)}</b> →{" "}
                    <b>{formatPercentString(alert.new_margin_pct)}</b>
                  </div>
                </div>
                <div className="row" style={{ gap: 8 }}>
                  <span className={`rp-badge ${statusBadgeClass(alert.status)}`}>{alert.status}</span>
                  {isOpen && (
                    <button
                      type="button"
                      className="rp-btn-danger"
                      disabled={Boolean(busyKey)}
                      onClick={() => handleDismissAlert(alert)}
                    >
                      {dismissBusy ? "Menutup…" : "Tutup Alert (Dismiss)"}
                    </button>
                  )}
                </div>
              </div>

              <div className="rp-alert" style={{ marginBottom: 12 }}>
                <b>Narasi Analis AI:</b>{" "}
                {alert.narrative ? (
                  <span>{alert.narrative}</span>
                ) : (
                  <span className="mu">Sedang disusun oleh analyst_agent di latar belakang (akan diperbarui otomatis via SSE)…</span>
                )}
              </div>

              <div className="rp-proposal-grid">
                {proposals.map((proposal) => {
                  const isPending = proposal.approval_status === "PENDING_APPROVAL";
                  const isApproved =
                    proposal.approval_status === "APPROVED" || proposal.approval_status === "OVERRIDDEN";
                  const isRejected = proposal.approval_status === "REJECTED";
                  const targetIngId = proposal.simulation_payload?.target_ingredient_id;
                  const supplierWa = targetIngId ? ingredientsById[targetIngId]?.supplier_wa || "" : "";
                  const waUrl = proposal.draft_message
                    ? buildManualWaUrl(proposal.draft_message, supplierWa)
                    : "";

                  return (
                    <div
                      key={proposal.id}
                      className={`rp-proposal-card ${isApproved ? "approved" : isRejected ? "rejected" : ""}`}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6 }}>
                        <b style={{ fontSize: 13 }}>
                          {STRATEGY_LABELS[proposal.strategy_type] || proposal.strategy_type}
                        </b>
                        <span className={`rp-badge ${statusBadgeClass(proposal.approval_status)}`}>
                          {proposal.approval_status}
                        </span>
                      </div>

                      <SimulationSummary proposal={proposal} />

                      {isOpen && isPending && (
                        <div className="rp-form-stack" style={{ marginTop: "auto" }}>
                          {proposal.strategy_type === "SUPPLIER_NEGOTIATION" && (
                            <label className="rp-field">
                              Override Diskon Supplier (%)
                              <input
                                type="text"
                                inputMode="decimal"
                                placeholder={String(proposal.simulation_payload?.discount_pct ?? "10")}
                                value={discountOverrides[proposal.id] ?? ""}
                                onChange={(e) =>
                                  setDiscountOverrides((m) => ({ ...m, [proposal.id]: e.target.value }))
                                }
                                disabled={Boolean(busyKey)}
                              />
                              <small>Opsional, string desimal 0 sampai &lt; 100.</small>
                            </label>
                          )}
                          <label className="rp-field">
                            Catatan Keputusan (opsional)
                            <input
                              type="text"
                              placeholder="Alasan / catatan internal"
                              value={notesByProposal[proposal.id] ?? ""}
                              onChange={(e) =>
                                setNotesByProposal((m) => ({ ...m, [proposal.id]: e.target.value }))
                              }
                              disabled={Boolean(busyKey)}
                            />
                          </label>
                          <div className="rp-actions" style={{ marginTop: 4, justifyContent: "space-between" }}>
                            <button
                              type="button"
                              className="rp-btn-danger"
                              disabled={Boolean(busyKey)}
                              onClick={() => handleRejectProposal(alert, proposal)}
                            >
                              {busyKey === `reject:${proposal.id}` ? "Menolak…" : "Tolak"}
                            </button>
                            <button
                              type="button"
                              className="pri"
                              disabled={Boolean(busyKey) || retryCountdown > 0}
                              onClick={() => handleApproveProposal(alert, proposal)}
                            >
                              {busyKey === `approve:${proposal.id}` ? "Menyetujui…" : "Setujui Proposal"}
                            </button>
                          </div>
                        </div>
                      )}

                      {proposal.draft_message && (
                        <div style={{ marginTop: "auto" }}>
                          <small style={{ display: "block", fontWeight: 600, marginBottom: 4 }}>
                            Draf Pesan WhatsApp {isApproved ? "(Siap kirim manual)" : "(Draf — belum disetujui)"}:
                          </small>
                          <div className="rp-draft-box">{proposal.draft_message}</div>
                          <div className="rp-actions" style={{ marginTop: 8, justifyContent: "flex-start" }}>
                            <button type="button" onClick={() => handleCopyDraft(proposal.draft_message)}>
                              <Icon name="copy" />
                              Salin Draf WA
                            </button>
                            {isApproved && waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  minHeight: 38,
                                  padding: "7px 14px",
                                  borderRadius: 8,
                                  border: "1px solid var(--ok)",
                                  color: "var(--okt)",
                                  textDecoration: "none",
                                  fontWeight: 600,
                                  fontSize: 13,
                                }}
                              >
                                <Icon name="external-link" />
                                Buka WA (Manual)
                              </a>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </article>
          );
        })
      )}
    </section>
  );
}

export default function InsightsPage() {
  const { status } = useAuth();
  if (status !== "authenticated") {
    return <LegacyPage id={PAGE.INSIGHTS} />;
  }
  return <InsightsLive />;
}
