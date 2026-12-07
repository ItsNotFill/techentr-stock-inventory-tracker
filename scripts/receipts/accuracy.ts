/**
 * How well the receipt import reads the ten test receipts: text recognition
 * (Tesseract, the same engine the browser runs), then the parser and the
 * menu matcher, compared with the answers in tests/fixtures/receipts.ts.
 *
 *   npx tsx scripts/receipts/accuracy.ts               the digital images in docs/receipts
 *   npx tsx scripts/receipts/accuracy.ts <folder>      photos: files named receipt-01*.jpg, 02*.png, ...
 *   add --text to print what was read
 */
import { readdirSync } from "node:fs";
import path from "node:path";
import { createWorker, PSM } from "tesseract.js";
import { matchMenuItem, type MenuOption } from "../../lib/receipts/match";
import { parseReceiptText } from "../../lib/receipts/parse";
import { expectedQuantities, TEST_RECEIPTS } from "../../tests/fixtures/receipts";
import { SEED_MENU } from "../seed/data";
import { OCR_PARAMETERS } from "../../lib/receipts/ocr-settings";

const MENU: MenuOption[] = [
  ...SEED_MENU.map((item) => ({ id: item.posName, posName: item.posName, displayName: item.displayName ?? null })),
  { id: "Tiramisu", posName: "Tiramisu", displayName: null },
  { id: "Panna cotta", posName: "Panna cotta", displayName: null },
];

async function main() {
  const args = process.argv.slice(2);
  const showText = args.includes("--text");
  const folder = path.resolve(args.find((arg) => !arg.startsWith("--")) ?? "docs/receipts");
  const files = readdirSync(folder).filter((file) => /\.(png|jpe?g|webp)$/i.test(file));

  const worker = await createWorker("eng");
  await worker.setParameters({ ...OCR_PARAMETERS, tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
  let linesRight = 0;
  let linesTotal = 0;
  let extra = 0;
  const rows: string[] = [];
  try {
    for (const receipt of TEST_RECEIPTS) {
      const file = files.find((name) => new RegExp(`^(receipt-)?${receipt.id}\\D`, "i").test(name));
      if (!file) {
        rows.push(`${receipt.id}  (no image)`);
        continue;
      }
      const started = Date.now();
      const { data } = await worker.recognize(path.join(folder, file));
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      if (showText) console.log(`\n--- ${file} ---\n${data.text}`);
      const parsed = parseReceiptText(data.text);
      const dateOk = JSON.stringify(parsed.date) === JSON.stringify(receipt.date);

      if (receipt.totalsOnly) {
        const ok = parsed.totalsOnly;
        linesTotal += 1;
        if (ok) linesRight += 1;
        rows.push(`${receipt.id}  ${ok ? "OK " : "BAD"}  totals only ${ok ? "recognised" : "NOT recognised"}; date ${dateOk ? "ok" : "wrong"}  (${seconds} s)`);
        continue;
      }
      const read = new Map<string, number>();
      for (const line of parsed.lines) {
        const key = matchMenuItem(line.name, MENU)?.menuItemId ?? `?${line.name}`;
        read.set(key, (read.get(key) ?? 0) + line.qty);
      }
      const expected = expectedQuantities(receipt);
      const wanted = new Map<string, number>([...expected.known, ...[...expected.unknown].map(([name, qty]) => [`?${name}`, qty] as [string, number])]);
      let right = 0;
      const wrong: string[] = [];
      for (const [key, qty] of wanted) {
        if (read.get(key) === qty) right++;
        else wrong.push(`${key.replace(/^\?/, "")}: ${read.get(key) ?? "missing"} instead of ${qty}`);
      }
      const extras = [...read.keys()].filter((key) => !wanted.has(key));
      linesRight += right;
      linesTotal += wanted.size;
      extra += extras.length;
      rows.push(
        `${receipt.id}  ${right === wanted.size && extras.length === 0 ? "OK " : "BAD"}  ${right}/${wanted.size} items right; date ${dateOk ? "ok" : "wrong"}  (${seconds} s)` +
          (wrong.length ? `\n      wrong: ${wrong.join("; ")}` : "") +
          (extras.length ? `\n      extra: ${extras.map((key) => `${key.replace(/^\?/, "")} ${read.get(key)}`).join("; ")}` : ""),
      );
    }
  } finally {
    await worker.terminate();
  }
  console.log(`\nReceipts in ${path.relative(process.cwd(), folder) || "."}:\n`);
  console.log(rows.join("\n"));
  console.log(`\nItems read right: ${linesRight} of ${linesTotal} (${Math.round((100 * linesRight) / Math.max(1, linesTotal))}%), lines read that are not on the receipt: ${extra}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
