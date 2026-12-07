"use client";

import { useId, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { resetExperimentVariant, setExperimentVariant } from "@/app/(app)/settings/actions";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROLE_LABELS } from "@/lib/auth/roles";
import type { MemberRole } from "@/lib/db/schema/enums";

export type ExperimentRow = {
  userId: string;
  email: string;
  role: MemberRole;
  isSelf: boolean;
  /** Null when the person has not been assigned yet. */
  variant: "A" | "B" | null;
  /** How it was assigned, null when not assigned. */
  source: "random" | "override" | null;
  /** Already formatted on the server in the restaurant's timezone. */
  assignedOn: string | null;
};

export function ExperimentCard({ rows }: { rows: ExperimentRow[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Experiment</CardTitle>
        <CardDescription>
          Which version of the app each person sees in the A/B test. Version A is the usual app; Version B is the
          Today checklist with step-by-step tasks. New people get one at random on their first visit.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div>
          <Button variant="outline" className="min-h-11 w-full sm:w-auto" asChild>
            <Link href="/reports/experiment">See the results</Link>
          </Button>
        </div>
        <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>E-mail</TableHead>
                <TableHead>Version</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.userId}>
                  <TableCell>
                    <Person row={row} />
                  </TableCell>
                  <TableCell>
                    <Current row={row} />
                  </TableCell>
                  <TableCell>
                    <RowActions row={row} className="justify-end md:flex-nowrap" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        <ul className="flex flex-col gap-3 md:hidden">
          {rows.map((row) => (
            <li key={row.userId} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
              <Person row={row} />
              <Current row={row} />
              <RowActions row={row} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function Person({ row }: { row: ExperimentRow }) {
  return (
    <div className="min-w-0">
      <p className="font-medium break-all">
        {row.email}
        {row.isSelf ? <span className="font-normal text-muted-foreground"> (You)</span> : null}
      </p>
      <p className="text-sm text-muted-foreground">{ROLE_LABELS[row.role]}</p>
    </div>
  );
}

function Current({ row }: { row: ExperimentRow }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant="neutral">{row.variant ? `Version ${row.variant}` : "Not assigned yet"}</Badge>
      {row.source && row.assignedOn ? (
        <span className="text-sm text-muted-foreground">
          {row.source === "random" ? "Random" : "Set by owner"}, {row.assignedOn}
        </span>
      ) : null}
    </div>
  );
}

function RowActions({ row, className }: { row: ExperimentRow; className?: string }) {
  const uid = useId();
  const [variant, setVariant] = useOptimistic(row.variant ?? "");
  const [pending, startTransition] = useTransition();
  const [resetting, startReset] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  function change(next: string) {
    startTransition(async () => {
      setVariant(next as "A" | "B");
      const result = await setExperimentVariant(row.userId, next);
      if (result.ok) toast.success(`${row.email}: ${result.message ?? `Set to Version ${next}.`}`);
      else toast.error(result.message ?? "Could not change the version.");
    });
  }

  function reset() {
    startReset(async () => {
      const result = await resetExperimentVariant(row.userId);
      if (result.ok) toast.success(result.message ?? "Reset.");
      else toast.error(result.message ?? "Could not reset the version.");
      setConfirmOpen(false);
    });
  }

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className ?? ""}`}>
      <Select value={variant} onValueChange={change} disabled={pending}>
        <SelectTrigger id={`${uid}-variant`} className="w-full md:w-40" aria-label={`Version for ${row.email}`}>
          <SelectValue placeholder="Set version" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="A">Version A</SelectItem>
          <SelectItem value="B">Version B</SelectItem>
        </SelectContent>
      </Select>
      {row.variant ? (
        <Button
          type="button"
          variant="destructive-outline"
          className="w-full md:w-auto"
          onClick={() => setConfirmOpen(true)}
        >
          Reset
        </Button>
      ) : null}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset the version for {row.email}?</AlertDialogTitle>
            <AlertDialogDescription>Their next visit draws A or B at random.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetting}>Cancel</AlertDialogCancel>
            <Button type="button" variant="destructive" onClick={reset} disabled={resetting}>
              {resetting ? "Resetting…" : "Reset"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
