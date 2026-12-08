import { describe, expect, it } from "vitest";
import { matchMenuItem, similarity, type MenuOption } from "@/lib/receipts/match";
import { findDate, parseReceiptText } from "@/lib/receipts/parse";
import { SEED_MENU } from "../../scripts/seed/data";
import { receiptText } from "../fixtures/receipt-text";
import { expectedQuantities, TEST_RECEIPTS } from "../fixtures/receipts";

// The pizzeria's menu, plus the desserts the sample sales created without a recipe.
const MENU: MenuOption[] = [
  ...SEED_MENU.map((item) => ({ id: item.posName, posName: item.posName, displayName: item.displayName ?? null })),
  { id: "Tiramisu", posName: "Tiramisu", displayName: null },
  { id: "Panna cotta", posName: "Panna cotta", displayName: null },
];

/** What the parser and the matcher make of a text: quantities per menu item, and per printed name when not matched. */
function read(text: string) {
  const parsed = parseReceiptText(text);
  const known = new Map<string, number>();
  const unknown = new Map<string, number>();
  for (const line of parsed.lines) {
    const match = matchMenuItem(line.name, MENU);
    if (match) known.set(match.menuItemId, (known.get(match.menuItemId) ?? 0) + line.qty);
    else unknown.set(line.name, (unknown.get(line.name) ?? 0) + line.qty);
  }
  return { parsed, known, unknown };
}

describe("reading the ten test receipts as printed", () => {
  for (const receipt of TEST_RECEIPTS) {
    it(`receipt ${receipt.id}: ${receipt.about}`, () => {
      const { parsed, known, unknown } = read(receiptText(receipt).join("\n"));
      expect(parsed.date).toEqual(receipt.date);
      if (receipt.totalsOnly) {
        expect(parsed.totalsOnly).toBe(true);
        expect(parsed.lines).toEqual([]);
        return;
      }
      const expected = expectedQuantities(receipt);
      expect(Object.fromEntries(known)).toEqual(Object.fromEntries(expected.known));
      expect(Object.fromEntries(unknown)).toEqual(Object.fromEntries(expected.unknown));
      expect(parsed.totalsOnly).toBe(false);
    });
  }
});

describe("what text recognition gets wrong", () => {
  it("reads letters in place of digits in a quantity", () => {
    const { parsed } = read("ARTICOLI\nl6 x MARGHERITA   152,00\nO7 x DIAVOLA   80,50\nTOTALE 232,50");
    expect(parsed.lines.map((line) => line.qty)).toEqual([16, 7]);
  });

  it("reads a doubled times sign ('7 Xx DIAVOLA', '6 xX 12.00'), as Tesseract prints it", () => {
    const { parsed } = read("ARTICOLI\n7 Xx DIAVOLA   80,50\nMarinara\n6 xX 8.00   48.00\nTOTALE 128,50");
    expect(parsed.lines.map((line) => [line.name, line.qty])).toEqual([
      ["DIAVOLA", 7],
      ["Marinara", 6],
    ]);
  });

  it("reads a leading 0 of the day misread as 9 ('93/12/2026')", () => {
    expect(findDate("N. 0170   93/12/2026 23:40")).toEqual({ year: 2026, month: 12, day: 3 });
  });

  it("matches a name with a misread letter, and leaves a different dish unmatched", () => {
    expect(matchMenuItem("MARGHER1TA", MENU)?.menuItemId).toBe("Margherita");
    expect(matchMenuItem("CAPRICIOSA", MENU)?.menuItemId).toBe("Capricciosa");
    expect(matchMenuItem("CALZONE", MENU)).toBeNull();
    expect(matchMenuItem("PROSCIUTTO E FUNGHI CON BORDO RIPIENO", MENU)).toBeNull();
  });

  it("scores a name cut short to fit the paper as close", () => {
    expect(similarity("QUATTRO FORMAG", "Quattro Formaggi")).toBeGreaterThanOrEqual(0.82);
    expect(similarity("MAR", "Margherita")).toBeLessThan(0.82);
  });

  it("never takes totals, payments or a discount for items", () => {
    const { parsed } = read("ARTICOLI\n2 x MARINARA  16,00\nSconto 10%  -1,60\nTOTALE  14,40\nCONTANTI  14,40\nN. SCONTRINI  1");
    expect(parsed.lines).toEqual([{ text: "2 x MARINARA  16,00", name: "MARINARA", qty: 2 }]);
  });

  it("finds the date in the usual ways of printing it", () => {
    expect(findDate("N. 0135   27/11/2026 23:45")).toEqual({ year: 2026, month: 11, day: 27 });
    expect(findDate("2026-11-24 23:42")).toEqual({ year: 2026, month: 11, day: 24 });
    expect(findDate("25.11.26 23:43")).toEqual({ year: 2026, month: 11, day: 25 });
    expect(findDate("no date here")).toBeNull();
  });
});
