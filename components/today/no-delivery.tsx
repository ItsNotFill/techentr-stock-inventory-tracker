"use client";

import { useState, useTransition } from "react";
import { markNoDeliveryAction, unmarkNoDeliveryAction } from "@/app/(app)/today/actions";
import { Button } from "@/components/ui/button";

/** "No delivery today" and its undo, on the Log deliveries card. */
export function NoDeliveryButton({ marked }: { marked: boolean }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  function run(action: typeof markNoDeliveryAction) {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) setMessage(result.message ?? "Could not save. Try again.");
      } catch {
        setMessage("Could not reach the server. Try again.");
      }
    });
  }

  return (
    <>
      <Button type="button" variant="outline" disabled={pending} onClick={() => run(marked ? unmarkNoDeliveryAction : markNoDeliveryAction)}>
        {marked ? "Undo" : "No delivery today"}
      </Button>
      {message ? (
        <p role="alert" className="w-full text-sm text-destructive">
          {message}
        </p>
      ) : null}
    </>
  );
}
