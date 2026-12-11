/**
 * Ten made-up end-of-day reports (Z reports) for the receipt photo import
 * (stage 9), with what a correct reading must find. They copy four kinds of
 * till layout and the awkward cases a real one prints: extras, cancelled
 * lines, a discount, long names that wrap, decimal commas, items the menu
 * does not know, and one report with only totals.
 *
 * `scripts/receipts/make-receipts.ts` draws them (docs/receipts/); the parser
 * tests and the accuracy check read the answers from here.
 */

export type ReceiptLayout = "classic" | "two-line" | "no-prices" | "grouped";

export type ReceiptLine =
  /** A sold item: printed name, quantity, unit price in euros ("9.50"). `menu` is the menu item it is (null: not on the menu). */
  | { kind: "item"; print: string; qty: number; price: string; menu: string | null; group?: string }
  /** An extra on the line above ("+ EXTRA MOZZARELLA"). */
  | { kind: "extra"; print: string; qty: number; price: string; menu: string }
  /** A cancelled line: takes `qty` back off `menu`. */
  | { kind: "void"; print: string; qty: number; price: string; menu: string }
  /** A line that is not an item: discount, service, comment. */
  | { kind: "note"; text: string; amount?: string };

export type TestReceipt = {
  id: string;
  layout: ReceiptLayout;
  till: string;
  /** The business day printed on the report. */
  date: { year: number; month: number; day: number };
  /** "07/12/2026" or "2026-12-07" or "07.12.26". */
  dateStyle: "dmy-slash" | "iso" | "dmy-dot-short";
  /** The time printed next to the date ("14:05"); left out: around 23:40. */
  time?: string;
  decimalComma: boolean;
  lines: ReceiptLine[];
  /** Only totals and payment types, no items: the app must say it cannot use it. */
  totalsOnly?: boolean;
  /** What the report is meant to test. */
  about: string;
};

const pizza = { group: "PIZZE" };
const drink = { group: "BEVANDE" };

