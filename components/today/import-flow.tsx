"use client";

import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import { analyzeSalesCsv, confirmSalesImport, previewSalesImport } from "@/app/(app)/import/actions";
import { useBusy } from "@/components/flow/use-busy";
import { FileDropZone } from "@/components/file-drop-zone";
import { FlowDone, FlowShell, type FlowError, type FlowStep } from "@/components/flow/flow-shell";
import { formatDateTime, plural } from "@/components/import/format";
import {
  COLUMN_FIELDS,
  initialChoice,
  NONE,
  TOO_LARGE,
  toColumnMap,
  type Analysis,
  type Choice,
  type Preview,
} from "@/components/import/import-flow";
import { SELECT_HEIGHT } from "@/components/ingredients/units";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DATE_FORMAT_LABELS, DATE_FORMATS, MAX_CSV_BYTES, type DateFormat } from "@/lib/validation/imports";

const ROUTE = "/today/import";

const STEPS: FlowStep[] = [
  { name: "file", title: "Choose the sales file", hint: "Export yesterday's sales per item from your POS as a CSV file." },
  { name: "columns", title: "Check the columns", hint: "These are the columns we will read. Change one if it is wrong." },
  { name: "confirm", title: "Ready to import?", hint: "Nothing is saved until you tap the button." },
];

const SUMMARY_FIELDS = COLUMN_FIELDS.filter((field) => field.required || field.key === "soldAtTime");

