import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/api';
import { useRoute } from '../router';
import { askDanbot, badgeCount, configured, SEVERITY_LABEL, type ChatMsg, type Insight } from '../lib/danbot';
import './danbot.css';

const STARTERS = ['What needs my attention right now?', 'Which orders are at risk this week?', 'What should we buy today?', 'How could we run things better?'];

export function DanbotPanel() {
  const route = useRoute();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'chat' | 'ideas'>('chat');
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [insights, setInsights] = useState<Insight[]>([]);
  const end = useRef<HTMLDivElement>(null);

  const loadInsights = useCallback(async () => {
    const { data } = await supabase.from('ui_danbot_insights').select('*').in('status', ['open', 'seen']).limit(60);
    setInsights((data ?? []) as Insight[]);
  }, []);
  useEffect(() => { void loadInsights(); const t = setInterval(() => void loadInsights(), 120_000); return () => clearInterval(t); }, [loadInsights]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs, busy, open, tab]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [open]);

  const send = useCallback(async (path: 'chat' | 'briefing', message: string) => {
    if (busy) return;
    const shown = path === 'briefing' ? 'Give me a briefing' : message;
    const history = msgs;
    setMsgs((m) => [...m, { role: 'user', content: shown }]); setBusy(true); setTab('chat');
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    const a = token ? await askDanbot(token, path, message, history, route.raw) : { ok: false, reply: 'You are signed out. Sign in again.', actions: [] };
    setMsgs((m) => [...m, { role: 'assistant', content: a.reply, actions: a.actions }]); setBusy(false);
    void loadInsights();
  }, [busy, msgs, route.raw, loadInsights]);

  const submit = () => { const t = text.trim(); if (!t) return; setText(''); void send('chat', t); };
  const mark = async (id: string, status: 'seen' | 'done' | 'dismissed') => {
    setInsights((l) => (status === 'seen' ? l.map((i) => (i.id === id ? { ...i, status } : i)) : l.filter((i) => i.id !== id)));
    await supabase.rpc('danbot_set_insight', { p_id: id, p_status: status });
  };

  if (!configured()) return null;
  const n = badgeCount(insights);
  return (
    <>
      <button type="button" className="dan-fab" onClick={() => setOpen((o) => !o)} aria-label="Ask Danbot" title="Ask Danbot">
        <span aria-hidden>D</span>{n > 0 && <b className="dan-badge">{n > 9 ? '9+' : n}</b>}
      </button>
      {open && (
        <section className="dan-panel" role="dialog" aria-label="Danbot">
          <header>
            <div><strong>Danbot</strong><small>Watching Flow for you</small></div>
            <div className="dan-tabs">
              <button type="button" className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>Chat</button>
              <button type="button" className={tab === 'ideas' ? 'on' : ''} onClick={() => setTab('ideas')}>Danbot suggests{insights.length > 0 && <i>{insights.length}</i>}</button>
            </div>
            <button type="button" className="dan-x" onClick={() => setOpen(false)} aria-label="Close">×</button>
          </header>
          {tab === 'chat' ? (
            <>
              <div className="dan-log">
                {msgs.length === 0 && (
                  <div className="dan-empty">
                    <p>Ask me anything about orders, stock, purchasing or what to do next. If you are stuck, tell me and I will sort it for you.</p>
                    <button type="button" className="dan-chip big" onClick={() => void send('briefing', '')}>Give me a briefing</button>
                    {STARTERS.map((s) => <button key={s} type="button" className="dan-chip" onClick={() => void send('chat', s)}>{s}</button>)}
                  </div>
                )}
                {msgs.map((m, i) => (
                  <div key={i} className={`dan-msg ${m.role}`}>
                    <div className="dan-bubble">{m.content}</div>
                    {m.actions && m.actions.length > 0 && <div className="dan-did">{m.actions.map((a, j) => <span key={j}>Done: {a.what}</span>)}</div>}
                  </div>
                ))}
                {busy && <div className="dan-msg assistant"><div className="dan-bubble dan-think">Thinking…</div></div>}
                <div ref={end} />
              </div>
              <form className="dan-input" onSubmit={(e) => { e.preventDefault(); submit(); }}>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Ask Danbot, or say what you are stuck on" aria-label="Message Danbot"
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
                <button type="submit" disabled={busy || !text.trim()}>Send</button>
              </form>
            </>
          ) : (
            <div className="dan-log">
              {insights.length === 0 && <div className="dan-empty"><p>Nothing needs you right now. I check Flow every 15 minutes and will put anything here.</p></div>}
              {insights.map((i) => (
                <article key={i.id} className={`dan-card ${i.severity}`}>
                  <span className="dan-tag">{SEVERITY_LABEL[i.severity]}</span>
                  <h4>{i.title}</h4>
                  {i.detail && <p>{i.detail}</p>}
                  {i.why && <p className="why">{i.why}</p>}
                  <div className="dan-actions">
                    {i.suggested?.say && <button type="button" onClick={() => void send('chat', i.suggested!.say!)}>Ask Danbot</button>}
                    <button type="button" onClick={() => void mark(i.id, 'done')}>Done</button>
                    <button type="button" onClick={() => void mark(i.id, 'dismissed')}>Ignore</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
