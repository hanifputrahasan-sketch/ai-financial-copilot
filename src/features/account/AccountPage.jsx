import React, { useEffect, useState } from "react";
import Icon from "../../components/Icon.jsx";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import "../auth/auth.css";

function initialsOf(name) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((w) => w[0]?.toUpperCase() || "").join("") || "?";
}

export default function AccountPage() {
  const { toggleMenu } = useAppActions();
  const { status, profile, userEmail, envStatus, refreshProfile, updateProfile, updatePassword, signOut } = useAuth();
  const [fullName, setFullName] = useState(profile?.user?.full_name || "");
  const [busyProfile, setBusyProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busyPw, setBusyPw] = useState(false);
  const [pwMsg, setPwMsg] = useState(null);

  useEffect(() => {
    setFullName(profile?.user?.full_name || "");
  }, [profile?.user?.full_name]);

  useEffect(() => {
    if (status === "authenticated") {
      refreshProfile().catch(() => {});
    }
  }, [status, refreshProfile]);

  const handleSaveName = async (e) => {
    e.preventDefault();
    setProfileMsg(null);
    setBusyProfile(true);
    try {
      await updateProfile({ full_name: fullName.trim() });
      setProfileMsg({ type: "ok", text: "Nama pengguna berhasil diperbarui ke server." });
    } catch (err) {
      setProfileMsg({ type: "err", text: err?.message || "Gagal memperbarui profil akun." });
    } finally {
      setBusyProfile(false);
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ type: "err", text: "Password baru minimal 8 karakter." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ type: "err", text: "Konfirmasi password tidak cocok." });
      return;
    }
    setBusyPw(true);
    try {
      await updatePassword(newPassword);
      setNewPassword("");
      setConfirmPassword("");
      setPwMsg({ type: "ok", text: "Password berhasil diubah melalui Supabase Auth." });
    } catch (err) {
      setPwMsg({ type: "err", text: err?.message || "Gagal mengubah password." });
    } finally {
      setBusyPw(false);
    }
  };

  const displayName = profile?.user?.full_name || userEmail || "Pengguna";

  return (
    <section aria-label="Akun Saya">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>Akun Saya</h1>
          <small>Identitas akun Supabase Auth dan keamanan sesi Anda.</small>
        </div>
        {status === "authenticated" && (
          <button type="button" className="rp-btn-danger" onClick={signOut}>
            <Icon name="log-out" />
            Keluar
          </button>
        )}
      </div>

      {status !== "authenticated" && (
        <div className="rp-alert warn" role="status">
          <b>Mode pratinjau offline.</b>{" "}
          {!envStatus.configured
            ? `Isi .env.local (${envStatus.missing.join(", ")}) untuk menghubungkan Akun Saya ke Supabase Auth dan GET/PATCH /api/profile.`
            : "Masuk terlebih dahulu untuk mengelola akun Anda."}
        </div>
      )}

      <div className="rp-card" style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <div className="rp-avatar">{initialsOf(displayName)}</div>
        <div style={{ marginRight: "auto" }}>
          <h2 style={{ fontSize: 17 }}>{displayName}</h2>
          <p className="mu">{userEmail || "Belum terhubung"}</p>
          <small>Peran: {profile?.user?.role || "owner"}</small>
        </div>
        <span className={`rp-badge ${status === "authenticated" ? "ok" : "warn"}`}>
          {status === "authenticated" ? "Terhubung ke Server" : "Offline"}
        </span>
      </div>

      <div className="rp-card">
        <h2>Informasi Pribadi</h2>
        <p className="rp-desc">Tersimpan langsung melalui backend <code>PATCH /api/profile</code>.</p>
        {profileMsg && (
          <div className={`rp-alert ${profileMsg.type}`} role="status">
            {profileMsg.text}
          </div>
        )}
        <form onSubmit={handleSaveName} className="rp-form-stack">
          <div className="rp-grid">
            <label className="rp-field">
              Nama Lengkap
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nama pemilik / pengguna"
                disabled={status !== "authenticated" || busyProfile}
              />
            </label>
            <label className="rp-field">
              Email
              <input type="email" value={userEmail} readOnly />
              <small>Dikelola oleh Supabase Auth.</small>
            </label>
          </div>
          <div className="rp-actions">
            <button type="submit" className="pri" disabled={status !== "authenticated" || busyProfile}>
              {busyProfile ? "Menyimpan…" : "Simpan Nama"}
            </button>
          </div>
        </form>
      </div>

      <div className="rp-card">
        <h2>Ubah Password</h2>
        <p className="rp-desc">Diproses langsung oleh Supabase Auth (password tidak pernah dikirim ke server aplikasi atau disimpan di localStorage).</p>
        {pwMsg && (
          <div className={`rp-alert ${pwMsg.type}`} role="status">
            {pwMsg.text}
          </div>
        )}
        <form onSubmit={handlePasswordChange} className="rp-form-stack">
          <div className="rp-grid">
            <label className="rp-field">
              Password Baru
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                disabled={status !== "authenticated" || busyPw}
              />
            </label>
            <label className="rp-field">
              Konfirmasi Password Baru
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi password baru"
                disabled={status !== "authenticated" || busyPw}
              />
            </label>
          </div>
          <div className="rp-actions">
            <button type="submit" className="pri" disabled={status !== "authenticated" || busyPw}>
              {busyPw ? "Memproses…" : "Ubah Password"}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
