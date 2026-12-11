/**
 * Draws the ten test end-of-day reports (tests/fixtures/receipts.ts) as a
 * till would print them:
 *
 *   docs/receipts/receipt-01.png ... receipt-10.png   one image each, for the digital test
 *   docs/receipts/receipts-to-print.pdf               A4, one receipt per page at 80 mm wide
 *   docs/receipts/answers.md                          what a correct reading finds
 *
 *   npx tsx scripts/receipts/make-receipts.ts
 *
 * Or only the pair for a live demo, on one A4 page in docs/receipts/demo: a report for the
 * day of the demo (imports without a warning) and receipt 01, a day the demo
 * restaurants already have sales for (warns about counting them twice):
 *
 *   npx tsx scripts/receipts/make-receipts.ts --demo              dated today
 *   npx tsx scripts/receipts/make-receipts.ts --demo 2026-12-15   dated another day
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { receiptText } from "../../tests/fixtures/receipt-text";
import { expectedQuantities, TEST_RECEIPTS, type TestReceipt } from "../../tests/fixtures/receipts";

const OUT = path.resolve("docs/receipts");

/**
 * Every item has a recipe in the demo restaurants, so all lines use stock.
 * Printed with the time it was made: a demo is in the daytime, and a report
 * from late tonight would look wrong.
 */
function demoReceipt(date: TestReceipt["date"]): TestReceipt {
  const now = new Date();
  return {
    id: "11",
    layout: "classic",
    till: "CASSA ITALIA 300",
    date,
    dateStyle: "dmy-slash",
    time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`,
    decimalComma: true,
    about: "imports without a warning.",
    lines: [
      { kind: "item", print: "MARGHERITA", qty: 13, price: "9.50", menu: "Margherita" },
      { kind: "item", print: "DIAVOLA", qty: 8, price: "11.50", menu: "Diavola" },
      { kind: "item", print: "QUATTRO FORMAGGI", qty: 4, price: "12.50", menu: "Quattro Formaggi" },
      { kind: "item", print: "PROSCIUTTO E FUNGHI", qty: 6, price: "12.00", menu: "Prosciutto e Funghi" },
      { kind: "item", print: "COLA 33CL", qty: 10, price: "3.00", menu: "Cola 33cl" },
      { kind: "item", print: "BEER 33CL", qty: 12, price: "4.50", menu: "Beer 33cl" },
    ],
  };
}

/** The date given with `--demo` (YYYY-MM-DD); today when there is none. */
function demoDate(value: string | undefined): TestReceipt["date"] {
  const now = new Date();
  if (!value) return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  const [year, month, day] = (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "").split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) throw new Error(`Not a date: ${value}. Write it as 2026-12-15.`);
  return { year, month, day };
}

function html(receipt: TestReceipt): string {
  const escaped = receiptText(receipt).map((line) => line.replace(/&/g, "&amp;").replace(/</g, "&lt;")).join("\n");
  return `<div class="page"><div class="receipt" id="r${receipt.id}"><pre>${escaped}</pre></div>
  <p class="label">Test receipt ${receipt.id}: ${receipt.about} Cut along the line.</p></div>`;
}

// font-size-adjust: 40 characters fit inside the cut line whichever of the fonts the computer has.
const STYLE = `
  @page { size: A4; margin: 15mm; }
  body { margin: 0; background: white; }
  .page { break-after: page; display: flex; flex-direction: column; align-items: center; gap: 6mm; }
  .page:last-child { break-after: auto; }
  .receipt { width: 80mm; box-sizing: border-box; padding: 5mm 3mm 8mm; border: 1px dashed #999; background: white; }
  pre { margin: 0; font-family: Consolas, Menlo, "Courier New", monospace; font-size: 9.6pt; font-size-adjust: ch-width 0.55; line-height: 1.3; color: #111; white-space: pre; }
  .label { font: 9pt Arial, sans-serif; color: #666; width: 120mm; text-align: center; }
`;

function answers(): string {
  const parts = [
    "# Test receipts: what a correct reading finds",
    "",
    "Made by `scripts/receipts/make-receipts.ts` from `tests/fixtures/receipts.ts`. Print `receipts-to-print.pdf` (A4, actual size, not \"fit to page\"), cut along the dashed lines and photograph each receipt flat, in good light.",
    "",
  ];
  for (const receipt of TEST_RECEIPTS) {
    const { known, unknown } = expectedQuantities(receipt);
    const { year, month, day } = receipt.date;
    parts.push(`## Receipt ${receipt.id} (${receipt.till}, ${day}/${month}/${year})`, "", receipt.about, "");
    if (receipt.totalsOnly) {
      parts.push("Expected: the app says the report has only totals and imports nothing.", "");
      continue;
    }
    parts.push("| Menu item | Quantity |", "| --- | --- |");
    for (const [name, qty] of known) parts.push(`| ${name} | ${qty} |`);
    for (const [name, qty] of unknown) parts.push(`| ${name} (not on the menu: goes to Needs recipe) | ${qty} |`);
    parts.push("");
  }
  return parts.join("\n");
}

/**
 * The demo pair side by side on one A4 page, as wide as a narrow till roll
 * (58 mm), so they look like real receipts once cut out. The labels are
 * outside the cut line.
 */
const DEMO_STYLE = `
  body { display: flex; justify-content: center; align-items: flex-start; gap: 18mm; }
  .page { break-after: auto; gap: 4mm; }
  .receipt { width: 58mm; padding: 4mm 2mm 7mm; border: 0.2mm solid #ccc; }
  pre { font-size: 6.9pt; }
  .label { font-size: 7pt; width: 58mm; margin: 0; }
`;

/** One PNG per receipt (named by `fileName`) and one PDF with all of them. */
async function draw(receipts: TestReceipt[], out: string, pdf: string, fileName: (receipt: TestReceipt) => string, extraStyle = "") {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 3 });
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${STYLE}${extraStyle}</style></head><body>${receipts.map(html).join("")}</body></html>`);
    for (const receipt of receipts) {
      await page.locator(`#r${receipt.id}`).screenshot({ path: path.join(out, fileName(receipt)) });
    }
    await page.pdf({ path: path.join(out, pdf), format: "A4", printBackground: true });
  } finally {
    await browser.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const demo = args.indexOf("--demo");
  if (demo !== -1) {
    const works = demoReceipt(demoDate(args[demo + 1]));
    const warns = { ...TEST_RECEIPTS[0], about: "warns that sales would count twice." };
    const out = path.join(OUT, "demo");
    await draw([works, warns], out, "demo-receipts-to-print.pdf", (receipt) => (receipt === works ? "1-works.png" : "2-warns.png"), DEMO_STYLE);
    console.log(`Wrote the demo pair to ${path.relative(process.cwd(), out)}`);
    return;
  }
  await draw(TEST_RECEIPTS, OUT, "receipts-to-print.pdf", (receipt) => `receipt-${receipt.id}.png`);
  writeFileSync(path.join(OUT, "answers.md"), answers() + "\n");
  console.log(`Wrote ${TEST_RECEIPTS.length} receipts, the print PDF and the answers to ${path.relative(process.cwd(), OUT)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
