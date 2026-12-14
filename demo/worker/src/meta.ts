// A port of /get-meta (main.py) and parse_meta_tags (utils/metadata_parser.py): the OpenGraph tags of a Google Photos
// album page, read with the Worker's own HTMLRewriter.
import { normalizeAlbumDate, parseAlbumDate } from "./dates.ts";
import { fetchProblem } from "./ssrf.ts";

export interface AlbumMeta {
  readonly title: string;
  readonly description: string;
  readonly imageUrl: string;
  readonly url: string;
  /** The display date with a year, such as `Sep 27, 2025`; empty when the page names none. */
  readonly date: string;
  /** The day of the climb as `YYYY-MM-DD` (date_iso of the club app), or null. */
  readonly dateIso: string | null;
}

export type MetaResult =
  | { readonly ok: true; readonly meta: AlbumMeta }
  | { readonly ok: false; readonly status: number; readonly error: string };

export type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 2_000_000;
const TIMEOUT_MS = 8_000; // Leave headroom for the 10-second Kitshn delivery deadline.
// Google Photos answers a bare client with a page that has no OpenGraph tags.
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTML character references in an attribute or a title, as BeautifulSoup decodes them. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith("#")) {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** `…=w1200-h630` becomes `…=s0`, the full size, as the `=w\d+.*$` rule of parse_meta_tags. */
export function fullSizeImage(imageUrl: string): string {
  for (let at = imageUrl.indexOf("=w"); at !== -1; at = imageUrl.indexOf("=w", at + 1)) {
    const next = imageUrl[at + 2];
    if (next !== undefined && next >= "0" && next <= "9") return `${imageUrl.slice(0, at)}=s0`;
  }
  return imageUrl;
}

/** The album fields of an HTML page, as parse_meta_tags. */
export async function parseMeta(html: string, url: string, now: Date = new Date()): Promise<AlbumMeta> {
  const og = new Map<string, string>();
  let pageTitle: string | null = null;
  await new HTMLRewriter()
    .on("meta", {
      element(element) {
        const property = element.getAttribute("property");
        const content = element.getAttribute("content");
        if (property !== null && content !== null && !og.has(property)) og.set(property, decodeEntities(content));
      },
    })
    .on("title", {
      text(chunk) {
        pageTitle = (pageTitle ?? "") + chunk.text;
      },
    })
    .transform(new Response(html))
    .arrayBuffer();
  const fullTitle = og.get("og:title") || (pageTitle === null ? "Untitled" : decodeEntities(pageTitle));
  const split = fullTitle.indexOf(" · ");
  const title = split === -1 ? fullTitle : fullTitle.slice(0, split);
  const rawDate = split === -1 ? "" : fullTitle.slice(split + 3);
  const date = rawDate === "" ? "" : normalizeAlbumDate(rawDate, now);
  return {
    title,
    description: og.get("og:description") || "No description available.",
    imageUrl: fullSizeImage(og.get("og:image") ?? ""),
    url,
    date,
    dateIso: date === "" ? null : parseAlbumDate(date, now),
  };
}

/** The readable reason of an upstream answer, as fetch_url in utils/metadata_parser.py. */
function upstreamError(status: number): { status: number; error: string } {
  if (status === 401 || status === 403)
    return { status, error: "Google Photos refused access; the album must be shared with a link" };
  if (status === 404 || status === 410)
    return { status, error: "Google Photos returned not found; the album or image no longer exists" };
  return { status: status >= 400 && status < 500 ? status : 502, error: `Google Photos responded with HTTP ${status}` };
}

async function readCapped(response: Response): Promise<string> {
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const part = value.subarray(0, MAX_HTML_BYTES - bytes);
    bytes += part.byteLength;
    text += decoder.decode(part, { stream: true });
    // The OpenGraph tags sit in the head, so a cut page still has them.
    if (bytes >= MAX_HTML_BYTES) {
      await reader.cancel();
      break;
    }
  }
  return text + decoder.decode();
}

/** Fetches the album page and reads its tags. Each redirect hop passes the same URL check before it is fetched. */
export async function fetchMeta(urlText: string, fetcher: Fetcher, now: Date = new Date()): Promise<MetaResult> {
  if (!URL.canParse(urlText)) return { ok: false, status: 400, error: "The url is not a URL." };
  let url = new URL(urlText);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const problem = fetchProblem(url);
    if (problem !== null) return { ok: false, status: 400, error: problem };
    let response: Response;
    try {
      response = await fetcher(url.href, { headers: { "user-agent": USER_AGENT }, redirect: "manual", signal });
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error";
      return { ok: false, status: 502, error: `Could not reach Google Photos: ${name}` };
    }
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location !== null) {
      await response.body?.cancel();
      if (!URL.canParse(location, url)) return { ok: false, status: 502, error: "Google Photos sent a bad redirect." };
      url = new URL(location, url);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      return { ok: false, ...upstreamError(response.status) };
    }
    let html: string;
    try {
      html = await readCapped(response);
    } catch {
      return { ok: false, status: 502, error: "Could not finish reading the Google Photos page." };
    }
    return { ok: true, meta: await parseMeta(html, urlText, now) };
  }
  return { ok: false, status: 502, error: "Google Photos redirected too many times." };
}
