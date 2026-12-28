import type { Shape } from '../../lib/catalogueBrowse';
import { colourPair, isDark } from '../../lib/catalogueColour';

// A simple drawing of each kind of garment in the supplier's colour. Suppliers' own photos are not ours to use, and a drawing recolours as you move over the swatches.
interface Art { b: string; a: string; l: string; band?: boolean }   // body, second colour, stitching
const LS = 'M68 34 L40 46 L14 152 L40 160 L56 98 L56 182 H144 L144 98 L160 160 L186 152 L160 46 L132 34 Q100 56 68 34Z';
const SS = 'M70 30 L40 42 L12 86 L42 104 L54 88 V182 H146 V88 L158 104 L188 86 L160 42 L130 30 Q100 52 70 30Z';
const COL = 'M74 36 L78 14 Q100 22 122 14 L126 36 Q100 54 74 36Z', SIDE = 'M56 98 L70 116 V182 H56Z M144 98 L130 116 V182 H144Z';
const ART: Record<Shape, Art> = {
  tee: { b: SS, a: 'M70 30 Q100 52 130 30 L124 27 Q100 42 76 27Z', l: 'M54 88 L58 66 M146 88 L142 66' },
  long: { b: LS, a: 'M68 34 Q100 56 132 34 L126 30 Q100 46 74 30Z', l: 'M56 98 L60 70 M144 98 L140 70 M17 142 L42 150 M183 142 L158 150' },
  polo: { b: SS, a: 'M74 24 L100 58 L126 24 L138 36 L114 68 L100 58 L86 68 L62 36Z M12 86 L16 79 L46 97 L42 104Z M188 86 L184 79 L154 97 L158 104Z', l: 'M100 58 V96 M94 96 H106 M100 72 h.01 M100 84 h.01 M54 88 L58 66 M146 88 L142 66' },
  hoodie: { b: LS, a: 'M64 40 Q66 6 100 6 Q134 6 136 40 Q120 64 100 66 Q80 64 64 40Z', l: 'M80 38 Q84 20 100 20 Q116 20 120 38 Q112 52 100 54 Q88 52 80 38Z M90 64 V90 M110 64 V86 M70 166 L80 132 H120 L130 166Z M56 98 L60 72 M144 98 L140 72' },
  jacket: { b: LS, a: COL+SIDE, l: 'M100 22 V182 M74 134 L86 146 M126 134 L114 146 M118 82 H132 M56 98 L60 72 M144 98 L140 72' },
  gilet: { b: 'M72 34 L52 44 Q64 76 48 102 L52 182 H148 L152 102 Q136 76 148 44 L128 34 Q100 52 72 34Z', a: COL+'M48 102 L62 112 L64 182 H52Z M152 102 L138 112 L136 182 H148Z', l: 'M100 22 V182 M58 76 H142 M62 102 H138 M63 128 H137 M64 154 H136' },
  trousers: { b: 'M62 14 H138 L152 186 H110 L100 78 L90 186 H48Z', a: 'M55 96 L78 99 L76 130 L53 127Z M145 96 L122 99 L124 130 L147 127Z', l: 'M61 26 H139 M100 26 V62 M68 26 Q68 44 60 50 M132 26 Q132 44 140 50 M55 104 L78 107 M145 104 L122 107' },
  vest: { b: 'M74 22 L54 32 Q64 72 46 94 L50 182 H150 L154 94 Q136 72 146 32 L126 22 L100 84Z', a: '', l: 'M100 84 V182', band: true },
  shirt: { b: LS, a: 'M74 26 L100 48 L126 26 L134 38 L112 62 L100 48 L88 62 L66 38Z', l: 'M100 48 V182 M100 70 h.01 M100 92 h.01 M100 114 h.01 M100 136 h.01 M114 84 H132 V104 L123 109 L114 104Z M17 140 L43 148 M183 140 L157 148' },
  shorts: { b: 'M56 40 H144 L160 146 H108 L100 96 L92 146 H40Z', a: 'M56 40 H144 L146 54 H54Z', l: 'M100 54 V92 M62 56 Q62 76 53 84 M138 56 Q138 76 147 84 M43 136 H94 M106 136 H157' },
  cap: { b: 'M38 116 Q38 46 104 46 Q162 48 164 112 Q100 96 38 116Z', a: 'M38 116 Q100 96 164 112 Q190 122 192 138 Q120 116 46 134 Q38 128 38 116Z', l: 'M104 46 V102 M104 46 Q74 62 68 108 M104 46 Q136 62 140 106 M100 45 H108' },
  beanie: { b: 'M44 124 Q44 38 100 38 Q156 38 156 124Z', a: 'M38 120 H162 V158 H38Z', l: 'M100 40 V120 M72 48 Q64 84 66 120 M128 48 Q136 84 134 120 M58 122 V156 M79 122 V156 M100 122 V156 M121 122 V156 M142 122 V156' },
  apron: { b: 'M72 50 H128 Q130 86 154 98 V178 H46 V98 Q70 86 72 50Z', a: 'M66 118 H134 V150 H66Z', l: 'M72 50 Q78 14 100 14 Q122 14 128 50 M46 100 L22 108 M154 100 L178 108 M100 118 V150' },
  bag: { b: 'M46 68 H154 L162 178 H38Z', a: 'M46 68 H154 L155 82 H45Z', l: 'M74 68 V48 Q74 24 100 24 Q126 24 126 48 V68' },
  box: { b: 'M100 28 L170 62 V138 L100 172 L30 138 V62Z', a: 'M30 62 L100 96 L170 62 L170 76 L100 110 L30 76Z', l: 'M100 96 V172 M30 62 L100 96 L170 62 M64 45 L134 79' }
};
const BAND = 'M47 112 H153 L152 126 H48Z M49 144 H151 V158 H49Z M60 30 L76 23 L84 48 L82 112 H66 L70 60Z M140 30 L124 23 L116 48 L118 112 H134 L130 60Z';

// The back of a top: no zip, buttons, pockets or open neck, so a print on the back is shown where it really goes.
const BACK: Partial<Record<Shape, Pick<Art, 'a' | 'l'>>> = Object.fromEntries((['tee', 'long', 'polo', 'shirt', 'jacket', 'gilet'] as const).map((k) => [k, { a: 'M74 27 Q100 36 126 27 L123 20 Q100 28 77 20Z', l: k === 'gilet' ? 'M58 76 H142' : 'M56 98 L60 70 M144 98 L140 70' }]));
const NAPE = 'M66 36 L76 22 Q100 31 124 22 L134 36 Q100 62 66 36Z';

export function Garment({ shape, colour, height = 168, label, back }: { shape: Shape; colour: string; height?: number; label?: string; back?: boolean }) {
  const [a, b] = colourPair(colour), dark = isDark(a), rear = back ? BACK[shape] : undefined, g = { ...ART[shape], ...rear };
  return (
    <svg className="garment" viewBox="0 0 200 196" style={{ height }} {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <path d={g.b} fill={a} stroke="rgba(255,255,255,.4)" strokeWidth="1.4" strokeLinejoin="round" />
      {rear && <path d={NAPE} fill={a} />}
      <path d={g.band ? BAND : g.a} fill={g.band ? '#d5dade' : b ?? (dark ? 'rgba(255,255,255,.13)' : 'rgba(0,0,0,.14)')} />
      <path d={g.l} fill="none" stroke={dark ? 'rgba(255,255,255,.4)' : 'rgba(0,0,0,.38)'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
