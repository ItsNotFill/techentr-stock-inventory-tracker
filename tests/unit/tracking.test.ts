import { describe, expect, it } from "vitest";
import type { ReportLine } from "@/lib/variance";
import { localDay, nextOpenJob, topLosses, type TodayJob } from "@/lib/today";
import { clientEventSchema, screenName } from "@/lib/tracking/record";
import { excludedUserIds, eventsCsv, participantsCsv } from "@/lib/tracking/results";
import { buildAttempts, median, susScore, taskStats, variantStats, type StatEvent } from "@/lib/tracking/stats";

const at = (minutes: number, seconds = 0) => new Date(Date.UTC(2026, 11, 7, 9, minutes, seconds));
const ev = (userId: string, event: StatEvent["event"], task: StatEvent["task"], when: Date, variant: "A" | "B" = "A"): StatEvent => ({
  userId,
  variant,
  event,
  task,
  createdAt: when,
});

describe("attempts from events", () => {
  it("times a completed attempt from its start", () => {
    const [attempt] = buildAttempts([ev("u1", "task_started", "import_sales", at(0)), ev("u1", "task_completed", "import_sales", at(1, 30))]);
    expect(attempt).toMatchObject({ outcome: "completed", durationMs: 90_000, errors: 0 });
  });

  it("counts errors in the open attempt and ignores events of other tasks", () => {
    const [attempt] = buildAttempts([
      ev("u1", "task_started", "log_delivery", at(0)),
      ev("u1", "task_error", "log_delivery", at(1)),
      ev("u1", "task_error", "import_sales", at(1)),
      ev("u1", "task_error", "log_delivery", at(2)),
      ev("u1", "task_completed", "log_delivery", at(3)),
    ]);
    expect(attempt).toMatchObject({ task: "log_delivery", outcome: "completed", errors: 2, durationMs: 180_000 });
  });

  it("ends an attempt as abandoned on task_abandoned, on a new start, and when it never finishes", () => {
    const attempts = buildAttempts([
      ev("u1", "task_started", "count_stock", at(0)),
      ev("u1", "task_abandoned", "count_stock", at(1)),
      ev("u1", "task_started", "count_stock", at(2)),
      ev("u1", "task_started", "count_stock", at(3)),
      ev("u1", "task_completed", "count_stock", at(5)),
      ev("u1", "task_started", "count_stock", at(10)),
    ]);
    expect(attempts.map((attempt) => [attempt.outcome, attempt.durationMs])).toEqual([
      ["abandoned", null],
      ["abandoned", null],
      ["completed", 120_000],
      ["abandoned", null],
    ]);
  });

  it("ignores a completion with no open attempt", () => {
    expect(buildAttempts([ev("u1", "task_completed", "import_sales", at(0))])).toEqual([]);
  });

  it("keeps users apart", () => {
    const attempts = buildAttempts([
      ev("u1", "task_started", "find_top_loss", at(0)),
      ev("u2", "task_started", "find_top_loss", at(1)),
      ev("u1", "task_completed", "find_top_loss", at(2)),
    ]);
    expect(attempts.map((attempt) => [attempt.userId, attempt.outcome])).toEqual([
      ["u1", "completed"],
      ["u2", "abandoned"],
    ]);
  });
});

