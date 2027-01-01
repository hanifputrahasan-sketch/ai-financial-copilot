import React, { useState } from "react";
import Icon from "../../components/Icon.jsx";
import { useAuth } from "./AuthContext.jsx";
import "./auth.css";

export default function LoginPage() {
  const { envStatus, authError, signIn, signUp, enterDemoPreview } = useAuth();
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");
    setInfoMsg("");

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setErrorMsg("Email dan password wajib diisi.");
      return;
    }
    if (mode === "register" && password.length < 6) {
      setErrorMsg("Password minimal 6 karakter.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "login") {
        await signIn(cleanEmail, password);
      } else {
        const data = await signUp(cleanEmail, password);
        if (!data?.session) {
          setInfoMsg("Pendaftaran berhasil. Silakan cek email Anda untuk konfirmasi lalu masuk.");
          setMode("login");
        }
      }
    } catch (err) {
      setErrorMsg(err?.message || "Gagal memproses autentikasi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rp-auth-wrap">
      <div className="rp-auth-card">
        <div className="rp-auth-brand">
          <span className="rp-mark">
            <Icon name="trending-up" />
          </span>
          <div>
            <h1 style={{ fontSize: 18 }}>AI Financial Co-Pilot</h1>
            <small>Asisten Keuangan &amp; Margin UMKM</small>
          </div>
        </div>

        {!envStatus.configured && (
          <div className="rp-alert warn" role="status">
            <b>Konfigurasi frontend belum lengkap.</b>
            <p style={{ marginTop: 4 }}>
              Salin <code>.env.example</code> menjadi <code>.env.local</code> di root proyek dan isi:{" "}
              <code>{envStatus.missing.join(", ")}</code>. Jangan pernah menaruh{" "}
              <code>service_role</code>, <code>LLM_API_KEY</code>, atau <code>DATABASE_URL</code> di frontend.
            </p>
          </div>
        )}

        {(errorMsg || authError) && (
          <div className="rp-alert err" role="alert">
            {errorMsg || authError}
          </div>
        )}

        {infoMsg && (
          <div className="rp-alert ok" role="status">
            {infoMsg}
          </div>
        )}

        <div className="rp-auth-tabs" role="group" aria-label="Pilih mode autentikasi">
          <button
            type="button"
            aria-pressed={mode === "login"}
            onClick={() => {
              setMode("login");
              setErrorMsg("");
              setInfoMsg("");
            }}
          >
            Masuk
          </button>
          <button
            type="button"
            aria-pressed={mode === "register"}
            onClick={() => {
              setMode("register");
              setErrorMsg("");
              setInfoMsg("");
            }}
          >
            Daftar Akun
          </button>
        </div>

        <form className="rp-form-stack" onSubmit={handleSubmit} noValidate>
          <label className="rp-field">
            Email
            <input
              type="email"
              autoComplete="email"
              placeholder="nama@usaha.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={!envStatus.configured || busy}
              required
            />
          </label>

          <label className="rp-field">
            Password
            <input
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              placeholder="Minimal 6 karakter"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={!envStatus.configured || busy}
              required
            />
          </label>

          <button
            type="submit"
            className="pri"
            disabled={!envStatus.configured || busy}
            style={{ width: "100%", marginTop: 4 }}
          >
            {busy ? "Memproses…" : mode === "login" ? "Masuk" : "Buat Akun Baru"}
          </button>
        </form>

        {!envStatus.configured && (
          <>
            <hr className="rp-divider" />
            <button type="button" onClick={enterDemoPreview} style={{ width: "100%" }}>
              Lanjutkan Pratinjau Demo Lokal (Offline)
            </button>
            <small style={{ display: "block", marginTop: 8, textAlign: "center" }}>
              Mode offline memakai data contoh lokal di browser agar antarmuka tetap dapat dilihat tanpa server.
            </small>
          </>
        )}
      </div>
    </div>
  );
}
