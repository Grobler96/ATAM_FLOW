// Item codes for a product we add ourselves: STYLE-COLOUR-SIZE, one for each colour and size.
export interface OwnRow { sku: string; style: string; product_name: string; garment_type: string; colour: string | null; size: string | null }
const list = (s: string) => [...new Map(s.split(',').map((x) => x.trim()).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];
const part = (s: string) => s.toUpperCase().replace(/[^A-Z0-9.]/g, '');
export function ownProductRows(f: { name: string; style: string; type: string; colours: string; sizes: string }): { rows: OwnRow[]; error: string } {
  const name = f.name.trim(), style = f.style.trim().toUpperCase().replace(/\s+/g, ''); if (!name) return { rows: [], error: 'Give the product a name.' }; if (!part(style)) return { rows: [], error: 'Give it a style code, for example MUG01.' };
  const colours = list(f.colours), sizes = list(f.sizes), rows: OwnRow[] = [];
  for (const c of colours.length ? colours : [null]) for (const z of sizes.length ? sizes : [null]) rows.push({ sku: [part(style), c && part(c), z && part(z)].filter(Boolean).join('-'), style, product_name: name, garment_type: f.type, colour: c, size: z });
  if (rows.length > 500) return { rows: [], error: 'That makes more than 500 items. Add fewer colours at a time.' };
  if (new Set(rows.map((r) => r.sku)).size !== rows.length) return { rows: [], error: 'Two of the colours or sizes give the same item code. Name them differently.' };
  return { rows, error: '' };
}
