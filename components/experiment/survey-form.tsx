"use client";

import { useId, useState, useTransition } from "react";
import { CheckCircle2 } from "lucide-react";
import { submitSurveyAction } from "@/app/(app)/survey/actions";
import { EmptyState } from "@/components/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const CHOICES = [
  { value: 1, label: "Strongly disagree" },
  { value: 2, label: "Disagree" },
  { value: 3, label: "Neutral" },
  { value: 4, label: "Agree" },
  { value: 5, label: "Strongly agree" },
] as const;

/** The ten usability statements, five big choices each. The score is never shown to the participant. */
export function SurveyForm({ statements, alreadyAnswered }: { statements: string[]; alreadyAnswered: boolean }) {
  const uid = useId();
  const [answers, setAnswers] = useState<(number | null)[]>(() => statements.map(() => null));
  const [missing, setMissing] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function choose(index: number, value: number) {
    setAnswers((current) => current.map((answer, i) => (i === index ? value : answer)));
    setMissing((current) => current.filter((n) => n !== index + 1));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const unanswered = answers.flatMap((answer, index) => (answer === null ? [index + 1] : []));
    if (unanswered.length > 0) {
      setMissing(unanswered);
      setMessage("Please answer every statement.");
      return;
    }
    setMessage(null);
    startTransition(async () => {
      const result = await submitSurveyAction(answers);
      if (result.ok) {
        setDone(true);
      } else {
        setMissing(result.missing ?? []);
        setMessage(result.message ?? "Could not save your answers.");
      }
    });
  }

  if (done) {
    return (
      <EmptyState icon={CheckCircle2} title="Thank you" description="Your answers are saved. You can close this page." />
    );
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 pb-24">
      {alreadyAnswered ? (
        <Alert>
          <AlertDescription>You already answered these questions. Sending again replaces your earlier answers.</AlertDescription>
        </Alert>
      ) : null}
      {statements.map((statement, index) => {
        const number = index + 1;
        const isMissing = missing.includes(number);
        const name = `${uid}-q${number}`;
        const errorId = `${name}-error`;
        return (
          <fieldset
            key={statement}
            aria-describedby={isMissing ? errorId : undefined}
            className={cn("flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm", isMissing ? "border-destructive" : "border-border")}
          >
            <legend className="float-left w-full text-base font-medium">
              <span className="text-muted-foreground">{number}. </span>
              {statement}
            </legend>
            <div className="clear-both grid grid-cols-1 gap-2 sm:grid-cols-5">
              {CHOICES.map((choice) => {
                const id = `${name}-${choice.value}`;
                const selected = answers[index] === choice.value;
                return (
                  <div key={choice.value}>
                    <input
                      type="radio"
                      id={id}
                      name={name}
                      value={choice.value}
                      checked={selected}
                      onChange={() => choose(index, choice.value)}
                      className="peer sr-only"
                    />
                    <label
                      htmlFor={id}
                      className={cn(
                        "flex min-h-12 cursor-pointer items-center justify-center rounded-md border px-3 py-2 text-center text-sm font-medium transition-colors hover:bg-row-hover peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
                        selected ? "border-primary bg-primary text-primary-foreground hover:bg-primary-hover" : "border-border bg-card text-foreground",
                      )}
                    >
                      {choice.label}
                    </label>
                  </div>
                );
              })}
            </div>
            {isMissing ? (
              <p id={errorId} className="text-sm font-medium text-destructive">
                Please choose an answer.
              </p>
            ) : null}
          </fieldset>
        );
      })}
      {message ? (
        <Alert variant="destructive" aria-live="polite">
          <AlertDescription>
            {message}
            {missing.length > 0 ? ` Missing: ${missing.join(", ")}.` : ""}
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="sticky bottom-20 z-10 md:bottom-4">
        <Button type="submit" size="lg" disabled={pending} className="min-h-14 w-full text-base md:w-auto">
          {pending ? "Sending…" : "Send answers"}
        </Button>
      </div>
    </form>
  );
}
