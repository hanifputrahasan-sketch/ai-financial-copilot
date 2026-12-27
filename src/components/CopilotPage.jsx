import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import {
  answerCopilotQuestion,
  buildBusinessFacts,
  COPILOT_QUESTIONS,
  COPILOT_QUESTION_LIST,
  COPILOT_TITLES,
} from '../services/copilotService';
import { clock, esc, rp } from '../utils/formatters';

const STORAGE_KEY = 'copilot-chats';

export function CopilotPage({ transactions, menus, onToast }) {
  const [chats, setChats] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (Array.isArray(saved)) return saved;
    } catch {
      // ignore
    }
    const facts = buildBusinessFacts(transactions, menus);
    return [[0, '2026-12-26'], [3, '2026-12-25'], [6, '2026-12-21'], [9, '2026-12-10']].map(([k, d], i) => ({
      id: i + 1,
      title: COPILOT_TITLES[k],
      d,
      m: [
        { u: 1, t: COPILOT_QUESTION_LIST[k], w: '09.00' },
        { ...answerCopilotQuestion(COPILOT_QUESTION_LIST[k], facts), w: '09.00' },
      ],
    }));
  });
  const [cur, setCur] = useState(null);
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState(true);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
    } catch {
      // ignore
    }
  }, [chats]);

  const activeChat = chats.find((x) => x.id === cur);
  const facts = buildBusinessFacts(transactions, menus);

  const send = (q) => {
    const clean = q.trim();
    if (!clean || busy) return;
    let chatId = cur;
    let nextChats = [...chats];
    if (!chatId) {
      const k = COPILOT_QUESTION_LIST.indexOf(clean);
      const newChat = { id: Date.now(), title: COPILOT_TITLES[k] || clean.slice(0, 40), d: '2026-12-26', m: [] };
      nextChats = [newChat, ...nextChats];
      chatId = newChat.id;
      setCur(chatId);
    }
    nextChats = nextChats.map((c) => (c.id === chatId ? { ...c, m: [...c.m, { u: 1, t: clean, w: clock() }] } : c));
    setChats(nextChats);
    setDraft('');
    setBusy(true);

    setTimeout(() => {
      const reply = answerCopilotQuestion(clean, facts);
      setChats((prev) =>
        prev.map((c) => (c.id === chatId ? { ...c, m: [...c.m, { ...reply, w: clock() }] } : c))
      );
      setBusy(false);
    }, 600);
  };

  return (
    <>
      <header>
        <button type="button" className="burger" aria-label="Buka menu" onClick={() => document.body.classList.toggle('open')}><Icon name="menu" /></button>
        <div className="title">
          <h1>AI Co-Pilot</h1>
          <small>Asisten cerdas untuk membantu Anda memahami dan mengembangkan bisnis.</small>
        </div>
        <span className="sim">AI Prototype</span>
        <button type="button" className="wide" onClick={() => setSide((s) => !s)}>{side ? 'Sembunyikan' : 'Tampilkan'} panel</button>
        <button type="button" className="pri" onClick={() => { setCur(null); setDraft(''); }}><Icon name="plus" />Percakapan baru</button>
      </header>

      <div className={`cp ${side ? '' : 'solo'}`}>
        <section className="chat">
          <div className="msgs" aria-live="polite">
            {activeChat ? (
              <>
                {activeChat.m.map((m, idx) =>
                  m.u ? (
                    <div className="me" key={idx}>
                      <div>{esc(m.t)}</div>
                      <small>{m.w}</small>
                    </div>
                  ) : (
                    <div className="bot" key={idx}>
                      <span className="av"><Icon name="sparkles" /></span>
                      <div>
                        <small>AI Co-Pilot, {m.w}, respons simulasi</small>
                        <p>{esc(m.t)}</p>
                        {m.sum?.length > 0 && (
                          <>
                            <h2>Ringkasan Analisis</h2>
                            {m.sum.map(([k, v]) => (
                              <div className="li" key={k}><span>{k}</span><span>{esc(v)}</span></div>
                            ))}
                          </>
                        )}
                        {m.rec?.length > 0 && (
                          <>
                            <h2>Rekomendasi</h2>
                            <ul>{m.rec.map((r) => <li key={r}>{esc(r)}</li>)}</ul>
                          </>
                        )}
                      </div>
                    </div>
                  )
                )}
                {busy && <p className="mu">Simulasi AI sedang menyusun jawaban…</p>}
              </>
            ) : (
              <>
                <div className="hello">
                  <span className="av"><Icon name="sparkles" /></span>
                  <p>Halo! Saya AI Co-Pilot Anda. Saya siap membantu memahami kondisi keuangan dan memberikan insight untuk bisnis Kedai Rasa Nusantara.</p>
                  <h1>Apa yang ingin Anda ketahui tentang bisnis hari ini?</h1>
                  <p className="mu">Jawaban di prototype ini adalah simulasi dari data contoh.</p>
                </div>
                <div className="qg">
                  {Object.entries(COPILOT_QUESTIONS).map(([k, list]) => (
                    <div key={k}>
                      <h2>{k}</h2>
                      <div className="chips">
                        {list.map((q) => (
                          <button type="button" key={q} onClick={() => send(q)}>{q}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <form className="comp" onSubmit={(e) => { e.preventDefault(); send(draft); }}>
            <textarea
              rows="2"
              maxLength="300"
              aria-label="Pesan"
              placeholder="Tanyakan sesuatu tentang bisnis Anda..."
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send(draft);
                }
              }}
            />
            <div className="row">
              <button type="button" aria-label="Lampiran" onClick={() => onToast?.('Lampiran belum tersedia di prototype.')}><Icon name="paperclip" /></button>
              <button type="button" onClick={() => setDraft('')}>Hapus</button>
              <small style={{ marginRight: 'auto' }}>{draft.length}/300</small>
              <button type="submit" className="pri" disabled={busy}><Icon name="send" />Kirim</button>
            </div>
          </form>
        </section>

        {side && (
          <div className="info">
            <details open className="cx">
              <summary>Konteks bisnis</summary>
              <b>Kedai Rasa Nusantara</b>
              {[
                ['Periode data', '1–26 Des 2026'],
                ['Total pendapatan', rp(facts.A.inc)],
                ['Total pengeluaran', rp(facts.A.out)],
                ['Laba bersih (estimasi)', rp(facts.A.inc - facts.A.out)],
                ['Jumlah transaksi', facts.r.length],
              ].map(([k, v]) => (
                <div className="li" key={k}><span>{k}</span><b>{v}</b></div>
              ))}
            </details>
          </div>
        )}
      </div>
    </>
  );
}