describe("stats per task and variant", () => {
  it("works out rates, median and mean", () => {
    const attempts = buildAttempts([
      ev("u1", "task_started", "import_sales", at(0)),
      ev("u1", "task_completed", "import_sales", at(1)),
      ev("u2", "task_started", "import_sales", at(0)),
      ev("u2", "task_error", "import_sales", at(1)),
      ev("u2", "task_completed", "import_sales", at(3)),
      ev("u3", "task_started", "import_sales", at(0)),
      ev("u3", "task_abandoned", "import_sales", at(2)),
    ]);
    expect(taskStats(attempts, "import_sales")).toEqual({
      task: "import_sales",
      users: 3,
      attempts: 3,
      completed: 2,
      completionRate: 2 / 3,
      medianMs: 120_000,
      meanMs: 120_000,
      errorsPerAttempt: 1 / 3,
      abandonRate: 1 / 3,
    });
    expect(taskStats(attempts, "count_stock")).toMatchObject({ attempts: 0, completionRate: null, medianMs: null });
  });

  it("splits by variant and averages SUS", () => {
    const stats = variantStats(
      [ev("a1", "screen_view", null, at(0), "A"), ev("b1", "task_started", "count_stock", at(0), "B"), ev("b2", "screen_view", null, at(0), "B")],
      [
        { variant: "B", score: 80 },
        { variant: "B", score: 70 },
      ],
    );
    expect(stats.map((row) => [row.variant, row.users, row.susAverage, row.susResponses])).toEqual([
      ["A", 1, null, 0],
      ["B", 2, 75, 2],
    ]);
    expect(stats[1].tasks.find((task) => task.task === "count_stock")).toMatchObject({ attempts: 1, completed: 0 });
  });

  it("takes the median of an even list as the middle two's mean", () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("SUS score", () => {
  it("scores the best and worst answers 100 and 0", () => {
    expect(susScore([5, 1, 5, 1, 5, 1, 5, 1, 5, 1])).toBe(100);
    expect(susScore([1, 5, 1, 5, 1, 5, 1, 5, 1, 5])).toBe(0);
    expect(susScore([3, 3, 3, 3, 3, 3, 3, 3, 3, 3])).toBe(50);
  });

  it("refuses anything but ten answers from 1 to 5", () => {
    expect(() => susScore([5, 1, 5])).toThrow();
    expect(() => susScore([6, 1, 5, 1, 5, 1, 5, 1, 5, 1])).toThrow();
  });
});

describe("what the browser may send", () => {
  it("accepts a step event and refuses a completion or personal data in meta", () => {
    expect(clientEventSchema.safeParse({ event: "step_viewed", task: "count_stock", screen: "/today/count", meta: { step: 2, item: 4 } }).success).toBe(true);
    expect(clientEventSchema.safeParse({ event: "task_completed", task: "count_stock" }).success).toBe(false);
    expect(clientEventSchema.safeParse({ event: "screen_view", meta: { "e-mail": "x@y.z" } }).success).toBe(false);
    expect(clientEventSchema.safeParse({ event: "screen_view", screen: "https://evil.example" }).success).toBe(false);
    expect(clientEventSchema.safeParse({ event: "screen_view", extra: 1 }).success).toBe(false);
  });

  it("records screens without record ids", () => {
    expect(screenName("/count/0b6c3f7e-1d2a-4c5b-9e8f-123456789abc?x=1")).toBe("/count/[id]");
  });
});

describe("results exports", () => {
  const events: Parameters<typeof eventsCsv>[0]["events"] = [
    { ...ev("u2", "task_started", "import_sales", at(0)), id: "e1", screen: "/import", meta: {} },
    { ...ev("u2", "task_completed", "import_sales", at(2)), id: "e2", screen: null, meta: { code: "a,b" } },
    { ...ev("u1", "screen_view", null, at(3), "B"), id: "e3", screen: "/today", meta: {} },
  ];
  const labels = new Map([
    ["u2", "P01"],
    ["u1", "P02"],
  ]);

  it("writes raw events with participant labels and quoted fields", () => {
    const text = eventsCsv({ events, labels });
    expect(text.split("\r\n")[0]).toBe("event_id,created_at,participant,variant,event,task,screen,meta");
    expect(text).toContain("e2,2026-12-07T09:02:00.000Z,P01,A,task_completed,import_sales,,\"{\"\"code\"\":\"\"a,b\"\"}\"");
    expect(text).not.toContain("u1");
  });

  it("writes one summary line per participant and task", () => {
    const lines = participantsCsv({ events, labels }).trim().split("\r\n");
    expect(lines).toEqual([
      "participant,variant,task,attempts,completed,errors,first_completed_seconds,fastest_seconds",
      "P01,A,import_sales,1,1,0,120.0,120.0",
    ]);
  });

  it("leaves out owners and demo accounts when asked", () => {
    const excluded = excludedUserIds([
      { userId: "o", email: "boss@example.com", role: "owner" },
      { userId: "d", email: "Staff@pizzeria-demo.example.com", role: "staff" },
      { userId: "t", email: "testA1@pizzeria-demo.example.com", role: "manager" },
      { userId: "p", email: "testP1@pizzeria-demo.example.com", role: "manager" },
      { userId: "n", email: "testB3@pizzeria-demo.example.com", role: "manager" },
    ]);
    expect([...excluded].sort()).toEqual(["d", "o", "t"]);
  });
});

describe("Today", () => {
  it("finds the local day and its bounds across a timezone", () => {
    const { day, start, end } = localDay(new Date("2026-12-07T23:30:00Z"), "Europe/Amsterdam");
    expect(day).toBe("2026-12-08");
    expect(start.toISOString()).toBe("2026-12-07T23:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-08T23:00:00.000Z");
    expect(localDay(new Date("2026-12-31T12:00:00Z"), "Europe/Amsterdam").end.toISOString()).toBe("2026-12-31T23:00:00.000Z");
  });

  it("highlights the first open job", () => {
    const job = (key: TodayJob["key"], done: boolean): TodayJob => ({ key, doneAt: done ? at(0) : null, how: done ? "data" : null });
    expect(nextOpenJob([job("import_sales", true), job("log_deliveries", false), job("count_stock", false), job("check_losses", false)])).toBe("log_deliveries");
    expect(nextOpenJob([job("import_sales", true), job("log_deliveries", true), job("count_stock", true), job("check_losses", true)])).toBeNull();
  });

  it("ranks the largest losses in euros, real losses only", () => {
    const line = (name: string, qty: string, value: string, isOpening = false): ReportLine => ({
      lineId: name,
      ingredientId: `id-${name}`,
      ingredientName: name,
      baseUnit: "g",
      storageArea: null,
      countedQty: "0",
      expectedQty: "0",
      theoreticalQty: "0",
      lateAdjustQty: "0",
      differenceQty: qty,
      unitCost: "0.008",
      differenceValue: value,
      isOpening,
    });
    const losses = topLosses([
      line("Basil", "-200", "-5.00"),
      line("Mozzarella", "-2400", "-19.20"),
      line("Flour", "500", "0.55"),
      line("Ham", "-1000", "-11.00"),
      line("Olives", "-100", "-0.75"),
      line("Opening", "-9000", "-99.00", true),
    ]);
    expect(losses.map((loss) => loss.ingredientName)).toEqual(["Mozzarella", "Ham", "Basil"]);
    expect(losses[0].explanation).toBe("2,400 g less on the shelf than the sales, deliveries and waste explain: about €19.20 gone.");
  });
});
