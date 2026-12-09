// Searches the documentation bundle carried inside the worker (generated from /docs at build time).
import { KNOWLEDGE } from './knowledge.generated.js';

const STOP = new Set(['the', 'a', 'an', 'is', 'are', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'how', 'do', 'does', 'what', 'when', 'why', 'it', 'i', 'me', 'my', 'can', 'with', 'that', 'this', 'be', 'if', 'at', 'by', 'we', 'you']);
const words = (s) => String(s).toLowerCase().match(/[a-z0-9]+/g) || [];

export function searchKnowledge(question, limit = 4, chunks = KNOWLEDGE) {
  const terms = [...new Set(words(question).filter((w) => !STOP.has(w) && w.length > 1))];
  if (!terms.length) return [];
  const scored = [];
  for (const c of chunks) {
    const body = c.text.toLowerCase(), head = `${c.heading} ${c.doc}`.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (head.includes(t)) score += 4;
      let i = body.indexOf(t), n = 0;
      while (i !== -1 && n < 5) { n++; i = body.indexOf(t, i + t.length); }
      score += n;
    }
    if (score > 0) scored.push({ score, c });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(({ c }) => ({ doc: c.doc, section: c.heading, text: c.text }));
}
