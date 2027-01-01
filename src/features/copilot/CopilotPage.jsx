import React, { useCallback, useEffect, useRef, useState } from "react";
import Icon from "../../components/Icon.jsx";
import LegacyPage from "../../legacy/LegacyPage.jsx";
import { PAGE } from "../../app/navigation.js";
import { useAppActions } from "../../app/AppStore.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import { copilotApi, MAX_COPILOT_MESSAGE_LENGTH } from "../../api/index.js";
import "../auth/auth.css";

const QUICK_PROMPTS = [
  "Ringkas saldo kas, pemasukan, dan pengeluaran bisnis saya saat ini.",
  "Menu mana yang margin atau food cost-nya paling perlu diperhatikan?",
  "Apakah ada peringatan margin terbuka yang harus saya tinjau?",
  "Apakah masih ada transaksi yang menunggu review di staging?",
];

function formatTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

function CopilotLive() {
  const { toggleMenu } = useAppActions();
  const [messages, setMessages] = useState([]);
  const [toolsByMessageId, setToolsByMessageId] = useState({});
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState(null);
  const [retryCountdown, setRetryCountdown] = useState(0);
  const endRef = useRef(null);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const t = setTimeout(() => setRetryCountdown((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [retryCountdown]);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const data = await copilotApi.listMessages({ limit: 100 });
      setMessages(Array.isArray(data) ? data : []);
    } catch (err) {
      setMsg({ type: "err", text: err?.message || "Gagal memuat riwayat percakapan AI Co-Pilot." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: "smooth" });
  }, [messages.length, sending]);

  const sendText = async (raw) => {
    const clean = String(raw || "").trim();
    if (!clean || sending || retryCountdown > 0) return;
    if (clean.length > MAX_COPILOT_MESSAGE_LENGTH) {
      setMsg({ type: "err", text: `Panjang pesan maksimal ${MAX_COPILOT_MESSAGE_LENGTH} karakter.` });
      return;
    }

    setMsg(null);
    setSending(true);
    try {
      const res = await copilotApi.sendMessage(clean);
      setInput("");
      setMessages((prev) => {
        const next = [...prev];
        if (res.user_message) next.push(res.user_message);
        if (res.assistant_message) next.push(res.assistant_message);
        return next;
      });
      if (res.assistant_message?.id && Array.isArray(res.tools_used) && res.tools_used.length > 0) {
        setToolsByMessageId((m) => ({ ...m, [res.assistant_message.id]: res.tools_used }));
      }
    } catch (err) {
      if (err?.status === 429) {
        const secs = err.retryAfterSecs || 0;
        if (secs > 0) setRetryCountdown(secs);
        setMsg({
          type: "warn",
          text: `${err.message}${secs > 0 ? ` (tunggu ${secs} detik)` : ""}`,
        });
      } else {
        setMsg({ type: "err", text: err?.message || "Gagal mengirim pesan ke AI Co-Pilot." });
      }
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendText(input);
  };

  return (
    <section aria-label="AI Co-Pilot">
      <div className="rp-header">
        <button type="button" className="burger" aria-label="Buka menu" onClick={toggleMenu}>
          <Icon name="menu" />
        </button>
        <div className="rp-title">
          <h1>AI Co-Pilot</h1>
          <small>
            Asisten baca-saja (<code>GET / POST /api/copilot/chat</code>) — tidak pernah mengubah transaksi atau mengirim pesan.
          </small>
        </div>
        <button type="button" onClick={loadHistory} disabled={loading || sending}>
          <Icon name="refresh-cw" />
          Muat Riwayat
        </button>
      </div>

      {msg && (
        <div className={`rp-alert ${msg.type}`} role="status">
          {msg.text}
          {retryCountdown > 0 && <b> — tunggu {retryCountdown}d sebelum kirim lagi.</b>}
        </div>
      )}

      <div className="rp-card">
        <div className="rp-chat-box" aria-live="polite">
          {loading ? (
            <p className="rp-empty">Memuat riwayat percakapan…</p>
          ) : messages.length === 0 ? (
            <div className="rp-empty">
              <b>Mulai percakapan dengan AI Co-Pilot</b>
              <p style={{ marginTop: 6 }}>
                Tanyakan ringkasan kas, laba rugi, margin menu, antrean review, atau peringatan margin terbuka.
              </p>
              <div className="row" style={{ justifyContent: "center", marginTop: 14, gap: 8 }}>
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={sending || retryCountdown > 0}
                    onClick={() => sendText(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((item) => {
              const isUser = item.role === "user";
              const tools = toolsByMessageId[item.id] || [];
              return (
                <div key={item.id} className={`rp-chat-bubble ${isUser ? "user" : "assistant"}`}>
                  <div>{item.content}</div>
                  <div className="rp-chat-meta" style={isUser ? { color: "#cfe0f5", justifyContent: "flex-end" } : undefined}>
                    <span>{isUser ? "Anda" : "AI Co-Pilot"}</span>
                    {item.created_at && <span>· {formatTime(item.created_at)}</span>}
                    {!isUser && tools.map((t) => <code key={t} className="rp-pill-tag">{t}</code>)}
                  </div>
                </div>
              );
            })
          )}
          {sending && (
            <div className="rp-chat-bubble assistant">
              <span className="mu">AI Co-Pilot sedang memeriksa data bisnis (baca-saja)…</span>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form onSubmit={handleSubmit} className="rp-form-stack">
          <label className="rp-field">
            Pertanyaan Anda
            <textarea
              rows="2"
              maxLength={MAX_COPILOT_MESSAGE_LENGTH}
              placeholder="Contoh: Ringkas kas masuk dan keluar bulan ini…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendText(input);
                }
              }}
            />
            <small>
              {input.length}/{MAX_COPILOT_MESSAGE_LENGTH} karakter · Tekan Enter untuk kirim, Shift+Enter baris baru.
            </small>
          </label>
          <div className="rp-actions" style={{ marginTop: 4, justifyContent: "space-between" }}>
            <small className="mu">Dibatasi kuota LLM server (HTTP 429 + Retry-After bila terlampaui).</small>
            <button type="submit" className="pri" disabled={sending || !input.trim() || retryCountdown > 0}>
              <Icon name="send" />
              {sending ? "Mengirim…" : retryCountdown > 0 ? `Tunggu ${retryCountdown}d` : "Kirim Pertanyaan"}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}

export default function CopilotPage() {
  const { status } = useAuth();
  if (status !== "authenticated") {
    return <LegacyPage id={PAGE.COPILOT} />;
  }
  return <CopilotLive />;
}
