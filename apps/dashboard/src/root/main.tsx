import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/chakra-petch/500.css';
import '@fontsource/chakra-petch/700.css';
import '@fontsource-variable/jetbrains-mono';
import './root.css';
import { access, sb } from './client';
import { Console } from './Console';
import { SignIn } from './SignIn';

const LINES = ['ROOT ACCESS', '', 'identity ................. confirmed', 'phone code ............... confirmed', 'opening GO and Flow ...... ok', '', 'WELCOME BACK, BOSS'];
function Boot({ done }: { done: () => void }) {
  const [n, setN] = useState(1);
  useEffect(() => { if (n > LINES.length + 3) { done(); return; } const t = window.setTimeout(() => setN(n + 1), 170); return () => window.clearTimeout(t); }, [n, done]);
  return <button className="boot" onClick={done} aria-label="Skip the opening">{LINES.slice(0, n).join('\n')}</button>;
}
function Root() {
  const [at, setAt] = useState<'checking' | 'out' | 'boot' | 'in'>('checking'); const [notice, setNotice] = useState('');
  // A refresh keeps you in; anything short of a full sign-in goes back to the start.
  useEffect(() => { void (async () => { try { const { data } = await sb.auth.getSession(); if (data.session && (await access()).in) return setAt('in'); if (data.session) await sb.auth.signOut({ scope: 'local' }); } catch { /* show the sign-in page */ } setAt('out'); })(); }, []);
  useEffect(() => { document.title = at === 'in' ? 'ROOT' : 'Sign in'; }, [at]);
  const out = useCallback((why?: string) => { setNotice(why ?? ''); void sb.auth.signOut({ scope: 'local' }); setAt('out'); }, []);
  const enter = useCallback(() => setAt('in'), []);
  if (at === 'checking') return null;
  if (at === 'out') return <SignIn notice={notice} onIn={() => setAt(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'in' : 'boot')} />;
  return at === 'boot' ? <Boot done={enter} /> : <Console out={out} />;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
