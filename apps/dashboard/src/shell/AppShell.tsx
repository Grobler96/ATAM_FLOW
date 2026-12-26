import { useCallback, useEffect, useRef, useState } from 'react';
import { useRoleLookup } from './useRoleLookup';
import type { Session } from '@supabase/supabase-js';
import { ToastProvider, Modal } from '../ui/overlay';
import { ContextProvider, useCtx } from '../data/context';
import { navigate, NAV, useRoute } from '../router';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { StatusBar } from './StatusBar';
import { CommandPalette } from './CommandPalette';
import { useRunner } from './useRunner';
import { CreatePoDialog } from '../components/CreatePoDialog';
import { ScanHost } from '../components/ScanHost';
import { DanbotPanel } from '../components/DanbotPanel';
import { SendingPage } from '../pages/Sending';
import { PenPage } from '../pages/Pen';
import { OrderRulesPage } from '../pages/OrderRules';
import { GettingReadyPage } from '../pages/GettingReady';
import { EmbroideryPage } from '../pages/Embroidery';
import { DtfPrintsPage } from '../pages/DtfPrints';
import { DecoratorPrintsPage } from '../pages/DecoratorPrints';
import { UpdateLogPage } from '../pages/UpdateLog';
import { HowToPage } from '../pages/HowTo';
import { SuppliersPage } from '../pages/Suppliers';
import { CutOffBanner } from '../components/CutOffBanner';
import { StockTakesPage } from '../pages/StockTakes';
import { Home } from '../pages/Home';
import { OrdersPage } from '../pages/Orders';
import { MakingPage } from '../pages/Making';
import { StockPage } from '../pages/Stock';
import { PurchasingPage } from '../pages/Purchasing';
import { DecoratorsPage } from '../pages/WithDecorators';
import { BinsPage } from '../pages/Bins';
import { ArtworkPage } from '../pages/Artwork';
import { ExceptionsPage } from '../pages/Exceptions';
import { CreateMovementDialog } from '../components/MovementDialogs';
import { QualityHome } from '../pages/QualityCheck';
import { RecordCheckDialog } from '../components/QualityDialogs';
import { GoodsInPage } from '../pages/GoodsIn';
import { GenerateLabelsDialog } from '../components/GenerateLabelsDialog';
import { CataloguePage } from '../pages/Catalogue';
import { LabelsPage } from '../pages/Labels';
import { AnalyticsPage } from '../pages/Analytics';
import { SettingsPage } from '../pages/Settings';
import { ControlPage } from '../pages/Control';
import { WastePage } from '../pages/Waste';
import { CrewHome } from '../pages/CrewBoard';
import { MyMachinePage } from '../pages/MyMachine';
import { WallPage } from '../pages/WallScreen';
import { XmasBanner, Santa, Snowfall } from '../components/Xmas';
import '../shell/shell.css';

// Opens the purchase order dialog for part of what is needed: one supplier, certain items, or less than the full amount.
interface PoOnly { supplier?: string; skus?: string[]; leaveOut?: Record<string, number> }

export function AppShell({ session }: { session: Session }) {
  const { role, roleStatus, retryRole } = useRoleLookup();
  return <ToastProvider><ContextProvider role={role} email={session.user.email ?? null} roleStatus={roleStatus} retryRole={retryRole}><Frame /></ContextProvider></ToastProvider>;
}

