import { useEffect, useRef, useState } from 'react';
import { Garment } from '../catalogue/Garment';
import { previewOf } from '../ArtThumb';
import { spot, type Design } from '../../lib/designs';
import type { Garments } from '../../lib/orderBoard';

// The picture of a design, fetched only once it is near the screen. If Flow does not hold the file, DecoNetwork's small picture is used.
function usePic(path: string | null | undefined, thumb: string | null | undefined) {
  const box = useRef<HTMLSpanElement>(null); const [src, setSrc] = useState<string | null>(null); const [done, setDone] = useState(false);
  useEffect(() => {
    setSrc(null); setDone(false); const el = box.current; if (!el) return; let live = true; const end = (u: string | null) => { if (live) { setSrc(u ?? thumb ?? null); setDone(true); } };
    const seen = new IntersectionObserver((e) => { if (!e.some((x) => x.isIntersecting)) return; seen.disconnect(); if (path) void previewOf(path).then(end); else end(null); }, { rootMargin: '200px' });
    seen.observe(el); return () => { live = false; seen.disconnect(); };
  }, [path, thumb]);
  return { box, src, done, lost: () => setSrc((s) => (s && thumb && s !== thumb ? thumb : null)) };
}
export function DesignPic({ path, thumb }: { path: string | null | undefined; thumb?: string | null }) {
  const p = usePic(path, thumb);
  return <span ref={p.box} className="art-pic">{p.src ? <img src={p.src} alt="" onError={p.lost} /> : p.done ? 'No picture' : ''}</span>;
}
export function OnGarment({ design, garment, height = 250 }: { design?: Pick<Design, 'path' | 'thumb' | 'area'>; garment: Garments | undefined; height?: number }) {
  const p = usePic(design?.path, design?.thumb);
  return <span ref={p.box} className="dsg-on" style={height === 250 ? undefined : { height }}><Garment shape={garment?.shape ?? 'tee'} colour={garment?.colour || 'Navy'} height={height} back={!!design && spot(design.area) === 'back'} />{p.src && design && <img className={spot(design.area)} src={p.src} alt="" onError={p.lost} />}</span>;
}
