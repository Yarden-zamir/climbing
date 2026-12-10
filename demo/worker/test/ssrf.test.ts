import { describe, expect, it } from "vitest";
import { fetchProblem, parseIpv6 } from "../src/ssrf.ts";

const problem = (url: string) => fetchProblem(new URL(url));

describe("fetchProblem", () => {
  it.each([
    "https://photos.app.goo.gl/abc123",
    "https://photos.google.com/share/AF1Qip",
    "https://lh3.googleusercontent.com/pw/abc=s0",
    "https://PHOTOS.GOOGLE.COM./share/x",
  ])("fetches the Google Photos URL %s", (url) => {
    expect(problem(url)).toBeNull();
  });

  it.each([
    ["http://photos.google.com/share/x", "Only https"],
    ["https://user:pw@photos.google.com/", "credentials"],
    ["https://photos.google.com:8443/", "port"],
    ["https://example.com/", "Only Google Photos"],
    ["https://photos.google.com.evil.example/", "Only Google Photos"],
    ["https://evilgoogleusercontent.com/", "Only Google Photos"],
    ["https://localhost/", "local name"],
    ["https://metadata.google.internal/", "local name"],
    ["https://intranet/", "local name"],
  ])("refuses %s", (url, reason) => {
    expect(problem(url)).toContain(reason);
  });

  it.each([
    "https://127.0.0.1/",
    "https://2130706433/", // 127.0.0.1 as one number
    "https://0x7f.1/", // 127.0.0.1 in hex
    "https://10.1.2.3/",
    "https://100.64.0.1/",
    "https://169.254.169.254/latest/meta-data/",
    "https://172.16.0.1/",
    "https://172.31.255.255/",
    "https://192.168.1.1/",
    "https://0.0.0.0/",
    "https://224.0.0.1/",
    "https://[::1]/",
    "https://[::]/",
    "https://[fe80::1]/",
    "https://[fd00::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://[::ffff:a9fe:a9fe]/", // 169.254.169.254, IPv4-mapped
    "https://[64:ff9b::a00:1]/", // 10.0.0.1 over NAT64
    "https://[2002:c0a8:101::1]/", // 192.168.1.1 over 6to4
  ])("refuses the private, loopback or link-local address %s", (url) => {
    expect(problem(url)).toBe("A private, loopback or link-local address is not fetched.");
  });

  it("refuses a public address because it is no Google Photos host", () => {
    expect(problem("https://8.8.8.8/")).toBe("Only Google Photos URLs can be fetched.");
    expect(problem("https://[2606:4700::1111]/")).toBe("Only Google Photos URLs can be fetched.");
  });
});

describe("parseIpv6", () => {
  it("expands compressed forms and IPv4 tails", () => {
    expect(parseIpv6("::1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6("2001:db8::8:800:200c:417a")).toEqual([0x2001, 0xdb8, 0, 0, 8, 0x800, 0x200c, 0x417a]);
    expect(parseIpv6("::ffff:10.0.0.1")).toEqual([0, 0, 0, 0, 0, 0xffff, 0x0a00, 0x0001]);
  });

  it("rejects malformed text", () => {
    expect(parseIpv6("1::2::3")).toBeNull();
    expect(parseIpv6("12345::")).toBeNull();
    expect(parseIpv6("1:2:3:4:5:6:7")).toBeNull();
  });
});
