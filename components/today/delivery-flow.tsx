"use client";

import { Check, PackagePlus, Plus, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { logDeliveryAction } from "@/app/(app)/deliveries/actions";
import { useBusy } from "@/components/flow/use-busy";
import { EmptyState } from "@/components/empty-state";
import { FlowDone, FlowShell, type FlowError, type FlowStep } from "@/components/flow/flow-shell";
import { defaultUnit, equivalent, type EntryValue } from "@/components/stock-entry/entry";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { EntryOption } from "@/lib/ingredients";
import { DISPLAY_UNITS, formatQty, parseQuantityInput } from "@/lib/units";
import { PACK_UNIT_PREFIX } from "@/lib/units/entry";
import { deliveryInputSchema, stockEntrySchema } from "@/lib/validation/stock-entry";
import { cn } from "@/lib/utils";

const STEPS: FlowStep[] = [
  { name: "ingredient", title: "What arrived?", hint: "Tap the ingredient." },
  { name: "amount", title: "How much?", hint: "Choose the pack, then type how many." },
  { name: "review", title: "Anything else?", hint: "Add another item, or finish and save the delivery." },
];

const EMPTY: EntryValue = { ingredientId: "", amount: "", unit: "" };

type Line = EntryValue & { key: string };

const choiceClass = (selected: boolean) =>
  cn(
    "flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 text-left text-base font-medium text-foreground shadow-sm transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    selected ? "border-2 border-primary bg-accent" : "border-border",
  );

/** Log delivery as a guided flow: ingredient, pack and quantity, then review and save. */
export function DeliveryFlow({ options, canManage }: { options: EntryOption[]; canManage: boolean }) {
  const uid = useId();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<EntryValue>(EMPTY);
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState("");
  const [supplierName, setSupplierName] = useState("");
  const [error, setError] = useState<FlowError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const pending = busy !== null;
  // Made once per delivery: a retry after a refusal reuses it, so it stays one delivery.
  const [clientId, setClientId] = useState(() => crypto.randomUUID());
  const pathname = usePathname();

  const byId = useMemo(() => new Map(options.map((option) => [option.id, option])), [options]);
  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    return options.filter((option) => option.name.toLowerCase().includes(query));
  }, [options, search]);
  const ingredient = byId.get(draft.ingredientId);

  // Earlier screens stay mounted: once finished and left, start fresh for the next visit.
  if (done && pathname !== "/today/delivery") {
    setDone(null);
    setStep(0);
    setDraft(EMPTY);
    setLines([]);
    setSearch("");
    setSupplierName("");
    setError(null);
    setClientId(crypto.randomUUID());
  }

  if (done) return <FlowDone summary={done} />;

  function fail(code: string, message: string, alreadyTracked = false) {
    setError({ code, message, alreadyTracked });
  }

  function pick(option: EntryOption) {
    setDraft({ ingredientId: option.id, amount: "", unit: defaultUnit(option) });
    setError(null);
    setStep(1);
  }

  function describe(line: EntryValue): string {
    const item = byId.get(line.ingredientId);
    if (line.unit.startsWith(PACK_UNIT_PREFIX)) {
      const pack = item?.packSizes.find((candidate) => `${PACK_UNIT_PREFIX}${candidate.id}` === line.unit);
      return `${line.amount} × ${pack?.label ?? "pack"}`;
    }
    return `${line.amount} ${line.unit}`;
  }

  function next() {
    setError(null);
    if (step === 0) {
      if (!ingredient) fail("no_ingredient", "Choose an ingredient.");
      else setStep(1);
      return;
    }
    if (step === 1) {
      const checked = stockEntrySchema.safeParse(draft);
      if (!checked.success) return fail("invalid_entry", checked.error.issues[0].message);
      const amount = parseQuantityInput(draft.amount);
      if (!amount || !amount.gt(0)) return fail("invalid_amount", "Enter a number above zero.");
      setLines((current) => [...current, { ...draft, key: crypto.randomUUID() }]);
      setDraft(EMPTY);
      setStep(2);
      return;
    }
    finish();
  }

  function back() {
    setError(null);
    if (step === 1) setStep(0);
    else if (step === 0 && lines.length > 0) setStep(2);
    else if (step === 2) {
      // Take the last item back for editing.
      const last = lines[lines.length - 1];
      if (last) {
        setDraft({ ingredientId: last.ingredientId, amount: last.amount, unit: last.unit });
        setLines((current) => current.slice(0, -1));
      }
      setStep(1);
    }
  }

  function finish() {
    const input = {
      clientId,
      supplierName,
      deliveredAt: "",
      lines: lines.map(({ ingredientId, amount, unit }) => ({ ingredientId, amount, unit })),
    };
    const checked = deliveryInputSchema.safeParse(input);
    if (!checked.success) return fail("invalid_delivery", checked.error.issues[0].message);
    run("Saving…", async () => {
      try {
        const result = await logDeliveryAction(input);
        if (result.ok) setDone(result.message ?? "Delivery logged.");
        else fail("refused", result.errors ? Object.values(result.errors)[0]?.[0] ?? result.message ?? "Could not save." : result.message ?? "Could not save.", true);
      } catch {
        fail("network", "Could not reach the server. Your items are kept; try again.");
      }
    });
  }

  if (options.length === 0) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <EmptyState title="There are no ingredients yet" description={canManage ? "Add the ingredients you buy, then log what arrives." : "Ask a manager to add the ingredients first."}>
          <Link href={canManage ? "/ingredients/new" : "/today"} className={buttonVariants({ size: "lg" })}>
            {canManage ? "Add an ingredient" : "Back to Today"}
          </Link>
        </EmptyState>
      </div>
    );
  }

  const preview = ingredient ? equivalent(ingredient, draft.amount, draft.unit) : null;

  return (
    <FlowShell
      task="log_delivery"
      title="Log delivery"
      steps={STEPS}
      step={step}
      onBack={step === 0 && lines.length === 0 ? undefined : back}
      onNext={next}
      nextLabel={step === 2 ? "Finish" : "Next"}
      nextDisabled={step === 0 ? !ingredient : step === 2 ? lines.length === 0 : false}
      pending={pending}
      error={error}
    >
      {step === 0 ? (
        <>
          <Field>
            <FieldLabel htmlFor={`${uid}-search`} className="sr-only">
              Search ingredients
            </FieldLabel>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                id={`${uid}-search`}
                type="search"
                autoComplete="off"
                placeholder="Search ingredients"
                value={search}
                className="h-14 pl-12 text-lg"
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </Field>
          {matches.length === 0 ? (
            <p className="text-base text-muted-foreground">No ingredient matches &ldquo;{search.trim()}&rdquo;.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {matches.map((option) => (
                <li key={option.id}>
                  <button type="button" className={choiceClass(option.id === draft.ingredientId)} onClick={() => pick(option)}>
                    <span>{option.name}</span>
                    {option.storageArea ? <span className="text-sm font-normal text-muted-foreground">{option.storageArea}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {step === 1 && ingredient ? (
        <>
          <p className="text-lg font-semibold text-foreground">{ingredient.name}</p>
          <div role="radiogroup" aria-label="Pack or unit" className="flex flex-col gap-2">
            {ingredient.packSizes.map((pack) => {
              const value = `${PACK_UNIT_PREFIX}${pack.id}`;
              return (
                <button
                  key={pack.id}
                  type="button"
                  role="radio"
                  aria-checked={draft.unit === value}
                  className={choiceClass(draft.unit === value)}
                  onClick={() => setDraft({ ...draft, unit: value })}
                >
                  <span>{pack.label}</span>
                  <span className="flex items-center gap-2 text-sm font-normal text-muted-foreground">
                    {formatQty(pack.qtyInBaseUnit, ingredient.baseUnit)}
                    {draft.unit === value ? <Check className="size-5 text-primary" aria-hidden /> : null}
                  </span>
                </button>
              );
            })}
            {DISPLAY_UNITS[ingredient.baseUnit].map((entry) => (
              <button
                key={entry.unit}
                type="button"
                role="radio"
                aria-checked={draft.unit === entry.unit}
                className={choiceClass(draft.unit === entry.unit)}
                onClick={() => setDraft({ ...draft, unit: entry.unit })}
              >
                <span>{ingredient.packSizes.length > 0 ? `Loose, in ${entry.unit}` : entry.unit}</span>
                {draft.unit === entry.unit ? <Check className="size-5 text-primary" aria-hidden /> : null}
              </button>
            ))}
          </div>
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor={`${uid}-amount`}>{draft.unit.startsWith(PACK_UNIT_PREFIX) ? "How many packs?" : `How many ${draft.unit}?`}</FieldLabel>
            <Input
              id={`${uid}-amount`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={draft.amount}
              aria-invalid={error ? true : undefined}
              className="h-14 text-xl font-medium tabular-nums"
              onChange={(event) => setDraft({ ...draft, amount: event.target.value })}
            />
            <p className="min-h-5 text-sm text-muted-foreground tabular-nums" aria-live="polite">
              {preview ? `= ${preview}` : ""}
            </p>
          </Field>
        </>
      ) : null}

      {step === 2 ? (
        <>
          <ul className="flex flex-col gap-2">
            {lines.map((line) => (
              <li key={line.key} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-3 pl-4 shadow-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{byId.get(line.ingredientId)?.name}</p>
                  <p className="text-sm text-muted-foreground tabular-nums">{describe(line)}</p>
                </div>
                <Button type="button" variant="destructive-outline" size="icon" onClick={() => setLines((current) => current.filter((candidate) => candidate.key !== line.key))}>
                  <Trash2 aria-hidden />
                  <span className="sr-only">Remove {byId.get(line.ingredientId)?.name}</span>
                </Button>
              </li>
            ))}
          </ul>
          {lines.length === 0 ? (
            <EmptyState size="sm" title="No items yet" description="Add the first item of this delivery." />
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-14 w-full text-base"
            onClick={() => {
              setError(null);
              setSearch("");
              setStep(0);
            }}
          >
            {lines.length === 0 ? <PackagePlus aria-hidden /> : <Plus aria-hidden />}
            Add another item
          </Button>
          <Field>
            <FieldLabel htmlFor={`${uid}-supplier`}>Supplier (optional)</FieldLabel>
            <Input
              id={`${uid}-supplier`}
              value={supplierName}
              autoComplete="off"
              maxLength={120}
              className="h-14 text-lg"
              onChange={(event) => setSupplierName(event.target.value)}
            />
          </Field>
        </>
      ) : null}
    </FlowShell>
  );
}
