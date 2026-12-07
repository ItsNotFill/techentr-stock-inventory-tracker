import { NextResponse, type NextRequest } from "next/server";
import { checkRole, getMyLocations } from "@/lib/auth/membership";
import { OWNER_ROLES } from "@/lib/auth/roles";
import { withUser } from "@/lib/db/client";
import { eventsCsv, getExperimentResults, participantsCsv } from "@/lib/tracking/results";

/** The two CSV downloads of the experiment results. Owners only; checked here, RLS checks again. */
export async function GET(request: NextRequest) {
  const membership = await checkRole(OWNER_ROLES);
  if (!membership) return new NextResponse("Forbidden", { status: 403 });

  const file = request.nextUrl.searchParams.get("file");
  if (file !== "events" && file !== "participants") return new NextResponse("Unknown file", { status: 400 });
  const excludeDemoAndOwners = request.nextUrl.searchParams.get("include") !== "all";

  const locationIds = (await getMyLocations())
    .filter((location) => location.organizationId === membership.organizationId && location.role === "owner")
    .map((location) => location.locationId);
  const results = await withUser((tx) => getExperimentResults(tx, locationIds, { excludeDemoAndOwners }));
  const body = file === "events" ? eventsCsv(results) : participantsCsv(results);
  const date = new Date().toISOString().slice(0, 10);
  const name = file === "events" ? `ab-test-events-${date}.csv` : `ab-test-participants-${date}.csv`;
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
