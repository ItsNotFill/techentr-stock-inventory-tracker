"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { checkRole } from "@/lib/auth/membership";
import { MANAGER_ROLES } from "@/lib/auth/roles";
import { withUser } from "@/lib/db/client";
import { confirmImport, ImportError, type ImportResult } from "@/lib/imports";
import { LedgerError } from "@/lib/ledger";
import { businessDateProblem, prepareReceiptImport, receiptDateStatus, type ReceiptDateStatus } from "@/lib/receipts/import";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { PERMISSION_DENIED } from "@/lib/validation/form";
import { businessDateSchema, MAX_RECEIPT_PHOTO_BYTES, RECEIPT_PHOTO_TYPES, receiptImportSchema } from "@/lib/validation/receipts";

// Server Actions for importing an end-of-day report from a photo (stage 9,
// DECISIONS.md 110). The text is read in the browser; the server gets the
// photo and the lines the person checked, validates both again, keeps the
// photo in the private "photos" bucket and imports the lines like a CSV.
// Owners and managers only.

const PHOTO_BUCKET = "photos";
const ALREADY_IMPORTED = "A report for this day is already imported. Undo it in the import history first, or choose another day.";
const DENIED = { ok: false as const, message: PERMISSION_DENIED.message! };

export type DateCheckResult = ({ ok: true } & ReceiptDateStatus) | { ok: false; message: string };
export type ReceiptImportResult = { ok: true; result: ImportResult } | { ok: false; message: string; errors?: Record<string, string[]> };

/** Before importing: is this day already imported, or does it have sales from a CSV? */
export async function checkReceiptDateAction(businessDate: unknown): Promise<DateCheckResult> {
  const membership = await checkRole(MANAGER_ROLES);
  if (!membership) return DENIED;
  const date = businessDateSchema.safeParse(businessDate);
  if (!date.success) return { ok: false, message: date.error.issues[0].message };
  const problem = businessDateProblem(date.data, membership.timezone);
  if (problem) return { ok: false, message: problem };
  const status = await withUser((tx) => receiptDateStatus(tx, membership.locationId, membership.timezone, date.data));
  return { ok: true, ...status };
}

/** The photo (field `photo`) and the checked report as JSON (field `report`: business date and lines). */
export async function importReceiptAction(formData: FormData): Promise<ReceiptImportResult> {
  const membership = await checkRole(MANAGER_ROLES);
  if (!membership) return DENIED;

  const photo = formData.get("photo");
  if (!(photo instanceof File) || photo.size === 0) return { ok: false, message: "Add the photo of the report." };
  if (!(RECEIPT_PHOTO_TYPES as readonly string[]).includes(photo.type))
    return { ok: false, message: "The photo must be a JPEG, PNG or WebP image." };
  if (photo.size > MAX_RECEIPT_PHOTO_BYTES) return { ok: false, message: "The photo is too large. Take it again or choose a smaller one." };

  let report: unknown;
  try {
    report = JSON.parse(String(formData.get("report") ?? ""));
  } catch {
    return { ok: false, message: "The report could not be read. Reload the page and try again." };
  }
  const parsed = receiptImportSchema.safeParse(report);
  if (!parsed.success) {
    const errors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (errors[issue.path.join(".") || "_form"] ??= []).push(issue.message);
    return { ok: false, message: parsed.error.issues[0].message, errors };
  }
  const input = parsed.data;

  const status = await withUser((tx) => receiptDateStatus(tx, membership.locationId, membership.timezone, input.businessDate));
  if (status.alreadyImported) {
    return { ok: false, message: ALREADY_IMPORTED };
  }

  // The photo first: the import row must say where it is. Removed again if the import fails.
  const extension = photo.type === "image/png" ? "png" : photo.type === "image/webp" ? "webp" : "jpg";
  const path = `${membership.locationId}/end-of-day/${input.businessDate}-${randomUUID()}.${extension}`;
  const storage = createSupabaseAdminClient().storage.from(PHOTO_BUCKET);
  const { error: uploadError } = await storage.upload(path, photo, { contentType: photo.type, upsert: false });
  if (uploadError) return { ok: false, message: "The photo could not be saved. Check the connection and try again." };

  try {
    const result = await withUser(async (tx) => {
      const prepared = await prepareReceiptImport(tx, membership.locationId, membership.timezone, input);
      const imported = await confirmImport(tx, membership.locationId, membership.userId, {
        fileName: `End-of-day report ${input.businessDate} (photo)`,
        prepared,
        photo: { path, businessDate: input.businessDate },
      });
      // Someone imported the same day a moment ago: roll back, so no empty import is left.
      if (imported.ordersImported === 0) throw new ImportError(ALREADY_IMPORTED);
      return imported;
    });
    refresh();
    return { ok: true, result };
  } catch (error) {
    // A failed clean-up must not hide why the import failed.
    await storage.remove([path]).catch(() => undefined);
    if (error instanceof ImportError || error instanceof LedgerError) return { ok: false, message: error.message };
    throw error;
  }
}
