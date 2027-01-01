import React, { useCallback, useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import { auditApi, normalizeDecimalString } from "../../api/index.js";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import "../auth/auth.css";

const DEFAULT_SETTINGS = {
  assume_hpp: true,
  food_cost_low_pct: "35",
  food_cost_high_pct: "45",
  price_spike_threshold_pct: "30",
  confidence_threshold: "0.85",
  margin_drop_alert_pp: "5",
};

const ENTITY_TYPE_OPTIONS = [
  "",
  "business",
  "ingredient",
  "menu_item",
  "recipe",
  "raw_document",
  "staging_transaction",
  "margin_alert",
  "action_proposal",
  "copilot_message",
];

function readSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    assume_hpp: typeof s.assume_hpp === "boolean" ? s.assume_hpp : DEFAULT_SETTINGS.assume_hpp,
    food_cost_low_pct: s.food_cost_low_pct != null ? String(s.food_cost_low_pct) : DEFAULT_SETTINGS.food_cost_low_pct,
    food_cost_high_pct: s.food_cost_high_pct != null ? String(s.food_cost_high_pct) : DEFAULT_SETTINGS.food_cost_high_pct,
    price_spike_threshold_pct: s.price_spike_threshold_pct != null ? String(s.price_spike_threshold_pct) : DEFAULT_SETTINGS.price_spike_threshold_pct,
    confidence_threshold: s.confidence_threshold != null ? String(s.confidence_threshold) : DEFAULT_SETTINGS.confidence_threshold,
    margin_drop_alert_pp: s.margin_drop_alert_pp != null ? String(s.margin_drop_alert_pp) : DEFAULT_SETTINGS.margin_drop_alert_pp,
  };
}

