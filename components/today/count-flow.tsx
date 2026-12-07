"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { saveCountAction, startCountAction, submitCountAction } from "@/app/(app)/count/actions";
import { EmptyState } from "@/components/empty-state";
import { FlowDone, FlowShell, type FlowError, type FlowStep } from "@/components/flow/flow-shell";
import { useBusy } from "@/components/flow/use-busy";
import { groupByArea } from "@/components/stock-entry/entry";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { EntryOption } from "@/lib/ingredients";
import { DISPLAY_UNITS, formatQty, packsToBase, parseQuantityInput, toDbQty } from "@/lib/units";
import { cn } from "@/lib/utils";

const ROUTE = "/today/count";
const NO_AREA = "No area";

/** What was typed for one ingredient: whole packs and loose amount in the base unit. */
type Typed = { packs: string; packId: string; loose: string };

type Draft = { id: string; counted: Record<string, string> } | null;

const choiceClass = (selected: boolean) =>
  cn(
    "flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 text-left text-base font-medium text-foreground shadow-sm transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    selected ? "border-2 border-primary bg-accent" : "border-border",
  );

function emptyTyped(option: EntryOption): Typed {
  const pack = option.packSizes.find((candidate) => candidate.isDefault) ?? option.packSizes[0];
  return { packs: "", packId: pack?.id ?? "", loose: "" };
}

type Total = { ok: true; qty: string | null } | { ok: false; message: string };

/** Packs and loose together, in base units (decimal maths). qty is null when nothing was typed. */
function totalOf(option: EntryOption, typed: Typed): Total {
  const packsText = typed.packs.trim();
  const looseText = typed.loose.trim();
  if (packsText === "" && looseText === "") return { ok: true, qty: null };
  const packs = packsText === "" ? null : parseQuantityInput(packsText);
  const loose = looseText === "" ? null : parseQuantityInput(looseText);
  if ((packsText !== "" && !packs) || (looseText !== "" && !loose)) return { ok: false, message: "Enter a number, for example 2 or 1.5." };
  if (packs?.isNegative() || loose?.isNegative()) return { ok: false, message: "A count cannot be below zero." };
  let total = loose ?? parseQuantityInput("0")!;
  if (packs) {
    const pack = option.packSizes.find((candidate) => candidate.id === typed.packId);
    if (!pack) return { ok: false, message: "Choose the pack." };
    total = total.plus(packsToBase(packs, pack.qtyInBaseUnit));
  }
  return { ok: true, qty: toDbQty(total) };
}

