import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/api';
import { clearCache } from './data/store';
import { Login } from './components/Login';
import { AppShell } from './shell/AppShell';
import { UpdateWatcher } from './components/UpdateWatcher';
import { NewYearGreeting } from './newyear/Greeting';
import { BootIntro, installPointerEffects } from './ui/motion';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => installPointerEffects(), []);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => { if (e === 'SIGNED_OUT') clearCache(); setSession(s); });
    return () => sub.subscription.unsubscribe();
  }, []);
  const page = !ready ? <div className="state" role="status" style={{ minHeight: '100vh' }}>Loading…</div> : !session ? <Login /> : <><AppShell session={session} /><NewYearGreeting who={session.user.id} /></>;
  return <>{page}<UpdateWatcher /><BootIntro /></>;
}