function formatTimestamp(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("id-ID", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

export default function SettingsPage() {
  const { toggleMenu } = useAppActions();
  const { status, profile, envStatus, sseStatus, refreshProfile, updateProfile } = useAuth();

  const [tab, setTab] = useState("rules"); // "rules" | "audit"
  const [form, setForm] = useState(() => readSettings(profile?.business?.settings));
  const [theme, setTheme] = useState(() => (document.body.dataset.appTheme === "dark" ? "dark" : "light"));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  // Audit Logs state (read-only)
  const [auditFilters, setAuditFilters] = useState({ entity_type: "", entity_id: "", limit: "50" });
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");
  const [expandedAuditId, setExpandedAuditId] = useState(null);

  useEffect(() => {
    setForm(readSettings(profile?.business?.settings));
  }, [profile?.business?.settings]);

  useEffect(() => {
    if (status === "authenticated") {
      refreshProfile().catch(() => {});
    }
  }, [status, refreshProfile]);

  const loadAuditLogs = useCallback(async (filters = auditFilters) => {
    if (status !== "authenticated") return;
    setAuditLoading(true);
    setAuditError("");
    try {
      const data = await auditApi.listAuditLogs({
        entity_type: filters.entity_type || undefined,
        entity_id: filters.entity_id || undefined,
        limit: filters.limit || "50",
      });
      setAuditLogs(Array.isArray(data) ? data : []);
    } catch (err) {
      setAuditError(err?.message || "Gagal memuat audit logs.");
    } finally {
      setAuditLoading(false);
    }
  }, [status, auditFilters]);

  useEffect(() => {
    if (tab === "audit" && status === "authenticated") {
      loadAuditLogs(auditFilters);
    }
  }, [tab, status]); // Muat saat tab Audit Logs dibuka

  const applyTheme = (next) => {
    setTheme(next);
    document.body.dataset.appTheme = next;
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setMsg(null);
    const payload = {
      assume_hpp: form.assume_hpp,
      food_cost_low_pct: normalizeDecimalString(form.food_cost_low_pct),
      food_cost_high_pct: normalizeDecimalString(form.food_cost_high_pct),
      price_spike_threshold_pct: normalizeDecimalString(form.price_spike_threshold_pct),
      confidence_threshold: normalizeDecimalString(form.confidence_threshold),
      margin_drop_alert_pp: normalizeDecimalString(form.margin_drop_alert_pp),
    };
    if (
      payload.food_cost_low_pct === null ||
      payload.food_cost_high_pct === null ||
      payload.price_spike_threshold_pct === null ||
      payload.confidence_threshold === null ||
      payload.margin_drop_alert_pp === null
    ) {
      setMsg({ type: "err", text: "Semua nilai ambang harus berupa angka desimal valid." });
      return;
    }

    setBusy(true);
    try {
      await updateProfile({ settings: payload });
      setMsg({ type: "ok", text: "Pengaturan aturan bisnis berhasil disimpan ke server." });
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal menyimpan pengaturan." });
    } finally {
      setBusy(false);
    }
  };

  const sseLabel = {
    connected: "SSE Terhubung",
    connecting: "SSE Menghubungkan…",
    reconnecting: "SSE Menyambung Ulang…",
    disconnected: "SSE Terputus",
  }[sseStatus] || sseStatus;

  return (
    <section aria-label="Pengaturan">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>Pengaturan</h1>
          <small>Aturan deterministik review AI, ambang food cost, tampilan, dan Audit Logs (read-only).</small>
        </div>
        <span className={`rp-badge ${sseStatus === "connected" ? "ok" : "warn"}`}>
          {sseLabel}
        </span>
      </div>

      {status !== "authenticated" && (
        <div className="rp-alert warn" role="status">
          <b>Mode pratinjau offline.</b>{" "}
          {!envStatus.configured
            ? `Isi .env.local (${envStatus.missing.join(", ")}) untuk menyimpan pengaturan aturan bisnis dan melihat Audit Logs dari server.`
            : "Masuk terlebih dahulu untuk mengubah pengaturan server."}
        </div>
      )}

      <div className="rp-tabs" role="tablist" aria-label="Tab Pengaturan">
        <button type="button" role="tab" aria-selected={tab === "rules"} onClick={() => setTab("rules")}>
          Aturan &amp; Tampilan
        </button>
        <button type="button" role="tab" aria-selected={tab === "audit"} onClick={() => setTab("audit")}>
          Audit Logs (Read-Only)
        </button>
      </div>

      {tab === "rules" && (
        <>
          <div className="rp-card">
            <h2>Aturan Keuangan &amp; Gerbang Review AI</h2>
            <p className="rp-desc">Disimpan ke <code>businesses.settings</code> melalui <code>PATCH /api/profile</code>.</p>

            {msg && (
              <div className={`rp-alert ${msg.type}`} role="status">
                {msg.text}
              </div>
            )}

            <form onSubmit={handleSave} className="rp-form-stack">
              <label className="rp-switch-row">
                <div>
                  <b>Gunakan asumsi HPP kas</b>
                  <small>Saat aktif, kategori Bahan baku &amp; Kemasan dihitung sebagai <code>hpp_kas</code> pada Laporan Laba Rugi.</small>
                </div>
                <input
                  type="checkbox"
                  checked={form.assume_hpp}
                  onChange={(e) => setForm((f) => ({ ...f, assume_hpp: e.target.checked }))}
                  disabled={status !== "authenticated" || busy}
                  style={{ width: 18, height: 18 }}
                />
              </label>

              <div className="rp-grid">
                <label className="rp-field">
                  Food Cost Terkendali (≤ %)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.food_cost_low_pct}
                    onChange={(e) => setForm((f) => ({ ...f, food_cost_low_pct: e.target.value }))}
                    disabled={status !== "authenticated" || busy}
                  />
                </label>
                <label className="rp-field">
                  Food Cost Tinggi (&gt; %)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.food_cost_high_pct}
                    onChange={(e) => setForm((f) => ({ ...f, food_cost_high_pct: e.target.value }))}
                    disabled={status !== "authenticated" || busy}
                  />
                </label>
                <label className="rp-field">
                  Ambang PRICE_SPIKE (%)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.price_spike_threshold_pct}
                    onChange={(e) => setForm((f) => ({ ...f, price_spike_threshold_pct: e.target.value }))}
                    disabled={status !== "authenticated" || busy}
                  />
                </label>
                <label className="rp-field">
                  Ambang LOW_CONFIDENCE (0–1)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.confidence_threshold}
                    onChange={(e) => setForm((f) => ({ ...f, confidence_threshold: e.target.value }))}
                    disabled={status !== "authenticated" || busy}
                  />
                </label>
                <label className="rp-field">
                  Ambang Margin Alert (pp)
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.margin_drop_alert_pp}
                    onChange={(e) => setForm((f) => ({ ...f, margin_drop_alert_pp: e.target.value }))}
                    disabled={status !== "authenticated" || busy}
                  />
                  <small>Memicu <code>margin_alerts</code> &amp; 3 proposal saat margin turun ≥ nilai ini.</small>
                </label>
              </div>

              <div className="rp-actions">
                <button
                  type="button"
                  disabled={status !== "authenticated" || busy}
                  onClick={() => setForm(DEFAULT_SETTINGS)}
                >
                  Reset Default
                </button>
                <button type="submit" className="pri" disabled={status !== "authenticated" || busy}>
                  {busy ? "Menyimpan…" : "Simpan Pengaturan"}
                </button>
              </div>
            </form>
          </div>

          <div className="rp-card">
            <h2>Tampilan</h2>
            <p className="rp-desc">Preferensi tema lokal sesi browser.</p>
            <div className="row">
              <button type="button" aria-pressed={theme === "light"} className={theme === "light" ? "pri" : ""} onClick={() => applyTheme("light")}>
                <Icon name="sun" />
                Terang
              </button>
              <button type="button" aria-pressed={theme === "dark"} className={theme === "dark" ? "pri" : ""} onClick={() => applyTheme("dark")}>
                <Icon name="moon" />
                Gelap
              </button>
            </div>
          </div>
        </>
      )}

      {tab === "audit" && (
        <div className="rp-card">
          <h2>Audit Logs (Append-Only, Read-Only)</h2>
          <p className="rp-desc">
            Jejak tindakan <code>HUMAN</code>, <code>AGENT</code>, dan <code>SYSTEM</code> dari <code>GET /api/audit-logs</code>.
            Backend mendukung filter <code>entity_type</code>, <code>entity_id</code> (UUID), dan <code>limit</code> (maks. 200).
          </p>

          {auditError && (
            <div className="rp-alert err" role="alert">
              {auditError}
            </div>
          )}

          <form
            className="row"
            style={{ alignItems: "flex-end", gap: 10, marginBottom: 14 }}
            onSubmit={(e) => {
              e.preventDefault();
              loadAuditLogs(auditFilters);
            }}
          >
            <label className="rp-field" style={{ minWidth: 180 }}>
              Entity Type
              <select
                value={auditFilters.entity_type}
                onChange={(e) => setAuditFilters((f) => ({ ...f, entity_type: e.target.value }))}
                disabled={status !== "authenticated"}
              >
                {ENTITY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt || "all"} value={opt}>
                    {opt || "Semua entity_type"}
                  </option>
                ))}
              </select>
            </label>
            <label className="rp-field" style={{ minWidth: 220, flex: 1 }}>
              Entity ID (UUID opsional)
              <input
                type="text"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                value={auditFilters.entity_id}
                onChange={(e) => setAuditFilters((f) => ({ ...f, entity_id: e.target.value }))}
                disabled={status !== "authenticated"}
              />
            </label>
            <label className="rp-field" style={{ width: 90 }}>
              Limit
              <input
                type="number"
                min="1"
                max="200"
                value={auditFilters.limit}
                onChange={(e) => setAuditFilters((f) => ({ ...f, limit: e.target.value }))}
                disabled={status !== "authenticated"}
              />
            </label>
            <button type="submit" className="pri" disabled={status !== "authenticated" || auditLoading}>
              {auditLoading ? "Memuat…" : "Filter"}
            </button>
          </form>

          {status !== "authenticated" ? (
            <p className="rp-empty">Masuk terlebih dahulu untuk melihat Audit Logs dari server.</p>
          ) : auditLoading ? (
            <p className="rp-empty">Memuat audit logs…</p>
          ) : auditLogs.length === 0 ? (
            <p className="rp-empty">Belum ada catatan audit pada filter ini.</p>
          ) : (
            <div className="rp-table-wrap">
              <table className="rp-table">
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Actor</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => {
                    const expanded = expandedAuditId === log.id;
                    return (
                      <React.Fragment key={log.id}>
                        <tr>
                          <td style={{ whiteSpace: "nowrap" }}>{formatTimestamp(log.created_at)}</td>
                          <td>
                            <span className={`rp-badge ${log.actor_type === "AGENT" ? "warn" : log.actor_type === "HUMAN" ? "ok" : ""}`}>
                              {log.actor_type}
                            </span>
                          </td>
                          <td><code>{log.action}</code></td>
                          <td>
                            <b>{log.entity_type}</b>
                            <small style={{ display: "block" }}><code>{log.entity_id}</code></small>
                          </td>
                          <td>
                            <button
                              type="button"
                              style={{ minHeight: 28, padding: "2px 10px", fontSize: 12 }}
                              onClick={() => setExpandedAuditId(expanded ? null : log.id)}
                            >
                              {expanded ? "Tutup" : "Lihat JSON"}
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr>
                            <td colSpan={5}>
                              {log.before_state && (
                                <div>
                                  <small><b>Before:</b></small>
                                  <pre className="rp-json-pre">{JSON.stringify(log.before_state, null, 2)}</pre>
                                </div>
                              )}
                              {log.after_state && (
                                <div style={{ marginTop: log.before_state ? 8 : 0 }}>
                                  <small><b>After:</b></small>
                                  <pre className="rp-json-pre">{JSON.stringify(log.after_state, null, 2)}</pre>
                                </div>
                              )}
                              {!log.before_state && !log.after_state && <small className="mu">Tidak ada snapshot state.</small>}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
