/**
 * The text of each test receipt, line by line, exactly as it is printed
 * (docs/receipts/). The parser tests read it as if text recognition had
 * read the paper perfectly.
 */
import type { ReceiptLine, TestReceipt } from "./receipts";

const WIDTH = 40;

function money(value: number, comma: boolean): string {
  const fixed = Math.abs(value).toFixed(2);
  const [whole, cents] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, comma ? "." : ",");
  return `${value < 0 ? "-" : ""}${grouped}${comma ? "," : "."}${cents}`;
}

/** Left text and right text on one line of the paper; a long left text wraps onto lines of its own. */
function row(left: string, right = ""): string[] {
  const room = WIDTH - right.length - 1;
  if (left.length <= room) return [left + " ".repeat(WIDTH - left.length - right.length) + right];
  const words = left.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if ((current + " " + word).trim().length > WIDTH) {
      lines.push(current.trim());
      current = word;
    } else current = `${current} ${word}`;
  }
  const last = current.trim();
  if (last.length <= room) lines.push(last + " ".repeat(WIDTH - last.length - right.length) + right);
  else lines.push(last, " ".repeat(WIDTH - right.length) + right);
  return lines;
}
const center = (text: string) => " ".repeat(Math.max(0, Math.floor((WIDTH - text.length) / 2))) + text;
const rule = (char = "-") => char.repeat(WIDTH);

function dateText(receipt: TestReceipt): string {
  const { year, month, day } = receipt.date;
  const p = (n: number) => String(n).padStart(2, "0");
  if (receipt.dateStyle === "iso") return `${year}-${p(month)}-${p(day)}`;
  if (receipt.dateStyle === "dmy-dot-short") return `${p(day)}.${p(month)}.${String(year).slice(2)}`;
  return `${p(day)}/${p(month)}/${year}`;
}

function lineTotal(line: Exclude<ReceiptLine, { kind: "note" }>): number {
  return (line.kind === "void" ? -1 : 1) * line.qty * Number(line.price);
}

function itemLines(receipt: TestReceipt): string[] {
  const comma = receipt.decimalComma;
  const out: string[] = [];
  let group: string | undefined;
  for (const line of receipt.lines) {
    if (line.kind === "note") {
      out.push(...row(line.text, line.amount ? money(Number(line.amount), comma) : ""));
      continue;
    }
    const total = money(lineTotal(line), comma);
    switch (receipt.layout) {
      case "classic":
        if (line.kind === "extra") out.push(...row(`  ${line.print} x${line.qty}`, total));
        else if (line.kind === "void") out.push(...row(`-${line.qty} x ${line.print}`, total));
        else out.push(...row(`${line.qty} x ${line.print}`, total));
        break;
      case "two-line":
        out.push(line.kind === "void" ? `VOID ${line.print}` : line.kind === "extra" ? `  ${line.print}` : line.print);
        out.push(...row(`   ${line.kind === "void" ? "-" : ""}${line.qty} x ${money(Number(line.price), comma)}`, total));
        break;
      case "no-prices":
        out.push(...row(line.kind === "void" ? `VOID ${line.print}` : line.print, String(line.kind === "void" ? -line.qty : line.qty)));
        break;
      case "grouped": {
        const heading = line.kind === "item" ? line.group : group;
        if (heading && heading !== group) {
          if (group) out.push("");
          out.push(`*** ${heading} ***`);
          group = heading;
        }
        out.push(...row(`${line.print}  x${line.kind === "void" ? -line.qty : line.qty}`, total));
        break;
      }
    }
  }
  return out;
}

export function receiptText(receipt: TestReceipt): string[] {
  const comma = receipt.decimalComma;
  const items = receipt.lines.filter((line): line is Exclude<ReceiptLine, { kind: "note" }> => line.kind !== "note");
  const notes = receipt.lines.filter((line) => line.kind === "note");
  const sum = receipt.totalsOnly
    ? 2318.5
    : items.reduce((total, line) => total + lineTotal(line), 0) + notes.reduce((total, line) => total + Number(line.amount ?? 0), 0);
  const card = Math.round(sum * 0.64 * 100) / 100;
  const tickets = receipt.totalsOnly ? 71 : 12 + items.length * 4;
  const number = String(100 + Number(receipt.id) * 7).padStart(4, "0");
  const lines = [
    center("TRATTORIA DEMO"),
    center("Via Roma 12 - 1012 AB Amsterdam"),
    center("P.IVA 01234567890"),
    "",
    center(receipt.till),
    rule("="),
    center(receipt.layout === "two-line" ? "END OF DAY REPORT" : "Z REPORT / CHIUSURA GIORNALIERA"),
    ...row(`N. ${number}`, `${dateText(receipt)} ${receipt.time ?? `23:4${Number(receipt.id) % 10}`}`),
    rule("="),
  ];
  if (receipt.totalsOnly) {
    lines.push(
      "VENDITE PER REPARTO",
      ...row("REPARTO 1 PIZZE", money(1642.5, comma)),
      ...row("REPARTO 2 BEVANDE", money(498.0, comma)),
      ...row("REPARTO 3 DOLCI", money(178.0, comma)),
    );
  } else {
    lines.push(receipt.layout === "no-prices" ? "ARTICOLI VENDUTI                     QTA" : "ARTICOLI VENDUTI", rule(), ...itemLines(receipt));
  }
  lines.push(
    rule(),
    ...row("TOTALE EUR", money(sum, comma)),
    ...row("CONTANTI", money(sum - card, comma)),
    ...row("CARTA / CARD", money(card, comma)),
    ...row("N. SCONTRINI", String(tickets)),
    rule("="),
    center("CHIUSURA FISCALE OK"),
    center("*** GRAZIE ***"),
  );
  return lines;
}

