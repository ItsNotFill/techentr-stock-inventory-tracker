/**
 * Reads the text of an end-of-day report (what text recognition made of a
 * photo) into item lines: name and quantity, plus the business date. Pure
 * and rule-based: no AI (stage 9, DECISIONS.md 110). It knows the usual till
 * layouts (tests/fixtures/receipts.ts):
 *
 *   classic     "16 x MARGHERITA            152,00"
 *   grouped     "MARGHERITA  x12            114,00" under "*** PIZZE ***"
 *   two-line    "Margherita" then "   9 x 9.50      85.50"
 *   no prices   "MARGHERITA                     11"
 *
 * plus extras ("+ EXTRA MOZZARELLA x3"), cancelled lines ("STORNO", "VOID"),
 * names that wrap onto the next line, and reports with only totals. Every
 * result is a draft: the person checks it on the review screen.
 */

export type ReceiptDate = { year: number; month: number; day: number };

export type ParsedLine = {
  /** The text the line was read from (two lines joined for a wrapped name or a two-line layout). */
  text: string;
  /** The item name as printed, without quantity, prices and markers. */
  name: string;
  /** Whole number, negative for a cancelled line. */
  qty: number;
};

export type ParsedReceipt = {
  date: ReceiptDate | null;
  lines: ParsedLine[];
  /** The report has totals but no item lines: nothing to import. */
  totalsOnly: boolean;
};

/** A money amount at the end of a line: "152,00", "1.234,50", "-9.50", "4,50". */
const MONEY_AT_END = /\s+(-?\s?€?\s?\d{1,3}(?:[.,\s]\d{3})*[.,]\d{2})\s*€?$/;
/** Lines that are never items: totals, payments, headers and footers. */
const NOT_AN_ITEM =
  /\b(totale?|subtotale?|sub-total|contanti|cash|carta|card|bancomat|pagament[oi]|payment|resto|change|scontrin[oi]|receipts?|iva|vat|tax|p\.?\s?iva|report|chiusura|closing|z-?report|grazie|thank|reparto|vendite|department|sconto|discount|coupon|omaggio|tip|mancia|operatore|cashier|cassa|kassa|till|n\.\s?\d)/i;
const SECTION_START = /\b(articoli|venduti|items?\s+sold|item\s+sales|products?|prodotti|vendite\s+per\s+articolo)\b/i;
const SECTION_END = /^\W*(totale?|total|subtotale?|sub-total)\b/i;
const CANCEL = /^(storno|void|annullo|annullato|cancel(?:led)?|reso|refund)\b[\s:.-]*/i;

/** Whole quantity as printed, with the letters text recognition often puts in place of digits. */
function quantity(text: string): number | null {
  const fixed = text.replace(/[oO]/g, "0").replace(/[lI|]/g, "1").replace(/[sS]/g, "5").replace(/\s/g, "");
  if (!/^-?\d{1,4}$/.test(fixed)) return null;
  const value = Number(fixed);
  return value === 0 ? null : value;
}

function cleanName(text: string): string {
  return text
    .replace(/^[+*•·\-–>\s]+/, "")
    .replace(/[*•·]+$/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Has letters enough to be an item name (not a rule of dashes or a stray number). */
function isNameLike(text: string): boolean {
  const letters = text.replace(/[^a-zA-ZÀ-ÿ]/g, "");
  return letters.length >= 3;
}

/** The business date: the first plausible date on the report. */
export function findDate(text: string): ReceiptDate | null {
  const patterns: [RegExp, (m: RegExpMatchArray) => ReceiptDate][] = [
    [/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/, (m) => ({ year: +m[1], month: +m[2], day: +m[3] })],
    [/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/, (m) => ({ year: +m[3], month: +m[2], day: +m[1] })],
    [/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2})\b/, (m) => ({ year: 2000 + +m[3], month: +m[2], day: +m[1] })],
  ];
  for (const line of text.split(/\r?\n/)) {
    for (const [pattern, build] of patterns) {
      const match = line.match(pattern);
      if (!match) continue;
      const date = build(match);
      // A leading 0 is often read as 9, 8 or 6 ("93/12" for "03/12"): try it as 0 before giving up.
      if (date.day > 31 && /^[986]\d$/.test(String(date.day))) date.day = date.day % 10;
      if (date.month > 12 && /^[986]\d$/.test(String(date.month))) date.month = date.month % 10;
      if (date.month >= 1 && date.month <= 12 && date.day >= 1 && date.day <= 31) return date;
    }
  }
  return null;
}

type Read = { kind: "item"; name: string; qty: number; money: boolean } | { kind: "name"; name: string; money: boolean } | { kind: "qty"; qty: number } | { kind: "skip" };

