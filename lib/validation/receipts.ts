import { z } from "zod";

/** At most this many lines on one end-of-day report. */
export const MAX_RECEIPT_LINES = 200;
/** The photo as the phone sends it, after it was made smaller (lib/receipts/ocr-client.ts). */
export const MAX_RECEIPT_PHOTO_BYTES = 4 * 1024 * 1024;
export const RECEIPT_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const businessDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the day the report is for.");

/** One line of the report as the person checked it on the review screen. */
export const receiptLineSchema = z.object({
  /** As printed (and corrected): becomes a new menu item when no menu item is chosen. */
  name: z.string().trim().min(1, "Every line needs a name.").max(120, "Use at most 120 characters."),
  qty: z
    .number("Enter a whole number.")
    .int("Enter a whole number.")
    .min(-9999, "That is too many.")
    .max(9999, "That is too many.")
    .refine((value) => value !== 0, "Enter a quantity, or remove the line."),
  /** The menu item it is; null for an item the menu does not have yet (it goes to Needs recipe). */
  menuItemId: z.uuid().nullable(),
});

export const receiptImportSchema = z.object({
  businessDate: businessDateSchema,
  lines: z
    .array(receiptLineSchema)
    .min(1, "There is nothing to import: add at least one line.")
    .max(MAX_RECEIPT_LINES, `A report can have at most ${MAX_RECEIPT_LINES} lines.`),
});

export type ReceiptLineInput = z.infer<typeof receiptLineSchema>;
export type ReceiptImportInput = z.infer<typeof receiptImportSchema>;
