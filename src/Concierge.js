import React, { useState, useRef, useEffect } from 'react';

// Felcin Concierge — floating in-app AI assistant.
// Renders a brand bubble bottom-right; opens a chat panel that talks to /api/concierge
// (server-side Claude Opus 4.8). Self-gates: pass the signed-in `user` or it renders nothing.
//
// Styles are inline so this drops into any screen without touching App.css.

const BRAND = '#6366f1';
const BRAND_DARK = '#4f46e5';

const GREETING =
  "Hi! I'm the Felcin Concierge. Ask me anything about posting, reels, creator earnings, " +
  "your account or safety — and I'll pass anything I can't fix straight to the team.";

export default function Concierge({ user }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([]); // {role, content}
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef(null);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [msgs, busy, open]);

  if (!user) return null;

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    const next = [...msgs, { role: 'user', content: text }];
    setMsgs(next);
    setInput('');
    setBusy(true);
    try {
      const resp = await fetch('/api/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next, userEmail: user.email || '' }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'bad response');
      const suffix = data.escalated ? "\n\n✅ Passed to our team — they'll follow up." : '';
      setMsgs([...next, { role: 'assistant', content: (data.reply || '') + suffix }]);
    } catch {
      setMsgs([...next, { role: 'assistant', content: "Sorry — I couldn't reach the assistant just now. Please try again in a moment." }]);
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  return (
    <>
      {/* Floating bubble */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label="Open Felcin Concierge"
          style={S.fab}
        >
          <span style={{ fontSize: 26, lineHeight: 1 }}>💬</span>
        </button>
      )}

      {/* Chat panel */}
      {open && (
        <div style={S.panel}>
          <div style={S.header}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 16 }}>✨</span>
              <span style={{ fontWeight: 700, fontSize: 15 }}>Concierge</span>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close" style={S.close}>×</button>
          </div>

          <div ref={bodyRef} style={S.body}>
            <Bubble role="assistant" text={GREETING} />
            {msgs.map((m, i) => <Bubble key={i} role={m.role} text={m.content} />)}
            {busy && <Bubble role="assistant" text="…" muted />}
          </div>

          <div style={S.inputRow}>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Ask the Concierge…"
              rows={1}
              style={S.input}
            />
            <button
              onClick={send}
              disabled={!input.trim() || busy}
              aria-label="Send"
              style={{ ...S.send, opacity: !input.trim() || busy ? 0.4 : 1 }}
            >↑</button>
          </div>
        </div>
      )}
    </>
  );
}

function Bubble({ role, text, muted }) {
  const mine = role === 'user';
  return (
    <div style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
      <div
        style={{
          maxWidth: '82%',
          padding: '9px 12px',
          borderRadius: 14,
          fontSize: 14,
          lineHeight: 1.45,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          background: mine ? BRAND : '#f1f1f4',
          color: mine ? '#fff' : '#1a1a1f',
          borderBottomRightRadius: mine ? 4 : 14,
          borderBottomLeftRadius: mine ? 14 : 4,
          opacity: muted ? 0.6 : 1,
        }}
      >
        {text}
      </div>
    </div>
  );
}

const S = {
  fab: {
    position: 'fixed', right: 20, bottom: 20, zIndex: 1000,
    width: 56, height: 56, borderRadius: 28, border: 'none', cursor: 'pointer',
    background: BRAND, color: '#fff',
    boxShadow: '0 4px 14px rgba(0,0,0,0.25)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  panel: {
    position: 'fixed', right: 20, bottom: 20, zIndex: 1000,
    width: 'min(380px, calc(100vw - 32px))', height: 'min(560px, calc(100vh - 100px))',
    background: '#fff', borderRadius: 16, overflow: 'hidden',
    display: 'flex', flexDirection: 'column',
    boxShadow: '0 12px 40px rgba(0,0,0,0.3)',
  },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '12px 16px', background: BRAND_DARK, color: '#fff',
  },
  close: { background: 'transparent', border: 'none', color: '#fff', fontSize: 24, lineHeight: 1, cursor: 'pointer', padding: 0 },
  body: { flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10, background: '#fafafa' },
  inputRow: { display: 'flex', alignItems: 'flex-end', gap: 8, padding: 12, borderTop: '1px solid #ececf0', background: '#fff' },
  input: {
    flex: 1, resize: 'none', maxHeight: 120, border: '1px solid #d9d9e0', borderRadius: 12,
    padding: '9px 12px', fontSize: 14, fontFamily: 'inherit', outline: 'none',
  },
  send: {
    width: 38, height: 38, borderRadius: 19, border: 'none', cursor: 'pointer',
    background: BRAND, color: '#fff', fontSize: 18, flexShrink: 0,
  },
};
