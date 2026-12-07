import { describe, expect, it } from "vitest";
import { percentOf, weekLabel, weekStarts } from "@/lib/dashboard/owner-charts-math";

describe("weekStarts", () => {
  it("ends with the Monday of the current week and counts back in 7-day steps", () => {
    // Wednesday 3 December 2025
    const weeks = weekStarts(new Date("2025-12-03T12:00:00Z"), "Europe/Amsterdam", 3);
    expect(weeks).toEqual(["2025-11-17", "2025-11-24", "2025-12-01"]);
  });
  it("treats Sunday as the last day of the week", () => {
    expect(weekStarts(new Date("2025-12-07T12:00:00Z"), "Europe/Amsterdam", 1)).toEqual(["2025-12-01"]);
    expect(weekStarts(new Date("2025-12-08T12:00:00Z"), "Europe/Amsterdam", 1)).toEqual(["2025-12-08"]);
  });
  it("uses the location's timezone for the day", () => {
    // Sunday 23:30 UTC is already Monday in Amsterdam, still Sunday in New York
    const now = new Date("2025-12-07T23:30:00Z");
    expect(weekStarts(now, "Europe/Amsterdam", 1)).toEqual(["2025-12-08"]);
    expect(weekStarts(now, "America/New_York", 1)).toEqual(["2025-12-01"]);
  });
  it("gives eight weeks by default, across a daylight-saving change", () => {
    const weeks = weekStarts(new Date("2025-11-05T12:00:00Z"), "Europe/Amsterdam");
    expect(weeks).toHaveLength(8);
    expect(weeks[0]).toBe("2025-09-15");
    expect(weeks[7]).toBe("2025-11-03");
  });
});

describe("weekLabel", () => {
  it("is day and short month", () => {
    expect(weekLabel("2025-10-06")).toBe("6 Oct");
  });
});

describe("percentOf", () => {
  it("rounds to one decimal", () => {
    expect(percentOf("31.50", "100.00")).toBe("31.5");
    expect(percentOf("1", "3")).toBe("33.3");
  });
  it("is null without sales", () => {
    expect(percentOf("5", "0")).toBeNull();
  });
});
