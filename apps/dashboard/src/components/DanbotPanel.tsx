import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/api';
import { useRoute } from '../router';
import { askDanbot, badgeCount, configured, SEVERITY_LABEL, type ChatMsg, type Insight } from '../lib/danbot';
import { Reveal, RichText } from './DanbotText';
import './danbot.css';

interface Status { last_watch_at: string | null; last_watch_ok: boolean | null; open_insights: number; urgent_insights: number }

const TILES: { icon: string; title: string; hint: string; say: string }[] = [
  { icon: '◉', title: 'What needs me now', hint: 'The most important things, ranked', say: 'What needs my attention right now?' },
  { icon: '◈', title: 'Orders at risk', hint: 'Anything that could slip this week', say: 'Which orders are at risk this week?' },
  { icon: '◆', title: 'What to buy', hint: 'Shortages and POs that matter today', say: 'What should we buy today?' },
  { icon: '✦', title: 'Do it better', hint: 'Ways to run things more efficiently', say: 'How could we run things better?' }
];

const ago = (iso: string | null): string => {
  if (!iso) return 'not checked yet';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export function DanbotPanel() {
  const route = useRoute();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'chat' | 'ideas'>('chat');
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [insights, setInsights] = useState<Insight[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [fresh, setFresh] = useState(-1);
  const end = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('ui_danbot_insights').select('*').in('status', ['open', 'seen']).limit(60),
      supabase.from('ui_danbot_status').select('*').maybeSingle()
    ]);
    setInsights((a.data ?? []) as Insight[]); setStatus((b.data ?? null) as Status | null);
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 120_000); return () => clearInterval(t); }, [load]);
  const down = useCallback((): void => { end.current?.scrollIntoView({ block: 'end' }); }, []);
  useEffect(() => { down(); }, [msgs, busy, open, tab, down]);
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
    setMsgs((m) => { setFresh(m.length); return [...m, { role: 'assistant', content: a.reply, actions: a.actions }]; });
    setBusy(false); void load();
  }, [busy, msgs, route.raw, load]);

  const submit = () => { const t = text.trim(); if (!t) return; setText(''); void send('chat', t); };
  const mark = async (id: string, st: 'seen' | 'done' | 'dismissed') => {
    setInsights((l) => (st === 'seen' ? l.map((i) => (i.id === id ? { ...i, status: st } : i)) : l.filter((i) => i.id !== id)));
    await supabase.rpc('danbot_set_insight', { p_id: id, p_status: st });
    void load();
  };
  // The lit edge follows the cursor, same as the rest of the Obsidian look.
  const lit = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`); e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
  };

  if (!configured()) return null;
  const n = badgeCount(insights);
  const urgent = insights.filter((i) => i.severity === 'urgent').length;
  const healthy = status?.last_watch_ok !== false;
  const stale = status?.last_watch_at ? Date.now() - new Date(status.last_watch_at).getTime() > 45 * 60000 : true;
  const mood = urgent > 0 ? 'alert' : n > 0 ? 'warn' : 'calm';

  return (
    <>
      <button type="button" className={`dan-fab ${mood}${open ? ' open' : ''}`} onClick={() => setOpen((o) => !o)} aria-label="Ask Danbot" title="Ask Danbot">
        <span className="dan-ring" aria-hidden /><span className="dan-core" aria-hidden><b>D</b></span>
        {n > 0 && <i className="dan-badge">{n > 9 ? '9+' : n}</i>}
      </button>
      {open && (
        <section className="dan-panel" ref={panel} role="dialog" aria-label="Danbot" onMouseMove={lit}>
          <header>
            <div className="dan-orb" aria-hidden><span /></div>
            <div className="dan-title">
              <strong>Danbot</strong>
              <small className={healthy && !stale ? 'live' : 'quiet'}><i />{!status ? 'Watching Flow' : healthy && !stale ? `Watching Flow · checked ${ago(status.last_watch_at)}` : stale ? `Last check ${ago(status.last_watch_at)}` : 'Last check had a problem'}</small>
            </div>
            <button type="button" className="dan-x" onClick={() => setOpen(false)} aria-label="Close">×</button>
            <nav className="dan-tabs">
              <button type="button" className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>Chat</button>
              <button type="button" className={tab === 'ideas' ? 'on' : ''} onClick={() => setTab('ideas')}>Suggests{insights.length > 0 && <i>{insights.length}</i>}</button>
              <span className="dan-slide" data-tab={tab} aria-hidden />
            </nav>
          </header>
          {tab === 'chat' ? (
            <>
              <div className="dan-log">
                {msgs.length === 0 && (
                  <div className="dan-empty">
                    <h3>What can I sort out?</h3>
                    <p>Ask about orders, stock or purchasing. Stuck on something? Tell me and I will do it for you.</p>
                    <button type="button" className="dan-brief" onClick={() => void send('briefing', '')}><span>Give me a briefing</span><em>Everything that matters, in 30 seconds</em></button>
                    <div className="dan-tiles">
                      {TILES.map((t, i) => (
                        <button key={t.title} type="button" className="dan-tile" style={{ '--i': i } as React.CSSProperties} onClick={() => void send('chat', t.say)} onMouseMove={lit}>
                          <span className="ic" aria-hidden>{t.icon}</span><b>{t.title}</b><small>{t.hint}</small>
                        </button>
                      ))}
                    </div>
                    <button type="button" className="dan-stuck" onClick={() => { setText("I'm stuck on: "); }}>I'm stuck, help me →</button>
                  </div>
                )}
                {msgs.map((m, i) => (
                  <div key={i} className={`dan-msg ${m.role}`}>
                    <div className="dan-bubble">{m.role === 'assistant' ? <Reveal text={m.content} animate={i === fresh} onTick={down} /> : <RichText text={m.content} />}</div>
                    {m.actions && m.actions.length > 0 && <div className="dan-did">{m.actions.map((a, j) => <span key={j}>✓ {a.what}</span>)}</div>}
                  </div>
                ))}
                {busy && <div className="dan-msg assistant"><div className="dan-bubble dan-think"><span className="dots"><i /><i /><i /></span><em>Looking through Flow…</em></div></div>}
                <div ref={end} />
              </div>
              <form className="dan-input" onSubmit={(e) => { e.preventDefault(); submit(); }}>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="Ask Danbot, or say what you are stuck on" aria-label="Message Danbot"
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
                <button type="submit" disabled={busy || !text.trim()} aria-label="Send"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>
              </form>
            </>
          ) : (
            <div className="dan-log">
              {insights.length === 0 && <div className="dan-empty"><h3>All quiet</h3><p>Nothing needs you right now. I check Flow every 15 minutes and anything I spot will appear here.</p></div>}
              {[...insights].sort((a, b) => ['urgent', 'warn', 'info', 'good'].indexOf(a.severity) - ['urgent', 'warn', 'info', 'good'].indexOf(b.severity)).map((i, k) => (
                <article key={i.id} className={`dan-card ${i.severity}`} style={{ '--i': k } as React.CSSProperties} onMouseMove={lit}>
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
