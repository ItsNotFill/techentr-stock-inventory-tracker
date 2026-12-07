/**
 * Tesseract settings shared by the browser (the receipt photo screen) and
 * the accuracy check (scripts/receipts/accuracy.ts), so both read the same way.
 */
export const OCR_PARAMETERS = {
  // Keep the runs of spaces between a name and its price: the parser splits on them.
  preserve_interword_spaces: "1",
  // A receipt is one column of text lines.
  user_defined_dpi: "300",
} as const;