export const TEST_RECEIPTS: TestReceipt[] = [
  {
    id: "01",
    layout: "classic",
    till: "CASSA ITALIA 300",
    date: { year: 2026, month: 11, day: 23 },
    dateStyle: "dmy-slash",
    decimalComma: true,
    about: "The plain case: quantity, name and line total on one line.",
    lines: [
      { kind: "item", print: "MARGHERITA", qty: 14, price: "9.50", menu: "Margherita" },
      { kind: "item", print: "DIAVOLA", qty: 7, price: "11.50", menu: "Diavola" },
      { kind: "item", print: "QUATTRO FORMAGGI", qty: 5, price: "12.50", menu: "Quattro Formaggi" },
      { kind: "item", print: "CAPRICCIOSA", qty: 4, price: "12.50", menu: "Capricciosa" },
      { kind: "item", print: "COLA 33CL", qty: 11, price: "3.00", menu: "Cola 33cl" },
      { kind: "item", print: "BEER 33CL", qty: 9, price: "4.50", menu: "Beer 33cl" },
      { kind: "item", print: "TIRAMISU", qty: 3, price: "6.00", menu: "Tiramisu" },
    ],
  },
  {
    id: "02",
    layout: "two-line",
    till: "TillPro X2",
    date: { year: 2026, month: 11, day: 24 },
    dateStyle: "iso",
    decimalComma: false,
    about: "Name on one line, quantity x price = total on the next.",
    lines: [
      { kind: "item", print: "Margherita", qty: 9, price: "9.50", menu: "Margherita" },
      { kind: "item", print: "Prosciutto e Funghi", qty: 6, price: "12.00", menu: "Prosciutto e Funghi" },
      { kind: "item", print: "Marinara", qty: 3, price: "8.00", menu: "Marinara" },
      { kind: "item", print: "House red glass", qty: 8, price: "5.00", menu: "House red glass" },
      { kind: "item", print: "House red bottle", qty: 2, price: "22.00", menu: "House red bottle" },
      { kind: "item", print: "Cola 33cl", qty: 6, price: "3.00", menu: "Cola 33cl" },
    ],
  },
  {
    id: "03",
    layout: "no-prices",
    till: "SIMPLEPOS",
    date: { year: 2026, month: 11, day: 25 },
    dateStyle: "dmy-dot-short",
    decimalComma: true,
    about: "Item counts only, no prices: name first, quantity at the end.",
    lines: [
      { kind: "item", print: "MARGHERITA", qty: 11, price: "9.50", menu: "Margherita" },
      { kind: "item", print: "DIAVOLA", qty: 5, price: "11.50", menu: "Diavola" },
      { kind: "item", print: "PROSCIUTTO E FUNGHI", qty: 4, price: "12.00", menu: "Prosciutto e Funghi" },
      { kind: "item", print: "BEER 33CL", qty: 10, price: "4.50", menu: "Beer 33cl" },
      { kind: "item", print: "TAKEAWAY BOX", qty: 6, price: "0.50", menu: "Takeaway box" },
    ],
  },
  {
    id: "04",
    layout: "grouped",
    till: "RISTOMATIC",
    date: { year: 2026, month: 11, day: 26 },
    dateStyle: "dmy-slash",
    decimalComma: true,
    about: "Lines grouped under category headings, which are not items.",
    lines: [
      { kind: "item", print: "MARGHERITA", qty: 12, price: "9.50", menu: "Margherita", ...pizza },
      { kind: "item", print: "DIAVOLA", qty: 6, price: "11.50", menu: "Diavola", ...pizza },
      { kind: "item", print: "QUATTRO FORMAGGI", qty: 3, price: "12.50", menu: "Quattro Formaggi", ...pizza },
      { kind: "item", print: "COLA 33CL", qty: 7, price: "3.00", menu: "Cola 33cl", ...drink },
      { kind: "item", print: "BEER 33CL", qty: 8, price: "4.50", menu: "Beer 33cl", ...drink },
      { kind: "item", print: "HOUSE RED GLASS", qty: 5, price: "5.00", menu: "House red glass", ...drink },
      { kind: "item", print: "TIRAMISU", qty: 2, price: "6.00", menu: "Tiramisu", group: "DOLCI" },
    ],
  },
  {
    id: "05",
    layout: "classic",
    till: "CASSA ITALIA 300",
    date: { year: 2026, month: 11, day: 27 },
    dateStyle: "dmy-slash",
    decimalComma: true,
    about: "Extras printed under their pizza, and a cancelled line.",
    lines: [
      { kind: "item", print: "MARGHERITA", qty: 16, price: "9.50", menu: "Margherita" },
      { kind: "extra", print: "+ EXTRA MOZZARELLA", qty: 3, price: "1.50", menu: "Extra mozzarella" },
      { kind: "item", print: "DIAVOLA", qty: 8, price: "11.50", menu: "Diavola" },
      { kind: "extra", print: "+ EXTRA SALAMI", qty: 2, price: "2.00", menu: "Extra salami" },
      { kind: "void", print: "STORNO MARGHERITA", qty: 1, price: "9.50", menu: "Margherita" },
      { kind: "item", print: "CAPRICCIOSA", qty: 5, price: "12.50", menu: "Capricciosa" },
      { kind: "item", print: "BEER 33CL", qty: 12, price: "4.50", menu: "Beer 33cl" },
    ],
  },
  {
    id: "06",
    layout: "two-line",
    till: "TillPro X2",
    date: { year: 2026, month: 11, day: 28 },
    dateStyle: "iso",
    decimalComma: false,
    about: "A busy Saturday with a discount line and a service charge.",
    lines: [
      { kind: "item", print: "Margherita", qty: 21, price: "9.50", menu: "Margherita" },
      { kind: "item", print: "Diavola", qty: 11, price: "11.50", menu: "Diavola" },
      { kind: "item", print: "Quattro Formaggi", qty: 8, price: "12.50", menu: "Quattro Formaggi" },
      { kind: "item", print: "Capricciosa", qty: 7, price: "12.50", menu: "Capricciosa" },
      { kind: "item", print: "Beer 33cl", qty: 18, price: "4.50", menu: "Beer 33cl" },
      { kind: "item", print: "Service charge", qty: 4, price: "5.00", menu: "Service charge" },
      { kind: "note", text: "Discount 10% staff", amount: "-12.40" },
    ],
  },
  {
    id: "07",
    layout: "classic",
    till: "KASSA 9000",
    date: { year: 2026, month: 11, day: 30 },
    dateStyle: "dmy-slash",
    decimalComma: true,
    about: "Long names that the till wraps onto a second line, and a name cut short.",
    lines: [
      { kind: "item", print: "PROSCIUTTO E FUNGHI CON BORDO RIPIENO", qty: 3, price: "14.00", menu: null },
      { kind: "item", print: "PROSCIUTTO E FUNGHI", qty: 5, price: "12.00", menu: "Prosciutto e Funghi" },
      { kind: "item", print: "QUATTRO FORMAG", qty: 4, price: "12.50", menu: "Quattro Formaggi" },
      { kind: "item", print: "MARGHERITA", qty: 10, price: "9.50", menu: "Margherita" },
      { kind: "item", print: "HOUSE RED BOTTLE", qty: 3, price: "22.00", menu: "House red bottle" },
    ],
  },
  {
    id: "08",
    layout: "grouped",
    till: "RISTOMATIC",
    date: { year: 2026, month: 12, day: 1 },
    dateStyle: "dmy-slash",
    decimalComma: true,
    about: "Items the menu does not know yet (they go to Needs recipe).",
    lines: [
      { kind: "item", print: "MARGHERITA", qty: 9, price: "9.50", menu: "Margherita", ...pizza },
      { kind: "item", print: "CALZONE", qty: 4, price: "11.00", menu: null, ...pizza },
      { kind: "item", print: "MARINARA", qty: 2, price: "8.00", menu: "Marinara", ...pizza },
      { kind: "item", print: "ACQUA NATURALE", qty: 9, price: "2.50", menu: null, ...drink },
      { kind: "item", print: "COLA 33CL", qty: 5, price: "3.00", menu: "Cola 33cl", ...drink },
      { kind: "item", print: "PANNA COTTA", qty: 3, price: "5.50", menu: "Panna cotta", group: "DOLCI" },
    ],
  },
  {
    id: "09",
    layout: "no-prices",
    till: "SIMPLEPOS",
    date: { year: 2026, month: 12, day: 2 },
    dateStyle: "dmy-dot-short",
    decimalComma: true,
    about: "Lower-case names and quantities over ten.",
    lines: [
      { kind: "item", print: "margherita", qty: 23, price: "9.50", menu: "Margherita" },
      { kind: "item", print: "diavola", qty: 12, price: "11.50", menu: "Diavola" },
      { kind: "item", print: "capricciosa", qty: 9, price: "12.50", menu: "Capricciosa" },
      { kind: "item", print: "house red glass", qty: 14, price: "5.00", menu: "House red glass" },
      { kind: "item", print: "cola 33cl", qty: 17, price: "3.00", menu: "Cola 33cl" },
      { kind: "item", print: "beer 33cl", qty: 21, price: "4.50", menu: "Beer 33cl" },
    ],
  },
  {
    id: "10",
    layout: "classic",
    till: "CASSA ITALIA 300",
    date: { year: 2026, month: 12, day: 3 },
    dateStyle: "dmy-slash",
    decimalComma: true,
    totalsOnly: true,
    about: "Only totals and payment types: no items, so the app cannot use it.",
    lines: [],
  },
];

/** What a correct reading imports, per menu item (POS name); items the menu does not know, by printed name. */
export function expectedQuantities(receipt: TestReceipt): { known: Map<string, number>; unknown: Map<string, number> } {
  const known = new Map<string, number>();
  const unknown = new Map<string, number>();
  for (const line of receipt.lines) {
    if (line.kind === "note") continue;
    const qty = line.kind === "void" ? -line.qty : line.qty;
    if (line.menu) known.set(line.menu, (known.get(line.menu) ?? 0) + qty);
    else unknown.set(line.print, (unknown.get(line.print) ?? 0) + qty);
  }
  return { known, unknown };
}