/** What one line of the report says on its own. */
function readLine(raw: string): Read {
  let text = raw.replace(/\s+/g, " ").trim();
  if (!text || NOT_AN_ITEM.test(text)) return { kind: "skip" };
  // Rules, headings in stars, lines of symbols.
  if (/^[-=_*~.\s]+$/.test(text) || /^\*{2,}.*\*{2,}$/.test(text)) return { kind: "skip" };
  let cancelled = false;
  const cancel = text.match(CANCEL);
  if (cancel) {
    cancelled = true;
    text = text.slice(cancel[0].length);
  }
  const moneyMatch = text.match(MONEY_AT_END);
  const money = Boolean(moneyMatch);
  if (moneyMatch) text = text.slice(0, moneyMatch.index).trim();
  const sign = (qty: number) => (cancelled && qty > 0 ? -qty : qty);

  // "   9 x 9.50" (the second line of a two-line layout): quantity times a unit price.
  const qtyTimesPrice = text.match(/^(-?[\dOolI|]{1,4})\s*[xX×@*]{1,2}\s*€?\s*\d+[.,]\d{2}$/);
  if (qtyTimesPrice) {
    const qty = quantity(qtyTimesPrice[1]);
    if (qty) return { kind: "qty", qty: sign(qty) };
  }
  // "16 x MARGHERITA", "-1 x STORNO MARGHERITA"
  const qtyFirst = text.match(/^(-?[\dOolI|]{1,4})\s*[xX×*]{1,2}\s+(.+)$/);
  if (qtyFirst) {
    const qty = quantity(qtyFirst[1]);
    let name = qtyFirst[2];
    const innerCancel = name.match(CANCEL);
    if (innerCancel) {
      name = name.slice(innerCancel[0].length);
      cancelled = true;
    }
    if (qty && isNameLike(name)) return { kind: "item", name: cleanName(name), qty: sign(qty), money };
  }
  // "MARGHERITA x12", "+ EXTRA MOZZARELLA x3"
  const qtyAfterX = text.match(/^(.+?)\s+[xX×*]{1,2}\s*(-?[\dOolI|]{1,4})$/);
  if (qtyAfterX) {
    const qty = quantity(qtyAfterX[2]);
    if (qty && isNameLike(qtyAfterX[1])) return { kind: "item", name: cleanName(qtyAfterX[1]), qty: sign(qty), money };
  }
  // "MARGHERITA        11" (no prices): a bare whole number at the end, only when there was no price.
  if (!money) {
    const qtyLast = text.match(/^(.+?)\s+(-?[\dOolI|]{1,4})$/);
    if (qtyLast) {
      const qty = quantity(qtyLast[2]);
      if (qty && isNameLike(qtyLast[1]) && !/\d/.test(qtyLast[1].slice(-1))) {
        return { kind: "item", name: cleanName(qtyLast[1]), qty: sign(qty), money };
      }
    }
  }
  if (isNameLike(text)) return { kind: "name", name: cleanName(text), money };
  return { kind: "skip" };
}

/**
 * The item lines of a report's text. Lines before "ARTICOLI VENDUTI" (or the
 * like) and after "TOTALE" are left out when those markers are there.
 */
export function parseReceiptText(text: string): ParsedReceipt {
  const all = text.split(/\r?\n/);
  const date = findDate(text);
  // The items start after "ARTICOLI VENDUTI" or the like; without one, after the date (the header ends with it).
  let startAt = all.findIndex((line) => SECTION_START.test(line));
  if (startAt < 0) startAt = all.findIndex((line) => findDate(line) !== null);
  const rest = startAt >= 0 ? all.slice(startAt + 1) : all;
  const endAt = rest.findIndex((line) => SECTION_END.test(line.trim()));
  const zone = endAt >= 0 ? rest.slice(0, endAt) : rest;

  const lines: ParsedLine[] = [];
  let pendingName: { name: string; text: string } | null = null;
  // The last item line printed no price although the report has prices: its price is on the next, wrapped line.
  let lastHadNoMoney = false;
  const hasPrices = /\d+[.,]\d{2}/.test(zone.join(" "));
  for (const raw of zone) {
    const read = readLine(raw);
    if (read.kind === "skip") {
      pendingName = null;
      continue;
    }
    if (read.kind === "qty") {
      // Two-line layout: the quantity belongs to the name just above.
      if (pendingName) lines.push({ text: `${pendingName.text} / ${raw.trim()}`, name: pendingName.name, qty: read.qty });
      pendingName = null;
      continue;
    }
    if (read.kind === "name") {
      const last = lines[lines.length - 1];
      // A wrapped name: "3 x PROSCIUTTO E FUNGHI CON BORDO" then "RIPIENO   42,00".
      if (read.money && last && !last.text.includes(" / ") && lastHadNoMoney) {
        last.name = `${last.name} ${read.name}`;
        last.text = `${last.text} / ${raw.trim()}`;
        lastHadNoMoney = false;
        pendingName = null;
        continue;
      }
      pendingName = read.money ? null : { name: read.name, text: raw.trim() };
      continue;
    }
    lines.push({ text: raw.trim(), name: read.name, qty: read.qty });
    lastHadNoMoney = !read.money && hasPrices;
    pendingName = null;
  }
  const totalsOnly = lines.length === 0 && all.some((line) => /\b(totale?|total)\b/i.test(line));
  return { date, lines, totalsOnly };
}

