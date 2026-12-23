// Items on orders that no supplier is linked to yet (ui_items_to_set_up), and how sizes and words are compared. The matching itself is in catalogueMatch.ts.
export interface SetUpItem { sku: string; style: string | null; product_name: string | null; colour: string | null; size: string | null; qty_needed: number; order_count: number; order_refs: string[]; usual_supplier: string | null }

const SIZES: Record<string, string> = { xs: 'xs', xsmall: 'xs', extrasmall: 'xs', s: 's', sm: 's', small: 's', m: 'm', md: 'm', med: 'm', medium: 'm', l: 'l', lr: 'l', lg: 'l', large: 'l', xl: 'xl', xlarge: 'xl', extralarge: 'xl',
  '2xs': '2xs', xxs: '2xs', '2xl': '2xl', xxl: '2xl', '2xlarge': '2xl', xxlarge: '2xl', '3xl': '3xl', xxxl: '3xl', '3xlarge': '3xl', '4xl': '4xl', xxxxl: '4xl', '4xlarge': '4xl', '5xl': '5xl', '5xlarge': '5xl', '6xl': '6xl', '6xlarge': '6xl', '7xl': '7xl', '7xlarge': '7xl', '8xl': '8xl', '8xlarge': '8xl' };
export const normSize = (s: string | null | undefined): string => {
  const k = (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, ''); if (SIZES[k]) return SIZES[k];
  if (k.startsWith('reg') && SIZES[k.slice(3)]) return SIZES[k.slice(3)];   // Portwest writes "Reg L"
  return k;
};
export const normText = (s: string | null | undefined): string => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
