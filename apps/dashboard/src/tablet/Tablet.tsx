import { NewYearGreeting } from '../newyear/Greeting';
import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/api';
import { clearCache } from '../data/store';
import { Login } from '../components/Login';
import { ToastProvider } from '../ui/overlay';
import { ContextProvider } from '../data/context';
import { useRoleLookup } from '../shell/useRoleLookup';
import { useRoute } from '../router';
import { Button } from '../ui/primitives';
import { DtfBookInList, DtfBookInPage } from '../pages/DtfBookIn';
import { GoodsInPage } from '../pages/GoodsIn';
import { JobList, JobPage, JobTiles } from './Jobs';
import { PickList, PickPage, PickTile } from './Pick';

// A stripped-down app for the warehouse tablet: no menu, just the jobs the warehouse does. Same sign-in and permissions as the main app.
//   tablet.html#/            the buttons
//   tablet.html#/pick        orders to pick from stock (add /<order number> for one order)
//   tablet.html#/embroidery  embroidery jobs (add /<order number> for one job)
//   tablet.html#/press       DTF jobs to press (add /<order number> for one job)
//   tablet.html#/dtf         DTF orders waiting to be booked in
//   tablet.html#/dtf/<id>    book that DTF order in
//   tablet.html#/goods-in    goods in against a purchase order
export function Tablet() {
  const [session, setSession] = useState<Session | null>(null); const [ready, setReady] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => { if (e === 'SIGNED_OUT') clearCache(); setSession(s); });
    return () => sub.subscription.unsubscribe();
  }, []);
  if (!ready) return <div className="state" role="status" style={{ minHeight: '100vh' }}>Loading…</div>;
  if (!session) return <Login />;
  return <><Signed session={session} /><NewYearGreeting who={session.user.id} /></>;
}

function Signed({ session }: { session: Session }) {
  const { role, roleStatus, retryRole } = useRoleLookup();
  return <ToastProvider><ContextProvider role={role} email={session.user.email ?? null} roleStatus={roleStatus} retryRole={retryRole}><Frame email={session.user.email ?? ''} /></ContextProvider></ToastProvider>;
}

function Frame({ email }: { email: string }) {
  const route = useRoute(); const page = route.path[0] ?? ''; const id = route.path[1];
  return (
    <div className="tablet">
      <header className="tablet-bar"><a className="tablet-home" href="#/" aria-label="Home">ATAM_FLOW · Warehouse</a><span className="grow" /><span className="dim tablet-who">{email}</span>
        <Button variant="ghost" onClick={() => void supabase.auth.signOut()}>Sign out</Button></header>
      <main className="tablet-main">
        {page === '' && <div className="stack" style={{ gap: 16 }}><div className="page-head"><div><h1>What are you doing?</h1></div></div>
          <PickTile />
          <JobTiles />
          <a className="panel tablet-big" href="#/dtf"><b>Book in DTF prints</b><span className="dim">Prints back from the printer</span></a>
          <a className="panel tablet-big" href="#/goods-in"><b>Goods in</b><span className="dim">A delivery against a purchase order</span></a></div>}
        {page === 'pick' && (id ? <PickPage key={id} orderRef={id} /> : <PickList />)}
        {page === 'embroidery' && (id ? <JobPage key={id} craft="embroidery" orderRef={id} /> : <JobList craft="embroidery" />)}
        {page === 'press' && (id ? <JobPage key={id} craft="dtf" orderRef={id} /> : <JobList craft="dtf" />)}
        {page === 'dtf' && !id && <DtfBookInList base="#/dtf" />}
        {page === 'dtf' && id && <DtfBookInPage batchId={id} back="#/dtf" />}
        {page === 'goods-in' && <GoodsInPage key={id ?? ''} tablet startPo={id} />}
        {!['', 'dtf', 'goods-in', 'embroidery', 'press', 'pick'].includes(page) && <div className="state"><h3>Page not found</h3><a href="#/">Back</a></div>}
      </main>
    </div>
  );
}
