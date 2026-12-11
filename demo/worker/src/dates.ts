// A port of dates.py: Google Photos shows dates without a year for the current year and as ranges for multi-day albums.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const isDigits = (text: string) => text !== "" && [...text].every((c) => c >= "0" && c <= "9");
const words = (text: string) => text.split(/[\s,]+/).filter((word) => word !== "");

/** The year that the text names anywhere (`20xx` as a whole word), as YEAR_PATTERN in dates.py. */
export function explicitYear(text: string): number | null {
  const found = words(text.replaceAll("–", " ").replaceAll("—", " ").replaceAll("-", " ").replaceAll(".", " ")).find(
    (word) => word.length === 4 && word.startsWith("20") && isDigits(word),
  );
  return found === undefined ? null : Number(found);
}

/** A month name or its three-letter form ("sept" too), as the formats `%B` and `%b`. */
function monthOf(word: string): number | null {
  const lower = word.toLowerCase();
  const short = lower === "sept" ? "sep" : lower;
  const index = MONTHS.indexOf(short);
  if (index !== -1) return index;
  const full = MONTH_NAMES.indexOf(lower);
  return full === -1 ? null : full;
}

/**
 * The day of an album date as `YYYY-MM-DD`, or null. A range gives its first day; a yearless date is the latest one
 * on or before `reference` (the time the album was added), as parse_album_date in dates.py.
 */
export function parseAlbumDate(text: string, reference: Date = new Date()): string | null {
  let clean = text;
  const camera = clean.indexOf("📸");
  if (camera !== -1) clean = clean.slice(0, camera);
  clean = clean.trim();
  const year = explicitYear(clean);
  for (const separator of ["–", "—", " - "]) {
    const at = clean.indexOf(separator);
    if (at !== -1) {
      clean = clean.slice(0, at).trim();
      break;
    }
  }
  const comma = clean.indexOf(",");
  const weekday = comma === -1 ? "" : clean.slice(0, comma);
  if (weekday !== "" && [...weekday].every((c) => c.toLowerCase() !== c.toUpperCase())) clean = clean.slice(comma + 1);
  const parts = words(clean.replaceAll(".", ""));
  if (parts.length === 2) parts.push(String(year ?? reference.getUTCFullYear()));
  if (parts.length !== 3) return null;
  const [first, second, last] = parts as [string, string, string];
  const month = monthOf(first) ?? monthOf(second);
  const dayText = monthOf(first) === null ? first : second;
  if (month === null || !isDigits(dayText) || !isDigits(last) || last.length !== 4) return null;
  const day = Number(dayText);
  let date = new Date(Date.UTC(Number(last), month, day));
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  // Only an inferred year can be wrong: a yearless date after the reference is from the year before.
  if (year === null && date.getTime() > reference.getTime())
    date = new Date(Date.UTC(date.getUTCFullYear() - 1, month, day));
  return date.toISOString().slice(0, 10);
}

/** The date with a year, as normalize_album_date in utils/metadata_parser.py. */
export function normalizeAlbumDate(text: string, now: Date = new Date()): string {
  const trimmed = text.trim();
  if (trimmed === "" || explicitYear(trimmed) !== null) return trimmed;
  const parsed = parseAlbumDate(trimmed, now);
  return `${trimmed}, ${parsed === null ? now.getUTCFullYear() : parsed.slice(0, 4)}`;
}
