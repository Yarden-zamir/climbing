// What the Worker may fetch. Two layers: a URL that names a private, loopback or link-local address (or a local name)
// is refused for any host, and only the Google Photos hosts of utils/metadata_parser.py are fetched at all.
//
// Known limit: a public name that resolves to a private address is not checked, because a Worker cannot resolve DNS
// before it fetches. The allowlist makes that moot today. Revisit when ALLOWED_HOSTS takes hosts that the club does not
// trust, for example by resolving the name over DNS-over-HTTPS first.

/** The same hosts as ALLOWED_FETCH_HOSTS in utils/metadata_parser.py; a subdomain of one is allowed too. */
export const ALLOWED_HOSTS = ["photos.app.goo.gl", "photos.google.com", "googleusercontent.com"] as const;

const LOCAL_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".lan"];

/** Why the Worker refuses to fetch `url`, or null when it may. */
export function fetchProblem(url: URL): string | null {
  if (url.protocol !== "https:") return "Only https URLs are fetched.";
  if (url.username !== "" || url.password !== "") return "A URL with credentials is not fetched.";
  if (url.port !== "") return "A URL with a port is not fetched.";
  const raw = url.hostname.toLowerCase();
  const host = raw.endsWith(".") ? raw.slice(0, -1) : raw;
  if (host.startsWith("[")) {
    const v6 = parseIpv6(host.slice(1, -1));
    if (v6 === null || blockedIpv6(v6)) return "A private, loopback or link-local address is not fetched.";
  }
  const v4 = parseIpv4(host);
  if (v4 !== null && blockedIpv4(v4)) return "A private, loopback or link-local address is not fetched.";
  const literal = v4 !== null || host.startsWith("[");
  if (!literal && (host === "localhost" || !host.includes(".") || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))))
    return "A local name is not fetched.";
  if (!ALLOWED_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`)))
    return "Only Google Photos URLs can be fetched.";
  return null;
}

/** The four octets of a dotted IPv4 address, or null. The URL parser already turned `0x7f.1` and `2130706433` into it. */
export function parseIpv4(host: string): readonly number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => (part !== "" && [...part].every((c) => c >= "0" && c <= "9") ? Number(part) : NaN));
  return octets.every((octet) => Number.isInteger(octet) && octet <= 255) ? octets : null;
}

export function blockedIpv4([a, b]: readonly number[]): boolean {
  if (a === undefined || b === undefined) return true;
  return (
    a === 0 || // this network
    a === 10 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    a === 127 ||
    (a === 169 && b === 254) || // link-local, also the cloud metadata address
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) || // 192.0.0.0/24 protocol assignments and 192.0.2.0/24 documentation
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast, reserved and broadcast
  );
}

/** The eight 16-bit groups of an IPv6 address (with an embedded IPv4 tail), or null. */
export function parseIpv6(text: string): readonly number[] | null {
  let address = text.toLowerCase();
  const zone = address.indexOf("%");
  if (zone !== -1) address = address.slice(0, zone);
  let tail: number[] = [];
  const lastColon = address.lastIndexOf(":");
  if (address.slice(lastColon + 1).includes(".")) {
    const v4 = parseIpv4(address.slice(lastColon + 1));
    if (v4 === null) return null;
    tail = [(v4[0]! << 8) | v4[1]!, (v4[2]! << 8) | v4[3]!];
    address = `${address.slice(0, lastColon + 1)}0:0`;
  }
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const groups = (half: string) => (half === "" ? [] : half.split(":"));
  const head = groups(halves[0]!);
  const rest = halves.length === 2 ? groups(halves[1]!) : [];
  const fill = 8 - head.length - rest.length;
  if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
  const words = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill("0"), ...rest].map((word) =>
    word.length >= 1 && word.length <= 4 && [...word].every((c) => "0123456789abcdef".includes(c))
      ? parseInt(word, 16)
      : NaN,
  );
  if (words.some(Number.isNaN)) return null;
  if (tail.length === 2) words.splice(6, 2, ...tail);
  return words;
}

export function blockedIpv6(words: readonly number[]): boolean {
  const [w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, w5 = 0, w6 = 0, w7 = 0] = words;
  const v4 = [w6 >> 8, w6 & 0xff, w7 >> 8, w7 & 0xff];
  const zeroPrefix = w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0;
  if (zeroPrefix && w5 === 0 && w6 === 0) return true; // :: and ::1
  if (zeroPrefix && (w5 === 0xffff || w5 === 0)) return blockedIpv4(v4); // IPv4-mapped and IPv4-compatible
  if (w0 === 0x64 && w1 === 0xff9b) return blockedIpv4(v4); // NAT64
  if (w0 === 0x2002) return blockedIpv4([w1 >> 8, w1 & 0xff, w2 >> 8, w2 & 0xff]); // 6to4
  return (
    (w0 & 0xfe00) === 0xfc00 || // unique local
    (w0 & 0xffc0) === 0xfe80 || // link-local
    (w0 & 0xffc0) === 0xfec0 || // site-local
    (w0 & 0xff00) === 0xff00 || // multicast
    (w0 === 0x2001 && w1 === 0x0db8) // documentation
  );
}