/** Count stock as a guided, blind flow: one ingredient per screen, then a review and submit. */
export function CountStockFlow({ options, draft }: { options: EntryOption[]; draft: Draft }) {
  const uid = useId();
  const pathname = usePathname();
  const everything = useMemo(
    () => groupByArea(options).flatMap(([area, items]) => items.map((item) => ({ item, area: area === "Other" ? NO_AREA : area }))),
    [options],
  );
  const areas = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { area } of everything) counts.set(area, (counts.get(area) ?? 0) + 1);
    return [...counts.entries()];
  }, [everything]);
  // "" = everything. Chosen on the Start step; the item steps and the review cover only this area.
  const [chosenArea, setChosenArea] = useState("");
  const ordered = useMemo(() => (chosenArea === "" ? everything : everything.filter(({ area }) => area === chosenArea)), [everything, chosenArea]);
  const total = ordered.length;
  const groups = useMemo(() => {
    const map = new Map<string, EntryOption[]>();
    for (const { item, area } of ordered) map.set(area, [...(map.get(area) ?? []), item]);
    return [...map.entries()];
  }, [ordered]);

  const [step, setStep] = useState(0);
  const [typed, setTyped] = useState<Record<string, Typed>>(() =>
    Object.fromEntries(
      everything.map(({ item }) => {
        const base = emptyTyped(item);
        const saved = draft?.counted[item.id];
        return [item.id, saved === undefined ? base : { ...base, loose: parseQuantityInput(saved)?.toFixed() ?? "" }];
      }),
    ),
  );
  const [sessionId, setSessionId] = useState<string | null>(draft?.id ?? null);
  // The base-unit amount last saved per ingredient ("" = nothing), so Next only saves a change.
  const [saved, setSaved] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(draft?.counted ?? {}).map(([id, qty]) => [id, toDbQty(qty)])));
  const [clientId, setClientId] = useState(() => crypto.randomUUID());
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<FlowError | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const pending = busy !== null;

  const steps = useMemo<FlowStep[]>(
    () => [
      { name: "start", title: "Count stock", hint: "Count what is on the shelf, one item at a time." },
      ...ordered.map(({ item, area }, index) => ({
        name: "item",
        title: item.name,
        hint: `${area} · Item ${index + 1} of ${total}`,
      })),
      { name: "review", title: "Check your count", hint: "Tap an item to change it. Then submit." },
    ],
    [ordered, total],
  );

  if (done && pathname !== ROUTE) {
    setDone(null);
    setStep(0);
    setSessionId(null);
    setTyped(Object.fromEntries(everything.map(({ item }) => [item.id, emptyTyped(item)])));
    setChosenArea("");
    setSaved({});
    setClientId(crypto.randomUUID());
    setNote(null);
    setError(null);
  }

  if (done) return <FlowDone summary={done} />;

  if (everything.length === 0) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <EmptyState title="There are no ingredients to count yet" description="Add the ingredients first, then count them.">
          <Link href="/ingredients/new" className={buttonVariants({ size: "lg" })}>
            Add an ingredient
          </Link>
        </EmptyState>
      </div>
    );
  }

  const reviewStep = total + 1;
  const current = step >= 1 && step <= total ? ordered[step - 1] : null;
  const unit = (option: EntryOption) => DISPLAY_UNITS[option.baseUnit][0].unit;
  const countedQty = (option: EntryOption): string | null => {
    const result = totalOf(option, typed[option.id]);
    return result.ok ? result.qty : null;
  };
  const countedNumber = ordered.filter(({ item }) => countedQty(item) !== null).length;

  function fail(code: string, message: string, alreadyTracked = false) {
    setError({ code, message, alreadyTracked });
  }

  function update(id: string, patch: Partial<Typed>) {
    setTyped((currentTyped) => ({ ...currentTyped, [id]: { ...currentTyped[id], ...patch } }));
  }

  /** Saves one ingredient, then runs `after`. Skips the call when nothing changed. */
  function saveThen(option: EntryOption, value: Typed, after: () => void) {
    const result = totalOf(option, value);
    if (!result.ok) return fail("invalid_amount", result.message);
    const amount = result.qty ?? "";
    if ((saved[option.id] ?? "") === amount || !sessionId) {
      setNote(null);
      return after();
    }
    run("Saving…", async () => {
      try {
        const response = await saveCountAction(sessionId, [{ ingredientId: option.id, amount, unit: unit(option) }]);
        if (!response.ok) {
          const first = response.errors ? Object.values(response.errors)[0]?.[0] : undefined;
          return fail("save_failed", first ?? response.message ?? "Could not save this item.");
        }
        setSaved((current) => ({ ...current, [option.id]: amount }));
        setNote(amount === "" ? null : `Saved ${option.name}`);
        after();
      } catch {
        fail("network", "Could not reach the server. Your figure is kept on this screen; try again.");
      }
    });
  }

  function start() {
    if (sessionId) return setStep(1);
    run("Starting…", async () => {
      try {
        const response = await startCountAction(clientId);
        if (!response.ok || !response.id) return fail("refused", response.message ?? "Could not start the count.", false);
        setSessionId(response.id);
        setStep(1);
      } catch {
        fail("network", "You need a connection to start a count. Try again.");
      }
    });
  }

  function submit() {
    if (!sessionId) return;
    const entries = everything.map(({ item }) => ({ ingredientId: item.id, amount: countedQty(item) ?? "", unit: unit(item) }));
    const countedNow = countedNumber;
    run("Submitting…", async () => {
      try {
        const response = await submitCountAction(sessionId, entries);
        if (!response.ok) {
          const first = response.errors ? Object.values(response.errors)[0]?.[0] : undefined;
          return fail("refused", first ?? response.message ?? "Could not submit the count.", true);
        }
        setDone(`Count submitted: ${countedNow} of ${total} items counted. A manager will review it.`);
      } catch {
        fail("network", "Could not reach the server. Your count is kept; try again.");
      }
    });
  }

  function next() {
    setError(null);
    if (step === 0) return start();
    if (step === reviewStep) return submit();
    if (current) saveThen(current.item, typed[current.item.id], () => setStep(step + 1));
  }

  function back() {
    setError(null);
    setNote(null);
    if (current) saveThen(current.item, typed[current.item.id], () => setStep(step - 1));
    else if (step === reviewStep) setStep(total);
  }

  function skip() {
    if (!current) return;
    setError(null);
    const cleared = emptyTyped(current.item);
    update(current.item.id, cleared);
    saveThen(current.item, cleared, () => setStep(step + 1));
  }

  const option = current?.item;
  const typedNow = option ? typed[option.id] : null;
  const preview = option && typedNow ? totalOf(option, typedNow) : null;

  return (
    <FlowShell
      task="count_stock"
      title="Count stock"
      steps={steps}
      step={step}
      onBack={step === 0 ? undefined : back}
      onNext={next}
      nextLabel={step === 0 ? (draft || sessionId ? "Continue counting" : "Start counting") : step === reviewStep ? "Submit count" : step === total ? "Review" : "Next"}
      pending={pending}
      pendingLabel={busy ?? undefined}
      error={error}
    >
      {step === 0 ? (
        <>
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-sm">
            <p className="text-base text-foreground">
              You will see each ingredient on its own screen. Count what is really there. You will not see what the system expects.
            </p>
            {countedNumber > 0 ? (
              <p className="text-sm text-muted-foreground tabular-nums">You already counted {countedNumber}: your count in progress is kept.</p>
            ) : null}
          </div>
          <div role="radiogroup" aria-label="Which area are you counting?" className="flex flex-col gap-2">
            <h2 className="text-base font-semibold text-foreground">Which area are you counting?</h2>
            {[["", "Everything", everything.length] as const, ...areas.map(([area, count]) => [area, area, count] as const)].map(([value, label, count]) => (
              <button
                key={value || "everything"}
                type="button"
                role="radio"
                aria-checked={chosenArea === value}
                className={choiceClass(chosenArea === value)}
                onClick={() => setChosenArea(value)}
              >
                <span>
                  {label} <span className="font-normal text-muted-foreground tabular-nums">({count} {count === 1 ? "item" : "items"})</span>
                </span>
                {chosenArea === value ? <Check className="size-5 text-primary" aria-hidden /> : null}
              </button>
            ))}
          </div>
        </>
      ) : null}

      {option && typedNow ? (
        <>
          {note ? (
            <p className="flex items-center gap-1.5 text-sm font-medium text-success-foreground" aria-live="polite">
              <Check className="size-4" aria-hidden />
              {note}
            </p>
          ) : null}

          {option.packSizes.length > 0 ? (
            <div className="flex flex-col gap-3">
              {option.packSizes.length > 1 ? (
                <div role="radiogroup" aria-label="Pack size" className="flex flex-col gap-2">
                  {option.packSizes.map((pack) => (
                    <button
                      key={pack.id}
                      type="button"
                      role="radio"
                      aria-checked={typedNow.packId === pack.id}
                      className={choiceClass(typedNow.packId === pack.id)}
                      onClick={() => update(option.id, { packId: pack.id })}
                    >
                      <span>{pack.label}</span>
                      <span className="flex items-center gap-2 text-sm font-normal text-muted-foreground tabular-nums">
                        {formatQty(pack.qtyInBaseUnit, option.baseUnit)}
                        {typedNow.packId === pack.id ? <Check className="size-5 text-primary" aria-hidden /> : null}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              <Field>
                <FieldLabel htmlFor={`${uid}-packs`}>Full packs{option.packSizes.length === 1 ? ` (${option.packSizes[0].label})` : ""}</FieldLabel>
                <Input
                  id={`${uid}-packs`}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0"
                  value={typedNow.packs}
                  className="h-14 text-xl font-medium tabular-nums"
                  onChange={(event) => update(option.id, { packs: event.target.value })}
                />
              </Field>
            </div>
          ) : null}

          <Field data-invalid={error?.code === "invalid_amount" ? true : undefined}>
            <FieldLabel htmlFor={`${uid}-loose`}>{option.packSizes.length > 0 ? `Loose, in ${unit(option)}` : `How many ${unit(option)}?`}</FieldLabel>
            <Input
              id={`${uid}-loose`}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={typedNow.loose}
              aria-invalid={error?.code === "invalid_amount" ? true : undefined}
              className="h-14 text-xl font-medium tabular-nums"
              onChange={(event) => update(option.id, { loose: event.target.value })}
            />
          </Field>

          <p className="min-h-6 text-lg font-semibold text-foreground tabular-nums" aria-live="polite">
            {preview?.ok && preview.qty !== null ? `= ${formatQty(preview.qty, option.baseUnit)}` : ""}
          </p>

          <Button type="button" variant="outline" size="lg" className="h-14 w-full text-base" disabled={pending} onClick={skip}>
            Skip for now
          </Button>
        </>
      ) : null}

      {step === reviewStep ? (
        <>
          <p className="text-base font-medium text-foreground tabular-nums" aria-live="polite">
            {countedNumber} of {total} counted
          </p>
          {groups.map(([area, items]) => (
            <section key={area} className="flex flex-col gap-2">
              <h2 className="text-base font-semibold text-foreground">{area}</h2>
              <ul className="flex flex-col gap-2">
                {items.map((item) => {
                  const qty = countedQty(item);
                  const index = ordered.findIndex((entry) => entry.item.id === item.id);
                  return (
                    <li key={item.id}>
                      <button type="button" className={choiceClass(false)} onClick={() => { setError(null); setNote(null); setStep(index + 1); }}>
                        <span>{item.name}</span>
                        {qty === null ? (
                          <span className="text-sm font-normal text-muted-foreground">Not counted</span>
                        ) : (
                          <span className="text-base font-semibold tabular-nums">{formatQty(qty, item.baseUnit)}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      ) : null}
    </FlowShell>
  );
}
