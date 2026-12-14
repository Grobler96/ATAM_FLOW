import { useEffect, useState } from 'react';
import { extOf, signedUrl } from '../lib/artworkFiles';
import { renderDstPng } from '../lib/dstPreview';

const IMG = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const cache = new Map<string, string | null>();
// A small picture of a stored artwork file: the image itself for a picture file, or the stitches drawn for a .dst. Anything else shows its file type.
// Used wherever a design is listed so it can be recognised at a glance. Read-only.
export async function previewOf(path: string): Promise<string | null> {
  if (cache.has(path)) return cache.get(path) ?? null;
  const ext = extOf(path); let out: string | null = null;
  try {
    const url = await signedUrl(path);
    if (url && IMG.includes(ext)) out = url;
    else if (url && ext === 'dst') { const r = await fetch(url); if (r.ok) out = renderDstPng(new Uint8Array(await r.arrayBuffer())); }
  } catch { out = null; }
  if (out && !out.startsWith('data:')) { setTimeout(() => cache.delete(path), 4 * 60 * 1000); } // signed links expire; pictures drawn here do not
  cache.set(path, out); return out;
}
export function ArtThumb({ path, size = 48, label }: { path: string | null | undefined; size?: number; label?: string }) {
  const [src, setSrc] = useState<string | null>(null); const [done, setDone] = useState(false);
  useEffect(() => { let live = true; setSrc(null); setDone(false); if (!path) { setDone(true); return; } void previewOf(path).then((u) => { if (live) { setSrc(u); setDone(true); } }); return () => { live = false; }; }, [path]);
  const box = { width: size, height: size, borderRadius: 6, border: '1px solid var(--border)', background: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flex: 'none' } as const;
  if (src) return <span style={box}><img src={src} alt={label ?? 'Design preview'} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /></span>;
  return <span style={{ ...box, background: 'var(--surface-2, #f3f4f6)', color: '#6b7280', fontSize: 10, fontWeight: 600 }} title={done ? 'No picture available for this file type' : 'Loading'}>{done ? (path ? extOf(path).toUpperCase() || 'FILE' : '—') : ''}</span>;
}