/** Import sales as a guided flow: file, columns, confirm. Managers and owners only (the page redirects others). */
export function ImportSalesFlow({ timeZone }: { timeZone: string }) {
  const uid = useId();
  const pathname = usePathname();
  const [busy, run] = useBusy();
  const pending = busy !== null;
  const [step, setStep] = useState(0);
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<FlowError | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // Earlier screens stay mounted: once finished and left, start fresh for the next visit.
  if (done && pathname !== ROUTE) {
    setDone(null);
    setStep(0);
    setCsvText("");
    setFileName("");
    setAnalysis(null);
    setChoice(null);
    setEditing(false);
    setPreview(null);
    setError(null);
  }

  if (done) return <FlowDone summary={done} />;

  function fail(code: string, message: string, alreadyTracked = false) {
    setError({ code, message, alreadyTracked });
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > MAX_CSV_BYTES) return fail("file_too_large", TOO_LARGE);
    run("Reading…", async () => {
      let text: string;
      try {
        text = await file.text();
      } catch {
        return fail("unreadable_file", "This file could not be read. Try exporting it again.");
      }
      try {
        const response = await analyzeSalesCsv(text);
        if (!response.ok) return fail("refused", response.message, true);
        const next = initialChoice(response.map);
        setCsvText(text);
        setFileName(file.name);
        setAnalysis(response);
        setChoice(next);
        setEditing(COLUMN_FIELDS.some((field) => field.required && next[field.key] === ""));
        setPreview(null);
        setStep(1);
      } catch {
        fail("network", "Could not reach the server. Try again.");
      }
    });
  }

  function checkFile() {
    if (!choice) return;
    setError(null);
    run("Checking…", async () => {
      try {
        const response = await previewSalesImport(csvText, toColumnMap(choice));
        if (!response.ok) {
          const first = response.errors ? Object.values(response.errors)[0]?.[0] : undefined;
          if (response.errors) setEditing(true);
          return fail("refused", first ?? response.message, true);
        }
        setPreview(response);
        setStep(2);
      } catch {
        fail("network", "Could not reach the server. Try again.");
      }
    });
  }

  function confirm() {
    if (!choice) return;
    setError(null);
    run("Importing…", async () => {
      try {
        const response = await confirmSalesImport(csvText, toColumnMap(choice), fileName);
        if (!response.ok) return fail("refused", response.message, true);
        const { ordersImported, linesWaiting } = response.result;
        setCsvText("");
        setDone(
          `Imported ${plural(ordersImported, "order", "orders")}.` +
            (linesWaiting > 0 ? ` ${plural(linesWaiting, "line needs", "lines need")} a recipe: add it under Setup.` : ""),
        );
      } catch {
        fail("network", "Could not reach the server. Nothing was imported twice: try again.");
      }
    });
  }

  function next() {
    setError(null);
    if (step === 1) checkFile();
    else if (step === 2) confirm();
  }

  function back() {
    setError(null);
    if (step === 2) setStep(1);
    else if (step === 1) setStep(0);
  }

  const newOrders = preview?.preview.orders.new ?? 0;

  return (
    <FlowShell
      task="import_sales"
      title="Import sales"
      steps={STEPS}
      step={step}
      onBack={step === 0 ? undefined : back}
      onNext={next}
      nextLabel={step === 1 ? "Check the file" : newOrders > 0 ? `Import ${plural(newOrders, "order", "orders")}` : "Nothing to import"}
      nextDisabled={step === 2 && newOrders === 0}
      hideNext={step === 0}
      pending={pending}
      pendingLabel={busy ?? undefined}
      error={error}
    >
      {step === 0 ? (
        <FileDropZone
          label={pending ? "Reading the file…" : "Choose a CSV file"}
          accept=".csv,text/csv,text/plain"
          disabled={pending}
          onFile={handleFile}
        />
      ) : null}

      {step === 1 && analysis && choice ? (
        <>
          <p className="text-base text-muted-foreground">
            {analysis.mapSource === "saved"
              ? "We are using the columns from your last import."
              : "We worked out the columns from the file."}{" "}
            <span className="tabular-nums">
              {fileName} has {plural(analysis.rowCount, "row", "rows")}.
            </span>
          </p>

          {editing ? (
            <div className="flex flex-col gap-4">
              {COLUMN_FIELDS.map((field) => {
                const value = choice[field.key];
                const taken = new Set(COLUMN_FIELDS.filter((other) => other.key !== field.key).map((other) => choice[other.key]));
                return (
                  <Field key={field.key}>
                    <FieldLabel htmlFor={`${uid}-${field.key}`}>{field.label}</FieldLabel>
                    <Select value={value === "" && !field.required ? NONE : value} onValueChange={(selected) => setChoice({ ...choice, [field.key]: selected === NONE ? "" : selected })}>
                      <SelectTrigger id={`${uid}-${field.key}`} className={`${SELECT_HEIGHT} h-14 text-base`}>
                        <SelectValue placeholder="Choose a column" />
                      </SelectTrigger>
                      <SelectContent>
                        {field.none ? <SelectItem value={NONE}>{field.none}</SelectItem> : null}
                        {analysis.headers.map((header) => (
                          <SelectItem key={header} value={header} disabled={taken.has(header)}>
                            {header}
                            {taken.has(header) ? " (used for another field)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                );
              })}
              <Field>
                <FieldLabel htmlFor={`${uid}-dateFormat`}>Date format</FieldLabel>
                <Select value={choice.dateFormat} onValueChange={(selected) => setChoice({ ...choice, dateFormat: selected as DateFormat })}>
                  <SelectTrigger id={`${uid}-dateFormat`} className={`${SELECT_HEIGHT} h-14 text-base`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DATE_FORMATS.map((format) => (
                      <SelectItem key={format} value={format}>
                        {DATE_FORMAT_LABELS[format]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          ) : (
            <>
              <dl className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card px-4 shadow-sm">
                {SUMMARY_FIELDS.map((field) => (
                  <div key={field.key} className="flex items-baseline justify-between gap-4 py-3">
                    <dt className="text-sm text-muted-foreground">{field.label.replace(" (optional)", "")}</dt>
                    <dd className="text-right text-base font-medium break-words text-foreground">{choice[field.key] || "None"}</dd>
                  </div>
                ))}
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-sm text-muted-foreground">Date format</dt>
                  <dd className="text-right text-base font-medium text-foreground">{DATE_FORMAT_LABELS[choice.dateFormat]}</dd>
                </div>
              </dl>
              <Button type="button" variant="outline" size="lg" className="h-14 w-full text-base" onClick={() => setEditing(true)}>
                Change the columns
              </Button>
            </>
          )}
        </>
      ) : null}

      {step === 2 && preview ? <ConfirmStep preview={preview} timeZone={timeZone} /> : null}
    </FlowShell>
  );
}

function ConfirmStep({ preview, timeZone }: { preview: Preview; timeZone: string }) {
  const { orders, lines, newItems, period } = preview.preview;
  const { invalidRows, invalidRowCount } = preview;
  return (
    <>
      <div className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4 shadow-sm">
        {orders.new === 0 ? (
          <p className="text-lg font-semibold text-foreground">
            {orders.alreadyImported > 0 ? "Everything in this file was already imported." : "There is nothing new to import in this file."}
          </p>
        ) : (
          <>
            <p className="text-lg font-semibold text-foreground tabular-nums">{plural(orders.new, "order", "orders")} to import</p>
            <p className="text-sm text-muted-foreground tabular-nums">
              {plural(lines.toImport, "line", "lines")}, of which {lines.willUseStock} will use stock.
            </p>
            {period ? (
              <p className="text-sm text-muted-foreground">
                Sales from {formatDateTime(period.from, timeZone)} to {formatDateTime(period.to, timeZone)}.
              </p>
            ) : null}
          </>
        )}
        {orders.alreadyImported > 0 && orders.new > 0 ? (
          <p className="text-sm text-muted-foreground tabular-nums">{plural(orders.alreadyImported, "order is", "orders are")} already in the app and will be skipped.</p>
        ) : null}
      </div>

      {newItems.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold text-foreground">New items without a recipe</h2>
          <p className="text-sm text-muted-foreground">They are added to the menu. Their sales use no stock until you add a recipe.</p>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card px-4 shadow-sm">
            {newItems.map((item) => (
              <li key={item.name} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0 break-words text-base">{item.name}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-sm text-muted-foreground tabular-nums">{plural(item.lines, "line", "lines")}</span>
                  <Badge variant="warning">Needs recipe</Badge>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {invalidRowCount > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-semibold text-foreground">Rows with problems</h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {plural(invalidRowCount, "row has a problem", "rows have problems")}. The {plural(orders.blocked, "order", "orders")} they belong to will not be imported. Fix the file and upload it again: orders already imported are skipped.
          </p>
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-danger bg-card px-4 shadow-sm">
            {invalidRows.slice(0, 10).map((row) => (
              <li key={row.rowNumber} className="py-3 text-sm">
                <span className="font-medium text-foreground tabular-nums">Line {row.rowNumber}</span>
                {row.itemName ? <span className="text-foreground">, {row.itemName}</span> : null}
                <span className="block text-danger-foreground">{row.errors.join(" ")}</span>
              </li>
            ))}
          </ul>
          {invalidRowCount > 10 ? <p className="text-sm text-muted-foreground tabular-nums">Showing the first 10 of {invalidRowCount}.</p> : null}
        </section>
      ) : null}
    </>
  );
}
