import { useEffect, useRef, useState } from 'react';
import { Garment } from '../catalogue/Garment';
import { previewOf } from '../ArtThumb';
import type { Garments } from '../../lib/orderBoard';
import type { Logo } from './useBoard';

const place = (area: string) => (/right.*(chest|sleeve)/i.test(area) ? 'right' : /chest|sleeve/i.test(area) ? 'left' : 'middle');

// The garment in its own colour with the order's real logo on it. The logo is fetched only once the picture is on screen.
export function GarmentLogo({ garment, logo, height }: { garment: Garments | undefined; logo?: Logo | null; height: number }) {
  const box = useRef<HTMLSpanElement>(null); const [src, setSrc] = useState<string | null>(null); const path = logo?.path;
  useEffect(() => {
    setSrc(null); const el = box.current; if (!path || !el) return; let live = true;
    const seen = new IntersectionObserver((e) => { if (!e.some((x) => x.isIntersecting)) return; seen.disconnect(); void previewOf(path).then((u) => { if (live) setSrc(u); }); }, { rootMargin: '200px' });
    seen.observe(el); return () => { live = false; seen.disconnect(); };
  }, [path]);
  return (
    <span ref={box} className="ord-pic" style={{ height }}>
      <Garment shape={garment?.shape ?? 'box'} colour={garment?.colour ?? ''} height={height} />
      {src && logo && <img className={place(logo.area)} src={src} alt="" onError={() => setSrc(null)} />}
    </span>
  );
}
