// A picture of an embroidery file, drawn in the browser from the stitches. Only .dst files can be read (the common machine format); other stitch formats get a plain file tile.
// DST: a 512 byte header, then 3 bytes per stitch: a small move in x and y, and flags for a normal stitch, a jump, a colour change or the end.
export interface DstPath { colours: number; blocks: { colour: number; pts: [number, number][] }[]; width: number; height: number }

export function parseDst(bytes: Uint8Array): DstPath | null {
  if (bytes.length < 512 + 3) return null;
  const blocks: DstPath['blocks'] = []; let colour = 0, x = 0, y = 0, cur: [number, number][] = [];
  const flush = () => { if (cur.length > 1) blocks.push({ colour, pts: cur }); cur = []; };
  let minX = 0, maxX = 0, minY = 0, maxY = 0, stitches = 0;
  for (let i = 512; i + 2 < bytes.length; i += 3) {
    const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]; let dx = 0, dy = 0;
    if (b0 & 0x01) dx += 1; if (b0 & 0x02) dx -= 1; if (b0 & 0x04) dx += 9; if (b0 & 0x08) dx -= 9;
    if (b0 & 0x80) dy += 1; if (b0 & 0x40) dy -= 1; if (b0 & 0x20) dy += 9; if (b0 & 0x10) dy -= 9;
    if (b1 & 0x01) dx += 3; if (b1 & 0x02) dx -= 3; if (b1 & 0x04) dx += 27; if (b1 & 0x08) dx -= 27;
    if (b1 & 0x80) dy += 3; if (b1 & 0x40) dy -= 3; if (b1 & 0x20) dy += 27; if (b1 & 0x10) dy -= 27;
    if (b2 & 0x04) dx += 81; if (b2 & 0x08) dx -= 81; if (b2 & 0x20) dy += 81; if (b2 & 0x10) dy -= 81;
    const flag = b2 & 0xf3; x += dx; y -= dy; // DST y points up; the picture's y points down
    if (flag === 0xf3) break;
    if (flag === 0xc3) { flush(); colour++; continue; }
    if (flag === 0x83) { flush(); cur = [[x, y]]; continue; }
    if (cur.length === 0) cur = [[x - dx, y + dy]];
    cur.push([x, y]); stitches++;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  flush();
  if (stitches < 2) return null;
  return { colours: colour + 1, blocks, width: maxX - minX, height: maxY - minY };
}

const PALETTE = ['#1f4e9c', '#c0392b', '#1e8449', '#b9770e', '#6c3483', '#117a8b', '#7b241c', '#34495e'];
// draws the stitches on a canvas and returns a PNG data link, or null if the file cannot be read
export function renderDstPng(bytes: Uint8Array, size = 240): string | null {
  const p = parseDst(bytes); if (!p || typeof document === 'undefined') return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const b of p.blocks) for (const [px, py] of b.pts) { minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py); }
  const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY), pad = 10, s = Math.min((size - pad * 2) / w, (size - pad * 2) / h);
  const c = document.createElement('canvas'); c.width = size; c.height = size; const g = c.getContext('2d'); if (!g) return null;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, size, size); g.lineWidth = 1; g.lineCap = 'round';
  const ox = (size - w * s) / 2 - minX * s, oy = (size - h * s) / 2 - minY * s;
  for (const b of p.blocks) { g.strokeStyle = PALETTE[b.colour % PALETTE.length]; g.beginPath(); b.pts.forEach(([px, py], i) => (i === 0 ? g.moveTo(px * s + ox, py * s + oy) : g.lineTo(px * s + ox, py * s + oy))); g.stroke(); }
  return c.toDataURL('image/png');
}