function Frame() {
  const route = useRoute(); const { email } = useCtx(); const runner = useRunner();
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('atamflow.collapsed') === '1'; } catch { return false; } });
  const [mobileOpen, setMobileOpen] = useState(false); const [palette, setPalette] = useState(false); const [poOpen, setPoOpen] = useState(false); const [help, setHelp] = useState(false); const [poPreset, setPoPreset] = useState<string[]>([]); const [poPicks, setPoPicks] = useState<Record<string, string>>({}); const [qcDlg, setQcDlg] = useState<{ orderId?: string } | null>(null); const [moveDlg, setMoveDlg] = useState<{ orders?: string[] } | null>(null); const [labelDlg, setLabelDlg] = useState<{ type?: string; refs?: string[] } | null>(null);
  const [poOnly, setPoOnly] = useState<PoOnly>({});
  const chord = useRef(0);
  useEffect(() => { try { localStorage.setItem('atamflow.collapsed', collapsed ? '1' : '0'); } catch { /* storage unavailable */ } }, [collapsed]);
  useEffect(() => setMobileOpen(false), [route.raw]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement; const typing = t.matches('input, textarea, select, [contenteditable]');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); return; }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/') { e.preventDefault(); setPalette(true); return; }
      if (e.key === '?') { setHelp(true); return; }
      if (e.key === 'g') { chord.current = Date.now(); return; }
      if (Date.now() - chord.current < 900) { const n = NAV.find((x) => x.chord === e.key); if (n) { e.preventDefault(); navigate(n.id === 'home' ? '' : n.id); } chord.current = 0; }
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);

  useEffect(() => { const h = (e: Event) => { const d = (e as CustomEvent<string[] | ({ orders?: string[]; picks?: Record<string, string> } & PoOnly)>).detail; setPoPreset(Array.isArray(d) ? d : d?.orders ?? []); setPoPicks(Array.isArray(d) ? {} : d?.picks ?? {}); setPoOnly(Array.isArray(d) ? {} : { supplier: d?.supplier, skus: d?.skus, leaveOut: d?.leaveOut }); setPoOpen(true); }; window.addEventListener('atamflow:create-po', h); return () => window.removeEventListener('atamflow:create-po', h); }, []);
  useEffect(() => { const h = (e: Event) => setLabelDlg((e as CustomEvent<{ type?: string; refs?: string[] }>).detail ?? {}); window.addEventListener('atamflow:generate-labels', h); return () => window.removeEventListener('atamflow:generate-labels', h); }, []);
  useEffect(() => { const h = (e: Event) => setMoveDlg((e as CustomEvent<{ orders?: string[] }>).detail ?? {}); window.addEventListener('atamflow:send-to-producer', h); return () => window.removeEventListener('atamflow:send-to-producer', h); }, []);
  useEffect(() => { const h = (e: Event) => setQcDlg((e as CustomEvent<{ orderId?: string }>).detail ?? {}); window.addEventListener('atamflow:record-qc', h); return () => window.removeEventListener('atamflow:record-qc', h); }, []);
  const closePalette = useCallback(() => setPalette(false), []);
  const page = route.path[0] ?? 'home';
  return (
    <div className={`app ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'open' : ''}`}>
      <Sidebar route={route} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <div className="main">
        <XmasBanner />
        <TopBar onMenu={() => setMobileOpen((o) => !o)} onCollapse={() => setCollapsed((c) => !c)} onSearch={() => setPalette(true)} onCreatePo={() => { setPoPreset([]); setPoOpen(true); }} onGenerateLabels={() => setLabelDlg({})} onNewMovement={() => setMoveDlg({})} onRun={(d) => void runner.run(d)} running={runner.running} canRun={runner.can} email={email} />
        <main className="content page-in" id="main" key={page}>
          <RoleBanner />
          <CutOffBanner />
          {page === 'home' && <Home />}{page === 'orders' && <OrdersPage route={route} />}{page === 'ih-orders' && <OrdersPage route={route} mode="ih" />}{page === 'tp-orders' && <OrdersPage route={route} mode="tp" />}{page === 'pen' && <PenPage route={route} />}{page === 'rules' && <OrderRulesPage route={route} />}{page === 'preprod' && <GettingReadyPage route={route} />}{page === 'embroidery' && <EmbroideryPage route={route} />}{page === 'dtf-prints' && <DtfPrintsPage route={route} />}{page === 'dtf-3pd' && <DecoratorPrintsPage route={route} />}{page === 'howto' && <HowToPage route={route} />}{page === 'update-log' && <UpdateLogPage route={route} />}{page === 'suppliers' && <SuppliersPage />}{page === 'production' && <MakingPage route={route} />}{page === 'stock' && <StockPage route={route} />}
          {page === 'purchasing' && <PurchasingPage route={route} onCreatePo={() => setPoOpen(true)} />}{page === 'catalogue' && <CataloguePage route={route} />}{page === 'producers' && <DecoratorsPage route={route} />}{page === 'warehouse' && <BinsPage route={route} />}{page === 'dispatch' && <SendingPage route={route} />}{page === 'stocktake' && <StockTakesPage route={route} />}{(page === 'goods-in' || page === 'ih-goods-in') && <GoodsInPage key={route.path[1] ?? ''} startPo={route.path[1]} />}{page === 'quality' && <QualityHome route={route} />}
          {page === 'wall' && <WallPage route={route} />}{page === 'artwork' && <ArtworkPage route={route} />}{page === 'exceptions' && <ExceptionsPage route={route} />}{page === 'labels' && <LabelsPage route={route} />}{page === 'analytics' && <AnalyticsPage />}{page === 'control' && <ControlPage />}{page === 'waste' && <WastePage />}{page === 'crew' && <CrewHome route={route} />}{page === 'floor' && <MyMachinePage route={route} />}{page === 'settings' && <SettingsPage />}
          {!NAV.some((n) => n.id === page) && <div className="state"><h3>Page not found</h3><a href="#/">Back to the Command Centre</a></div>}
        </main>
        <StatusBar />
      </div>
      {palette && <CommandPalette onClose={closePalette} onRun={(d) => void runner.run(d)} canRun={runner.can} onCreatePo={() => setPoOpen(true)} />}
      <ScanHost />
      <Snowfall />
      <Santa />
      <DanbotPanel />
      {poOpen && <CreatePoDialog open onClose={() => { setPoOpen(false); setPoPreset([]); setPoPicks({}); setPoOnly({}); }} presetOrders={poPreset} presetPicks={poPicks} onlySupplier={poOnly.supplier} onlySkus={poOnly.skus} leaveOut={poOnly.leaveOut} />}
      {qcDlg && <RecordCheckDialog orderId={qcDlg.orderId} onClose={() => setQcDlg(null)} />}
      {moveDlg && <CreateMovementDialog onClose={() => setMoveDlg(null)} presetOrders={moveDlg.orders} />}
      {labelDlg && <GenerateLabelsDialog open onClose={() => setLabelDlg(null)} presetType={labelDlg.type} presetRefs={labelDlg.refs} />}
      <Modal open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts">
        <div className="facts" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div><dt>Search / command palette</dt><dd><kbd>/</kbd> or <kbd>Ctrl/⌘</kbd> <kbd>K</kbd></dd></div><div><dt>Close panel</dt><dd><kbd>Esc</kbd></dd></div>
          {NAV.map((n) => <div key={n.id}><dt>Go to {n.label}</dt><dd><kbd>g</kbd> <kbd>{n.chord}</kbd></dd></div>)}
        </div>
      </Modal>
    </div>
  );
}

function RoleBanner() {
  const { roleStatus, retryRole, email } = useCtx();
  if (roleStatus === 'error') return <div className="callout" role="alert" style={{ marginBottom: 12 }}><b>We could not confirm your role.</b> Until we can, buttons that change things are switched off. <button className="btn sm" type="button" onClick={retryRole}>Try again</button> If it keeps happening, reload the page or sign out and back in.</div>;
  if (roleStatus === 'none') return <div className="callout" role="alert" style={{ marginBottom: 12 }}><b>This login has no ATAM_FLOW role{email ? ` (${email})` : ''}.</b> You can look but not change anything. Sign out and sign in with your work email, or ask an admin to give you a role.</div>;
  return null;
}
