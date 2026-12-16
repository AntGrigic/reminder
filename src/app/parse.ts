/** One thing to add, read from typed or pasted text. */
export interface Entry {
  text: string;
  qty: number;
}

export const MAX_ENTRIES = 50;
const MAX_QTY = 99;

/**
 * "2x Milk" / "2 × milk" / "Milk x2" → { text: 'Milk', qty: 2 }. A plain number in front
 * ("2 L milk", "10 eggs") is left alone: that is usually a size, not a count.
 */
export function parseEntry(line: string): Entry | null {
  // List markers from pasted notes: "- ", "* ", "• ", "1. ", "[ ] ", "[x] ".
  let text = line.replace(/^\s*(?:[-*•–]\s+|\d+[.)]\s+|\[[ xX]?\]\s*)+/, '').trim();
  let qty = 1;
  const front = /^(\d{1,2})\s*[x×]\s+(.+)$/i.exec(text);
  const back = /^(.+?)\s+[x×]\s*(\d{1,2})$/i.exec(text);
  if (front) [qty, text] = [Number(front[1]), front[2]];
  else if (back) [qty, text] = [Number(back[2]), back[1]];
  text = text.trim().slice(0, 80);
  if (!text) return null;
  text = text.charAt(0).toUpperCase() + text.slice(1);
  return { text, qty: Math.min(Math.max(qty, 1), MAX_QTY) };
}

/** Several things at once: one per line, or separated by commas or semicolons. */
export function parseLines(text: string): Entry[] {
  return text
    .split(/[\n;,]+/)
    .map(parseEntry)
    .filter((entry): entry is Entry => !!entry)
    .slice(0, MAX_ENTRIES);
}
