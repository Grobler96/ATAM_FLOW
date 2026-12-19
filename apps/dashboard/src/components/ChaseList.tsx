import { useMemo, useState } from 'react';
import { Button, Panel } from '../ui/primitives';
import { useToast } from '../ui/overlay';
import { chaseList, draftChase } from '../lib/chaseNote';
import type { PoRow } from '../data/types';

// Purchase orders that are late or due within two days, each with a drafted note to the supplier to copy. Nothing is sent from here.
export function ChaseList({ pos }: { pos: readonly PoRow[] }) {
  const toast = useToast(); const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => chaseList(pos), [pos]);
  if (list.length === 0) return null;
  const copy = async (what: string, s: string) => { try { await navigator.clipboard.writeText(s); toast.push({ tone: 'good', title: `${what} copied` }); } catch { toast.push({ tone: 'bad', title: 'Could not copy', body: 'Select the text and copy it by hand.' }); } };
  return (
    <Panel title="Worth chasing" icon="purchasing"><div data-testid="chase-list" className="stack" style={{ gap: 8 }}>
      <p className="dim" style={{ margin: 0 }}>Late deliveries, and ones due in the next two days. Draft a note, copy it, and send it yourself. Nothing is sent from here.</p>
      {list.slice(0, 10).map((c) => { const d = draftChase(c); const isOpen = open === c.po.po_id; return (
        <div key={c.po.po_id} className="stack" style={{ gap: 6 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><span><b>{c.po.po_ref}</b> <span className="dim">{c.po.supplier ?? ''} · {c.why}</span></span><Button size="sm" onClick={() => setOpen(isOpen ? null : c.po.po_id)}>{isOpen ? 'Close' : 'Draft a chase note'}</Button></div>
          {isOpen && <div className="stack" style={{ gap: 6 }}><input className="input" readOnly value={d.subject} aria-label="Subject" /><textarea className="input" rows={7} readOnly value={d.body} aria-label="Message" /><div className="row" style={{ gap: 8 }}><Button variant="primary" onClick={() => copy('Message', d.body)}>Copy message</Button><Button onClick={() => copy('Subject', d.subject)}>Copy subject</Button></div></div>}
        </div>); })}
      {list.length > 10 && <span className="dim">and {list.length - 10} more</span>}
    </div></Panel>
  );
}
