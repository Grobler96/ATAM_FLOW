import { Garment } from '../catalogue/Garment';
import type { Pic as Kind } from '../../lib/deliveries';

// A garment in its colour, or a stitched star for embroidery and printing (work we buy in, not stock).
export function Pic({ shape, colour, height = 32 }: { shape: Kind; colour: string; height?: number }) {
  if (shape !== 'logo') return <Garment shape={shape} colour={colour} height={height} />;
  return <svg className="garment" viewBox="0 0 200 196" style={{ height }} aria-hidden="true"><path d="M100 24 L122 74 L176 80 L136 116 L148 170 L100 142 L52 170 L64 116 L24 80 L78 74Z" fill="#54308a" stroke="rgba(255,255,255,.5)" strokeWidth="4" /><path d="M100 62 L111 88 L139 91 L118 110 L124 138 L100 123 L76 138 L82 110 L61 91 L89 88Z" fill="#9a78d0" /></svg>;
}
