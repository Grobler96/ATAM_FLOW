import { useState } from 'react';
import { Button, Field, Panel } from '../../ui/primitives';
import { GARMENT_TYPES } from '../../lib/catalogueBrowse';
import { ownProductRows } from '../../lib/catalogueOwn';
import { useChange } from './shared';

// Our own product, or one no supplier file has: one item is made for each colour and size.
export function AddProduct({ onAdded, onClose }: { onAdded: (sku: string) => void; onClose: () => void }) {
  const { busy, run } = useChange(); const [f, setF] = useState({ name: '', style: '', type: 'T-shirts', colours: '', sizes: 'S, M, L, XL, 2XL' }); const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const made = ownProductRows(f);
  async function save() { setErr(made.error); if (made.error) return; if (await run('catalogue_save_items', { p_rows: made.rows, p_new: true }, made.rows.map((r) => r.sku), `${f.name.trim()} added. Now link a supplier to it.`)) onAdded(made.rows[0].sku); }
  return <Panel title="Add a product" actions={<Button size="sm" variant="ghost" onClick={onClose}>Close</Button>}><form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
    <div className="cat-form"><Field label="Name"><input className="input" value={f.name} onChange={set('name')} /></Field><Field label="Style code"><input className="input" value={f.style} onChange={set('style')} /></Field><Field label="Type"><select className="select" value={f.type} onChange={set('type')}>{GARMENT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field label="Colours, with commas"><input className="input" placeholder="Navy, Black" value={f.colours} onChange={set('colours')} /></Field><Field label="Sizes, with commas"><input className="input" value={f.sizes} onChange={set('sizes')} /></Field></div>
    <div className="row wrap"><span className="dim grow">{made.error ? 'Each colour and size gets its own item code.' : `Makes ${made.rows.length} item${made.rows.length === 1 ? '' : 's'}, for example ${made.rows[0].sku}.`}</span><Button variant="primary" type="submit" disabled={busy}>{busy ? 'Adding…' : 'Add product'}</Button></div>
    {err && <p className="bad" role="alert" style={{ margin: 0 }}>{err}</p>}
  </form></Panel>;
}
