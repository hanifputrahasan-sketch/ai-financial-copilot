import React, { useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import { formatRupiahString, parseRupiahInput } from "../../api/index.js";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import "../auth/auth.css";

function initialsOf(name) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";
}

export default function BusinessProfilePage() {
  const { toggleMenu } = useAppActions();
  const { status, profile, envStatus, refreshProfile, updateProfile } = useAuth();
  const biz = profile?.business;

  const [name, setName] = useState(biz?.name || "");
  const [logoUrl, setLogoUrl] = useState(biz?.logo_url || "");
  const [openingBalance, setOpeningBalance] = useState(biz?.opening_balance || "0.00");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    setName(biz?.name || "");
    setLogoUrl(biz?.logo_url || "");
    setOpeningBalance(biz?.opening_balance || "0.00");
  }, [biz?.id, biz?.name, biz?.logo_url, biz?.opening_balance]);

  useEffect(() => {
    if (status !== "authenticated") return;
    setLoading(true);
    refreshProfile()
      .catch((err) => setMsg({ type: "err", text: err?.message || "Gagal memuat profil bisnis." }))
      .finally(() => setLoading(false));
  }, [status, refreshProfile]);

  const handleSave = async (e) => {
    e.preventDefault();
    setMsg(null);
    const cleanName = name.trim();
    if (!cleanName) {
      setMsg({ type: "err", text: "Nama bisnis wajib diisi." });
      return;
    }
    const parsedBalance = parseRupiahInput(openingBalance || "0");
    if (parsedBalance === null) {
      setMsg({ type: "err", text: "Format saldo awal tidak valid (contoh: 1000000 atau 1.000.000,50)." });
      return;
    }

    setBusy(true);
    try {
      await updateProfile({
        name: cleanName,
        logo_url: logoUrl.trim(),
        opening_balance: parsedBalance,
      });
      setMsg({ type: "ok", text: "Profil bisnis tersimpan ke PostgreSQL." });
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal menyimpan profil bisnis." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Profil Bisnis">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>Profil Bisnis</h1>
          <small>Terhubung ke <code>GET / PATCH /api/profile</code>.</small>
        </div>
        <span className={`rp-badge ${status === "authenticated" ? "ok" : "warn"}`}>
          {loading ? "Memuat…" : status === "authenticated" ? "Data Live" : "Offline"}
        </span>
      </div>

      {status !== "authenticated" && (
        <div className="rp-alert warn" role="status">
          <b>Mode pratinjau offline.</b>{" "}
          {!envStatus.configured
            ? `Isi .env.local (${envStatus.missing.join(", ")}) untuk membaca dan mengubah profil bisnis dari backend.`
            : "Masuk terlebih dahulu untuk melihat profil bisnis Anda."}
        </div>
      )}

      <div className="rp-card" style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <div className="rp-avatar square">
          {logoUrl.trim() ? <img src={logoUrl.trim()} alt="Logo bisnis" /> : initialsOf(name || "Bisnis")}
        </div>
        <div>
          <h2 style={{ fontSize: 17 }}>{name || "Nama bisnis belum diisi"}</h2>
          <p className="mu">Saldo kas awal: <b>{formatRupiahString(biz?.opening_balance ?? "0.00")}</b></p>
          {biz?.id && <small>ID Bisnis: <code>{biz.id}</code></small>}
        </div>
      </div>

      <div className="rp-card">
        <h2>Informasi &amp; Saldo Awal</h2>
        <p className="rp-desc">Saldo kas awal dikirim sebagai string desimal untuk akurasi penuh (tanpa float JS).</p>

        {msg && (
          <div className={`rp-alert ${msg.type}`} role="status">
            {msg.text}
          </div>
        )}

        <form onSubmit={handleSave} className="rp-form-stack">
          <div className="rp-grid">
            <label className="rp-field">
              Nama Bisnis *
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={status !== "authenticated" || busy}
                required
              />
            </label>

            <label className="rp-field">
              Saldo Kas Awal (Rp)
              <input
                type="text"
                inputMode="decimal"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                disabled={status !== "authenticated" || busy}
              />
              <small>Pratinjau: {formatRupiahString(parseRupiahInput(openingBalance))}</small>
            </label>

            <label className="rp-field" style={{ gridColumn: "1 / -1" }}>
              URL Logo Bisnis (opsional)
              <input
                type="url"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://..."
                disabled={status !== "authenticated" || busy}
              />
            </label>
          </div>

          <div className="rp-actions">
            <button
              type="button"
              disabled={status !== "authenticated" || busy}
              onClick={() => {
                setName(biz?.name || "");
                setLogoUrl(biz?.logo_url || "");
                setOpeningBalance(biz?.opening_balance || "0.00");
                setMsg(null);
              }}
            >
              Batalkan
            </button>
            <button type="submit" className="pri" disabled={status !== "authenticated" || busy}>
              {busy ? "Menyimpan…" : "Simpan Perubahan"}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
