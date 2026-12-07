"use client";

import { useId } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Switch } from "@/components/ui/switch";

/** "Leave out demo and owner accounts": kept in the URL (`?include=all` when off). */
export function IncludeSwitch({ leaveOut }: { leaveOut: boolean }) {
  const uid = useId();
  const router = useRouter();
  const pathname = usePathname();
  return (
    <div className="flex min-h-11 items-center gap-3">
      <Switch
        id={`${uid}-leave-out`}
        checked={leaveOut}
        onCheckedChange={(checked) => router.replace(checked ? pathname : `${pathname}?include=all`)}
      />
      <label htmlFor={`${uid}-leave-out`} className="cursor-pointer text-sm font-medium">
        Leave out demo and owner accounts
      </label>
    </div>
  );
}
