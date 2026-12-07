import { useCallback, useState } from "react";

/**
 * "Working on it" state for a flow's actions. Not a React transition: a Server
 * Action's own router transition can keep `isPending` true after the step has
 * changed, which left the last step's button disabled. This ends exactly when
 * the task does.
 */
export function useBusy(): [label: string | null, run: (label: string, task: () => Promise<void>) => void] {
  const [label, setLabel] = useState<string | null>(null);
  const run = useCallback((next: string, task: () => Promise<void>) => {
    setLabel(next);
    void task().finally(() => setLabel(null));
  }, []);
  return [label, run];
}
