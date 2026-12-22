/**
 * Every date of the app. A `day` is a calendar day of a climb, `YYYY-MM-DD`, without a time zone. The Worker reads the
 * days out of Google Photos (worker/src/dates.ts), so nothing here parses text.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const display: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" };

/** The calendar day of a moment, where the reader is. */
export function dayOf(moment: number): string {
  const date = new Date(moment);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** Whole days from `day` to today; negative for a day to come. */
export const daysSince = (day: string, now = Date.now()) =>
  Math.round((Date.parse(dayOf(now)) - Date.parse(day)) / DAY_MS);

/** `Sep 27, 2025`. A day is read and written in UTC, so no time zone moves it. */
export const formatDay = (day: string) => new Date(day).toLocaleDateString("en-US", { ...display, timeZone: "UTC" });
export const formatMoment = (moment: number) => new Date(moment).toLocaleDateString("en-US", display);

const NEW_ALBUM_DAYS = 7;
const NEW_CLIMBER_DAYS = 14;
export const isNewAlbum = (day: string, now?: number) => within(daysSince(day, now), NEW_ALBUM_DAYS);
export const isNewClimber = (firstDay: string, now?: number) => daysSince(firstDay, now) <= NEW_CLIMBER_DAYS;
const within = (days: number, limit: number) => days >= 0 && days <= limit;
