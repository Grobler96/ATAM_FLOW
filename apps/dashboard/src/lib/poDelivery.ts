import type { ShippingOptionRow } from './supplierCards';

// The delivery option picked for a purchase order: the buyer's choice if it is still one of the supplier's options, else the supplier's default, else the first.
export function chooseOption(options: Pick<ShippingOptionRow, 'id' | 'is_default'>[], picked: string | undefined): string | null {
  if (options.length === 0) return null;
  if (picked && options.some((o) => o.id === picked)) return picked;
  return (options.find((o) => o.is_default) ?? options[0]).id;
}

// "Next day · £9.95 · 1 day", or "Standard · free (over £100) · 3 days". goods is the value of the goods on the order, to say whether delivery would be free.
export function deliveryWords(o: Pick<ShippingOptionRow, 'name' | 'cost' | 'free_over' | 'lead_time_days'>, goods: number): string {
  const free = o.free_over != null && goods >= o.free_over;
  const price = free ? 'free' : o.cost === 0 ? 'no charge' : `£${o.cost.toFixed(2)}`;
  const lead = o.lead_time_days == null ? '' : ` · ${o.lead_time_days} day${o.lead_time_days === 1 ? '' : 's'}`;
  const note = !free && o.free_over != null ? ` (free over £${o.free_over})` : '';
  return `${o.name} · ${price}${note}${lead}`;
}
