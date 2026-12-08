"use client";

import { Camera, ChevronDown, CircleCheck, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { checkReceiptDateAction, importReceiptAction, type DateCheckResult } from "@/app/(app)/import/photo/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { ImportResult } from "@/lib/imports";
import { preparePhoto, readReceiptText, type OcrProgress, type PreparedPhoto } from "@/lib/receipts/ocr-client";
import { matchMenuItem, type MenuOption } from "@/lib/receipts/match";
import { parseReceiptText } from "@/lib/receipts/parse";
import { MAX_RECEIPT_LINES, receiptImportSchema } from "@/lib/validation/receipts";
import { cn } from "@/lib/utils";
import { plural } from "./format";

const selectClass =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base text-foreground transition-colors outline-none hover:border-muted-foreground/50 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-muted aria-invalid:border-destructive md:h-10 md:text-sm";

type Row = { key: number; name: string; qty: string; menuItemId: string };
type Stage = "start" | "reading" | "review" | "done";
type DateStatus = { state: "checking" } | { state: "failed"; message: string } | { state: "ok"; alreadyImported: boolean; ordersThatDay: number };

const QTY_PATTERN = /^-?\d{1,4}$/;
const rowQty = (row: Row) => (QTY_PATTERN.test(row.qty.trim()) ? Number(row.qty.trim()) : NaN);
const rowProblem = (row: Row): string | null => {
  if (!row.name.trim()) return "Enter a name.";
  const qty = rowQty(row);
  if (Number.isNaN(qty)) return "Enter a whole number.";
  if (qty === 0) return "Enter a quantity, or remove the line.";
  return null;
};

function pad(value: number) {
  return String(value).padStart(2, "0");
}

export function ReceiptPhotoFlow({
  menu,
  today,
  earliest,
  yesterday,
}: {
  menu: MenuOption[];
  /** Today, the oldest day the app accepts, and yesterday, in the restaurant's timezone (YYYY-MM-DD). */
  today: string;
  earliest: string;
  yesterday: string;
}) {
  const uid = useId();
  const [stage, setStage] = useState<Stage>("start");
  const [progress, setProgress] = useState<OcrProgress>({ stage: "loading", progress: 0 });
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [rawText, setRawText] = useState("");
  const [totalsOnly, setTotalsOnly] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [date, setDate] = useState(yesterday);
  const [dateStatus, setDateStatus] = useState<DateStatus>({ state: "checking" });
  const [readError, setReadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const checkCounter = useRef(0);

  function releasePhoto() {
    if (photo) URL.revokeObjectURL(photo.url);
  }

  function reset() {
    releasePhoto();
    setStage("start");
    setPhoto(null);
    setRawText("");
    setTotalsOnly(false);
    setRows([]);
    setDate(yesterday);
    setReadError(null);
    setMessage(null);
    setResult(null);
  }

  async function checkDate(value: string) {
    const ticket = ++checkCounter.current;
    if (value < earliest || value > today) {
      setDateStatus({
        state: "failed",
        message: value > today ? "The report cannot be for a day in the future." : "The report can be at most 31 days old.",
      });
      return;
    }
    setDateStatus({ state: "checking" });
    let response: DateCheckResult;
    try {
      response = await checkReceiptDateAction(value);
    } catch {
      if (ticket === checkCounter.current) setDateStatus({ state: "failed", message: "The day could not be checked. Try again." });
      return;
    }
    if (ticket !== checkCounter.current) return;
    setDateStatus(
      response.ok
        ? { state: "ok", alreadyImported: response.alreadyImported, ordersThatDay: response.ordersThatDay }
        : { state: "failed", message: response.message },
    );
  }

  function changeDate(value: string) {
    setDate(value);
    setMessage(null);
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) void checkDate(value);
    else setDateStatus({ state: "failed", message: "Choose the day the report is for." });
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    releasePhoto();
    setPhoto(null);
    setReadError(null);
    setMessage(null);
    setProgress({ stage: "loading", progress: 0 });
    setStage("reading");
    try {
      const prepared = await preparePhoto(file);
      setPhoto(prepared);
      const text = await readReceiptText(prepared.blob, setProgress);
      const parsed = parseReceiptText(text);
      let key = 1;
      setRows(
        parsed.lines.map((line) => {
          const match = matchMenuItem(line.name, menu);
          return { key: key++, name: line.name, qty: String(line.qty), menuItemId: match?.menuItemId ?? "" };
        }),
      );
      setNextKey(key);
      setRawText(text);
      setTotalsOnly(parsed.totalsOnly || parsed.lines.length === 0);
      const read = parsed.date ? `${parsed.date.year}-${pad(parsed.date.month)}-${pad(parsed.date.day)}` : null;
      const chosen = read && read >= earliest && read <= today ? read : yesterday;
      setDate(chosen);
      void checkDate(chosen);
      setStage("review");
    } catch (error) {
      setReadError(error instanceof Error && error.message ? error.message : "The photo could not be read.");
      setStage("start");
    }
  }

  function updateRow(key: number, patch: Partial<Row>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setMessage(null);
  }

  function addRow() {
    setRows((current) => [...current, { key: nextKey, name: "", qty: "1", menuItemId: "" }]);
    setNextKey(nextKey + 1);
  }

  const problems = rows.map(rowProblem);
  const rowsValid = rows.length > 0 && problems.every((problem) => problem === null) && rows.length <= MAX_RECEIPT_LINES;
  const blockedByDate = dateStatus.state !== "ok" || dateStatus.alreadyImported;
  const canImport = rowsValid && !blockedByDate && !importing && !!photo;

  async function runImport() {
    if (!photo) return;
    if (!canImport) return;
    const report = {
      businessDate: date,
      lines: rows.map((row) => ({ name: row.name.trim(), qty: rowQty(row), menuItemId: row.menuItemId || null })),
    };
    const parsed = receiptImportSchema.safeParse(report);
    if (!parsed.success) {
      setMessage(parsed.error.issues[0].message);
      return;
    }
    const formData = new FormData();
    formData.set("photo", new File([photo.blob], "report.jpg", { type: "image/jpeg" }));
    formData.set("report", JSON.stringify(parsed.data));
    setImporting(true);
    setMessage(null);
    try {
      const response = await importReceiptAction(formData);
      if (!response.ok) {
        setMessage(response.message);
        return;
      }
      toast.success(`Imported ${plural(response.result.linesImported, "line", "lines")}.`);
      setResult(response.result);
      setStage("done");
    } catch {
      setMessage("The import did not go through. Check the connection and try again.");
    } finally {
      setImporting(false);
    }
  }

  if (stage === "done" && result) {
    return (
      <div className="flex flex-col items-start gap-4 rounded-lg border border-border bg-card p-5 shadow-sm md:p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <CircleCheck className="size-5 shrink-0 text-success-foreground" aria-hidden />
          Imported {plural(result.linesImported, "line", "lines")} from the photo
        </h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
          {result.linesDepleted > 0 ? <li>{plural(result.linesDepleted, "line", "lines")} used stock.</li> : null}
          {result.linesWaiting > 0 ? (
            <li>
              {plural(result.linesWaiting, "line waits", "lines wait")} for a recipe.{" "}
              <Link href="/unmapped" className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover">
                Add recipes
              </Link>
            </li>
          ) : null}
          {result.itemsCreated.length > 0 ? <li>New items added to the menu: {result.itemsCreated.join(", ")}.</li> : null}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="lg" onClick={reset}>
            Import another photo
          </Button>
          <Link href="/import" className={buttonVariants({ variant: "outline", size: "lg" })}>
            See the import history
          </Link>
        </div>
      </div>
    );
  }

  if (stage === "start" || stage === "reading") {
    const reading = stage === "reading";
    const percent = Math.round(progress.progress * 100);
    return (
      <div className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 shadow-sm md:p-6">
        {readError ? (
          <Alert variant="destructive">
            <AlertDescription>{readError} Take the photo again, flat and in good light.</AlertDescription>
          </Alert>
        ) : null}
        {reading ? (
          <div className="flex flex-col gap-3" role="status">
            <p className="font-medium">
              {progress.stage === "loading" ? "Downloading the text reader…" : `Reading the report… ${percent}%`}
            </p>
            <div
              role="progressbar"
              aria-label="Reading the report"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
            </div>
            <p className="text-sm text-muted-foreground">
              The first time this takes a little longer. The photo is read on this device.
            </p>
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Print the item report of the day from the till (item or PLU sales, not only the totals), lay it flat and take
              a photo.
            </p>
            <label
              htmlFor={`${uid}-photo`}
              className="flex min-h-44 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border p-6 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring hover:border-primary hover:bg-accent/50"
            >
              <span className="flex size-11 items-center justify-center rounded-full bg-accent text-primary">
                <Camera className="size-5" aria-hidden />
              </span>
              <span className={buttonVariants({ size: "lg", className: "pointer-events-none" })}>
                {readError ? "Try again" : "Take or choose a photo"}
              </span>
              <span className="text-sm text-muted-foreground">JPEG, PNG or WebP</span>
              <input
                id={`${uid}-photo`}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  void handleFile(file);
                }}
              />
            </label>
          </>
        )}
      </div>
    );
  }

  const dateId = `${uid}-date`;
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:items-start">
      <div className="flex flex-col gap-3 md:sticky md:top-4">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo.url}
            alt="The photo of the report"
            className="max-h-64 w-full rounded-lg border border-border bg-card object-contain md:max-h-[75vh]"
          />
        ) : null}
        <Button type="button" variant="outline" size="lg" onClick={reset}>
          Use another photo
        </Button>
        <details className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
          <summary className="flex min-h-9 cursor-pointer items-center justify-between gap-2 font-medium">
            What the reader saw
            <ChevronDown className="size-4 shrink-0" aria-hidden />
          </summary>
          <pre className="mt-2 max-h-72 overflow-auto font-mono text-xs break-words whitespace-pre-wrap text-muted-foreground">
            {rawText.trim() || "Nothing was read."}
          </pre>
        </details>
      </div>

      <div className="flex flex-col gap-5">
        {message ? (
          <Alert variant="destructive">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        ) : null}

        {totalsOnly ? (
          <Alert variant="warning">
            <AlertDescription>
              {rows.length === 0 ? "No item lines were read. " : ""}This report has only totals, so it cannot be imported as it is.
              Print the till&apos;s item report (item or PLU sales) and take a photo of that. You can also add the lines by
              hand below.
            </AlertDescription>
          </Alert>
        ) : null}

        <Field>
          <FieldLabel htmlFor={dateId}>Business date</FieldLabel>
          <Input
            id={dateId}
            type="date"
            min={earliest}
            max={today}
            value={date}
            onChange={(event) => changeDate(event.target.value)}
            className="max-w-56"
          />
          <FieldDescription>The day this report is for. Up to 31 days back.</FieldDescription>
        </Field>
        {dateStatus.state === "failed" ? (
          <Alert variant="destructive">
            <AlertDescription>{dateStatus.message}</AlertDescription>
          </Alert>
        ) : null}
        {dateStatus.state === "ok" && dateStatus.alreadyImported ? (
          <Alert variant="destructive">
            <AlertDescription>
              A report for this day is already imported. Undo it in the import history first, or choose another day.
            </AlertDescription>
          </Alert>
        ) : null}
        {dateStatus.state === "ok" && !dateStatus.alreadyImported && dateStatus.ordersThatDay > 0 ? (
          <Alert variant="warning">
            <AlertDescription>
              {plural(dateStatus.ordersThatDay, "order", "orders")} from a CSV import {dateStatus.ordersThatDay === 1 ? "is" : "are"}{" "}
              already on this day. Importing this report as well counts those sales twice.
            </AlertDescription>
          </Alert>
        ) : null}

        <section className="flex flex-col gap-3" aria-label="Lines read from the report">
          <h2 className="text-lg font-semibold tracking-tight">Lines ({rows.length})</h2>
          {rows.length === 0 ? <p className="text-sm text-muted-foreground">No lines yet.</p> : null}
          <ul className="flex flex-col gap-3">
            {rows.map((row, index) => {
              const problem = problems[index];
              const number = index + 1;
              const needsRecipe = row.menuItemId === "";
              return (
                <li key={row.key} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3 shadow-sm">
                  <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-end gap-2">
                    <Field data-invalid={problem ? true : undefined}>
                      <FieldLabel htmlFor={`${uid}-name-${row.key}`}>Name {number}</FieldLabel>
                      <Input
                        id={`${uid}-name-${row.key}`}
                        value={row.name}
                        maxLength={120}
                        aria-invalid={problem ? true : undefined}
                        onChange={(event) => updateRow(row.key, { name: event.target.value })}
                      />
                    </Field>
                    <Field data-invalid={problem ? true : undefined}>
                      <FieldLabel htmlFor={`${uid}-qty-${row.key}`}>Quantity {number}</FieldLabel>
                      <Input
                        id={`${uid}-qty-${row.key}`}
                        inputMode="numeric"
                        value={row.qty}
                        aria-invalid={problem ? true : undefined}
                        className="text-right tabular-nums"
                        onChange={(event) => updateRow(row.key, { qty: event.target.value })}
                      />
                    </Field>
                    <Button
                      type="button"
                      variant="destructive-outline"
                      size="icon"
                      onClick={() => setRows((current) => current.filter((other) => other.key !== row.key))}
                    >
                      <Trash2 aria-hidden />
                      <span className="sr-only">Remove line {number}</span>
                    </Button>
                  </div>
                  {problem ? <p className="text-sm text-destructive">{problem}</p> : null}
                  <Field>
                    <FieldLabel htmlFor={`${uid}-item-${row.key}`}>Menu item {number}</FieldLabel>
                    <select
                      id={`${uid}-item-${row.key}`}
                      className={selectClass}
                      value={row.menuItemId}
                      onChange={(event) => updateRow(row.key, { menuItemId: event.target.value })}
                    >
                      <option value="">New item: needs recipe</option>
                      {menu.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.displayName ?? item.posName}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {needsRecipe ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <Badge variant="warning">Needs recipe</Badge>
                      <span>Added to Needs recipe. It uses no stock until it has a recipe.</span>
                    </div>
                  ) : null}
                  {rowQty(row) < 0 ? <p className="text-sm text-muted-foreground">Negative quantity: a cancelled line.</p> : null}
                </li>
              );
            })}
          </ul>
          <div>
            <Button type="button" variant="outline" size="lg" onClick={addRow} disabled={rows.length >= MAX_RECEIPT_LINES}>
              <Plus aria-hidden />
              Add a line
            </Button>
          </div>
        </section>

        <div
          className={cn(
            "sticky bottom-[calc(var(--tabbar-height)+env(safe-area-inset-bottom))] z-10 -mx-4 border-t border-border bg-card p-4",
            "md:bottom-4 md:mx-0 md:rounded-lg md:border",
          )}
        >
          <Button type="button" size="lg" className="h-12 w-full text-base md:w-auto" disabled={!canImport} onClick={runImport}>
            {importing ? "Importing…" : `Import ${plural(rows.length, "line", "lines")}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
