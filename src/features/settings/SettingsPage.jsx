import React, { useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import { normalizeDecimalString } from "../../api/index.js";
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

export default function SettingsPage() {
  const { toggleMenu } = useAppActions();
  const { status, profile, envStatus, sseStatus, refreshProfile, updateProfile } = useAuth();
  const [form, setForm] = useState(() => readSettings(profile?.business?.settings));
  const [theme, setTheme] = useState(() => document.body.dataset.appTheme === "dark" ? "dark" : "light");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    setForm(readSettings(profile?.business?.settings));
  }, [profile?.business?.settings]);

  useEffect(() => {
    if (status === "authenticated") {
      refreshProfile().catch(() => {});
    }
  }, [status, refreshProfile]);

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
          <small>Aturan deterministik review AI, ambang food cost, dan tampilan aplikasi.</small>
        </div>
        <span className={`rp-badge ${sseStatus === "connected" ? "ok" : "warn"}`}>
          {sseLabel}
        </span>
      </div>

      {status !== "authenticated" && (
        <div className="rp-alert warn" role="status">
          <b>Mode pratinjau offline.</b>{" "}
          {!envStatus.configured
            ? `Isi .env.local (${envStatus.missing.join(", ")}) untuk menyimpan pengaturan aturan bisnis ke server.`
            : "Masuk terlebih dahulu untuk mengubah pengaturan server."}
        </div>
      )}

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
    </section>
  );
}
