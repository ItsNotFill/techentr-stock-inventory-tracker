/**
 * Matches a name read from a receipt to the restaurant's menu, allowing for
 * what text recognition and tills do to names: capitals, a letter read
 * wrong ("MARGHER1TA"), and names cut short to fit the paper ("QUATTRO
 * FORMAG"). A match below the threshold is left for the person to choose on
 * the review screen, never guessed.
 */

export type MenuOption = { id: string; posName: string; displayName: string | null };

export type MenuMatch = { menuItemId: string; score: number } | null;

/** Below this, the line is shown as "not matched" and the person picks the item. */
export const MATCH_THRESHOLD = 0.82;

export function normalizeName(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function bigrams(text: string): Map<string, number> {
  const compact = text.replace(/ /g, "");
  const counts = new Map<string, number>();
  for (let i = 0; i < compact.length - 1; i++) {
    const pair = compact.slice(i, i + 2);
    counts.set(pair, (counts.get(pair) ?? 0) + 1);
  }
  return counts;
}

/** How alike two names are, 0 to 1 (Sørensen–Dice on letter pairs). */
export function similarity(a: string, b: string): number {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  // A name the till cut short: the start of the menu name, most of its length.
  if (x.length >= 6 && y.startsWith(x) && x.length / y.length >= 0.75) return 0.9;
  const pairsX = bigrams(x);
  const pairsY = bigrams(y);
  let common = 0;
  let total = 0;
  for (const [pair, count] of pairsX) {
    common += Math.min(count, pairsY.get(pair) ?? 0);
    total += count;
  }
  for (const count of pairsY.values()) total += count;
  return total === 0 ? 0 : (2 * common) / total;
}

/** The best menu item for a printed name, or null when none is close enough. */
export function matchMenuItem(name: string, menu: MenuOption[]): MenuMatch {
  let best: MenuMatch = null;
  for (const item of menu) {
    const score = Math.max(similarity(name, item.posName), item.displayName ? similarity(name, item.displayName) : 0);
    if (!best || score > best.score) best = { menuItemId: item.id, score };
  }
  return best && best.score >= MATCH_THRESHOLD ? best : null;
}
