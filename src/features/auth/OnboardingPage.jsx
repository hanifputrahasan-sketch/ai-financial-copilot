import React, { useState } from "react";
import Icon from "../../components/Icon.jsx";
import { parseRupiahInput, normalizeDecimalString } from "../../api/index.js";
import { useAuth } from "./AuthContext.jsx";
import "./auth.css";

export default function OnboardingPage() {
  const { userEmail, completeOnboarding, signOut } = useAuth();
  const [businessName, setBusinessName] = useState("");
  const [fullName, setFullName] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [logoUrl, setLogoUrl] = useState("");
  const [assumeHpp, setAssumeHpp] = useState(true);
  const [foodCostLowPct, setFoodCostLowPct] = useState("35");
  const [foodCostHighPct, setFoodCostHighPct] = useState("45");
  const [priceSpikeThresholdPct, setPriceSpikeThresholdPct] = useState("30");
  const [confidenceThreshold, setConfidenceThreshold] = useState("0.85");
  const [marginDropAlertPp, setMarginDropAlertPp] = useState("5");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    const cleanName = businessName.trim();
    if (!cleanName) {
      setErrorMsg("Nama bisnis wajib diisi.");
      return;
    }

    const parsedOpening = parseRupiahInput(openingBalance || "0");
    if (parsedOpening === null) {
      setErrorMsg("Format saldo awal tidak valid (contoh: 1000000 atau 1.000.000,50).");
      return;
    }

    const settings = {
      assume_hpp: assumeHpp,
      food_cost_low_pct: normalizeDecimalString(foodCostLowPct),
      food_cost_high_pct: normalizeDecimalString(foodCostHighPct),
      price_spike_threshold_pct: normalizeDecimalString(priceSpikeThresholdPct),
      confidence_threshold: normalizeDecimalString(confidenceThreshold),
      margin_drop_alert_pp: normalizeDecimalString(marginDropAlertPp),
    };

    if (
      settings.food_cost_low_pct === null ||
      settings.food_cost_high_pct === null ||
      settings.price_spike_threshold_pct === null ||
      settings.confidence_threshold === null ||
      settings.margin_drop_alert_pp === null
    ) {
      setErrorMsg("Pastikan seluruh ambang aturan bisnis diisi dengan angka desimal yang valid.");
      return;
    }

    setBusy(true);
    try {
      await completeOnboarding({
        business_name: cleanName,
        full_name: fullName.trim() || undefined,
        logo_url: logoUrl.trim() || undefined,
        opening_balance: parsedOpening,
        settings,
      });
    } catch (err) {
      setErrorMsg(err?.message || "Gagal menyelesaikan onboarding bisnis.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rp-auth-wrap">
      <div className="rp-auth-card wide">
        <div className="rp-auth-brand">
          <span className="rp-mark">
            <Icon name="store" />
          </span>
          <div style={{ marginRight: "auto" }}>
            <h1 style={{ fontSize: 19 }}>Siapkan Profil Bisnis Anda</h1>
            <small>Akun {userEmail || "baru"} belum terhubung ke bisnis mana pun.</small>
          </div>
          <button type="button" onClick={signOut} disabled={busy}>
            Keluar
          </button>
        </div>

        {errorMsg && (
          <div className="rp-alert err" role="alert">
            {errorMsg}
          </div>
        )}

        <form className="rp-form-stack" onSubmit={handleSubmit} noValidate>
          <div className="rp-grid">
            <label className="rp-field">
              Nama Bisnis *
              <input
                type="text"
                placeholder="Contoh: Warung Ayam Geprek Jaya"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                disabled={busy}
                required
              />
            </label>

            <label className="rp-field">
              Nama Lengkap Pemilik
              <input
                type="text"
                placeholder="Contoh: Sari Wulandari"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={busy}
              />
            </label>

            <label className="rp-field">
              Saldo Kas Awal (Rp)
              <input
                type="text"
                inputMode="decimal"
                placeholder="0"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                disabled={busy}
              />
              <small>Dikirim sebagai string desimal akurat ke server.</small>
            </label>

            <label className="rp-field">
              URL Logo (opsional)
              <input
                type="url"
                placeholder="https://..."
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>

          <hr className="rp-divider" />
          <h2>Pengaturan Aturan Keuangan &amp; Review AI</h2>

          <label className="rp-switch-row">
            <div>
              <b>Gunakan asumsi HPP kas</b>
              <small>Pisahkan pembelian bahan baku &amp; kemasan dari beban operasional pada Laba Rugi.</small>
            </div>
            <input
              type="checkbox"
              checked={assumeHpp}
              onChange={(e) => setAssumeHpp(e.target.checked)}
              disabled={busy}
              style={{ width: 18, height: 18 }}
            />
          </label>

          <div className="rp-grid">
            <label className="rp-field">
              Batas Food Cost Rendah (%)
              <input
                type="text"
                inputMode="decimal"
                value={foodCostLowPct}
                onChange={(e) => setFoodCostLowPct(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="rp-field">
              Batas Food Cost Tinggi (%)
              <input
                type="text"
                inputMode="decimal"
                value={foodCostHighPct}
                onChange={(e) => setFoodCostHighPct(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="rp-field">
              Ambang Lonjakan Harga (%)
              <input
                type="text"
                inputMode="decimal"
                value={priceSpikeThresholdPct}
                onChange={(e) => setPriceSpikeThresholdPct(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="rp-field">
              Ambang Confidence OCR (0–1)
              <input
                type="text"
                inputMode="decimal"
                value={confidenceThreshold}
                onChange={(e) => setConfidenceThreshold(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="rp-field">
              Ambang Peringatan Turun Margin (pp)
              <input
                type="text"
                inputMode="decimal"
                value={marginDropAlertPp}
                onChange={(e) => setMarginDropAlertPp(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>

          <div className="rp-actions">
            <button type="submit" className="pri" disabled={busy}>
              {busy ? "Menyimpan…" : "Simpan & Mulai Gunakan Aplikasi"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
