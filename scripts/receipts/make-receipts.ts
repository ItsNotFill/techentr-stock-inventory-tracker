/**
 * Draws the ten test end-of-day reports (tests/fixtures/receipts.ts) as a
 * till would print them:
 *
 *   docs/receipts/receipt-01.png ... receipt-10.png   one image each, for the digital test
 *   docs/receipts/receipts-to-print.pdf               A4, one receipt per page at 80 mm wide
 *   docs/receipts/answers.md                          what a correct reading finds
 *
 *   npx tsx scripts/receipts/make-receipts.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { receiptText } from "../../tests/fixtures/receipt-text";
import { expectedQuantities, TEST_RECEIPTS, type TestReceipt } from "../../tests/fixtures/receipts";

const OUT = path.resolve("docs/receipts");
function html(receipt: TestReceipt): string {
  const escaped = receiptText(receipt).map((line) => line.replace(/&/g, "&amp;").replace(/</g, "&lt;")).join("\n");
  return `<div class="page"><div class="receipt" id="r${receipt.id}"><pre>${escaped}</pre></div>
  <p class="label">Test receipt ${receipt.id}: ${receipt.about} Cut along the dashed line.</p></div>`;
}

const STYLE = `
  @page { size: A4; margin: 15mm; }
  body { margin: 0; background: white; }
  .page { break-after: page; display: flex; flex-direction: column; align-items: center; gap: 6mm; }
  .page:last-child { break-after: auto; }
  .receipt { width: 80mm; box-sizing: border-box; padding: 5mm 3mm 8mm; border: 1px dashed #999; background: white; }
  pre { margin: 0; font-family: Consolas, "Courier New", monospace; font-size: 9.6pt; line-height: 1.3; color: #111; white-space: pre; }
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

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 3 });
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${STYLE}</style></head><body>${TEST_RECEIPTS.map(html).join("")}</body></html>`);
    for (const receipt of TEST_RECEIPTS) {
      await page.locator(`#r${receipt.id}`).screenshot({ path: path.join(OUT, `receipt-${receipt.id}.png`) });
    }
    await page.pdf({ path: path.join(OUT, "receipts-to-print.pdf"), format: "A4", printBackground: true });
  } finally {
    await browser.close();
  }
  writeFileSync(path.join(OUT, "answers.md"), answers() + "\n");
  console.log(`Wrote ${TEST_RECEIPTS.length} receipts, the print PDF and the answers to ${path.relative(process.cwd(), OUT)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
