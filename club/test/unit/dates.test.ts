import { afterEach, expect, it, vi } from "vitest";
import { dayOf, daysSince, formatDay, isNewAlbum, isNewClimber } from "../../src/model/dates";

afterEach(() => vi.unstubAllEnvs());

it.each(["Asia/Jerusalem", "America/Los_Angeles", "Pacific/Auckland"])("keeps the day of a climb in %s", (zone) => {
  vi.stubEnv("TZ", zone);
  expect(formatDay("2025-09-27")).toBe("Sep 27, 2025");
  const lateEvening = new Date(2026, 2, 26, 23, 30).getTime();
  expect(dayOf(lateEvening)).toBe("2026-03-26");
  // The clocks change in this week.
  expect(daysSince("2026-03-20", lateEvening)).toBe(6);
});

it("calls an album new for a week and a climber for two", () => {
  const now = new Date(2026, 5, 20, 12).getTime();
  expect(["2026-06-20", "2026-06-13", "2026-06-12", "2026-06-21"].map((day) => isNewAlbum(day, now))).toEqual([true, true, false, false]);
  expect(["2026-06-06", "2026-06-05"].map((day) => isNewClimber(day, now))).toEqual([true, false]);
});
