// Which columns each list shows. Daniel (2 Dec 2026): "can we make the grid so you can choose what is shown? This would be for each dash, so IH orders will have one
// layout and the 3PD ones will have another." Each list keeps its own choice (keyed by the list's storage key), saved in this browser.
export interface ColumnInfo { id: string; locked?: boolean }

const key = (storageKey: string) => 'atamflow.cols.' + storageKey;

/** Ids to hide, cleaned: unknown ids dropped, locked columns never hidden, and at least one column always left. */
export function cleanHidden(hidden: unknown, cols: ColumnInfo[]): string[] {
  const known = new Map(cols.map((c) => [c.id, c]));
  const list = Array.isArray(hidden) ? [...new Set(hidden.filter((x): x is string => typeof x === 'string'))] : [];
  const out = list.filter((id) => known.has(id) && !known.get(id)!.locked);
  return cols.length - out.length >= 1 ? out : out.slice(0, Math.max(0, cols.length - 1));
}

/** What to hide for this list: the person's saved choice if there is one, else the list's defaults. */
export function loadHidden(storageKey: string, cols: ColumnInfo[], defaults: string[] = []): string[] {
  try {
    const raw = localStorage.getItem(key(storageKey));
    if (raw !== null) return cleanHidden(JSON.parse(raw), cols);
  } catch { /* storage unavailable or damaged: use the defaults */ }
  return cleanHidden(defaults, cols);
}

export function saveHidden(storageKey: string, hidden: string[]): void {
  try { localStorage.setItem(key(storageKey), JSON.stringify(hidden)); } catch { /* storage unavailable */ }
}

export function resetHidden(storageKey: string): void {
  try { localStorage.removeItem(key(storageKey)); } catch { /* storage unavailable */ }
}

export const toggleHidden = (hidden: string[], id: string, cols: ColumnInfo[]): string[] =>
  cleanHidden(hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id], cols);
