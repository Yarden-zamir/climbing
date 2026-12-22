/** A browser that sees the club and nothing else: every other host gets a made-up answer. */
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { afterEach, expect } from "vitest";

/** One pixel. */
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const failures: string[] = [];
afterEach(() => expect(failures.splice(0), "errors in the page").toEqual([]));

/** The hooks reach the Worker, which `kitshn try` does not run. A test gives the answers and reads the calls. */
type Hook = (payload: Record<string, unknown>) => object;
export type Visit = { page: Page; calls: { hook: string; payload: Record<string, unknown> }[]; close(): Promise<void> };

export async function visit(
  browser: Browser,
  address: string,
  { hooks = {}, ...options }: BrowserContextOptions & { hooks?: Record<string, Hook> } = {},
): Promise<Visit> {
  const context = await browser.newContext({ serviceWorkers: "block", ...options });
  const calls: Visit["calls"] = [];
  const { origin } = new URL(address);
  await context.route((url) => url.origin !== origin && url.protocol.startsWith("http"), (route) => {
    const { hostname } = new URL(route.request().url());
    const headers = { "access-control-allow-origin": "*" };
    if (/tile\.openstreetmap\.org|googleusercontent\.com/.test(hostname)) return route.fulfill({ body: PNG, contentType: "image/png", headers });
    if (hostname === "nominatim.openstreetmap.org") return route.fulfill({ json: [], headers });
    if (hostname === "router.project-osrm.org") return route.fulfill({ json: {}, headers });
    failures.push(`unexpected request to ${hostname}`);
    return route.abort();
  });
  await context.route(`${origin}/_kitshn/hook/*`, (route) => {
    const hook = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const payload = route.request().postDataJSON() as Record<string, unknown>;
    calls.push({ hook, payload });
    if (hook === "notify" || hook === "broadcast") return route.fulfill({ status: 202, json: { deliveryId: `d${calls.length}`, status: "queued" } });
    return route.fulfill({ json: { status: "delivered", upstreamStatus: 200, body: JSON.stringify(hooks[hook]?.(payload) ?? { ok: false, error: "No answer." }) } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => failures.push(error.message));
  await page.goto(address);
  return { page, calls, close: () => context.close() };
}

/** Somebody returns to the window after a minute, so the app reads the club again. Give it what this shows. */
export const comeBack = (page: Page) =>
  page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 61_000;
    dispatchEvent(new Event("focus"));
  });

/** From here on the site answers as to somebody whose session ended. The result starts a new session. */
export async function endSession(page: Page): Promise<() => Promise<void>> {
  const routes = (url: URL) => url.pathname.startsWith("/_kitshn/") && !url.pathname.startsWith("/_kitshn/login");
  await page.route(routes, (route) => route.fulfill({ status: 401, json: { error: { code: "sign-in", message: "Sign in." } } }));
  await comeBack(page);
  return () => page.unroute(routes);
}

/** Every answer about rows takes `ms`, as on a mountain. */
export const slowDown = (page: Page, ms: number) =>
  page.route(/\/_kitshn\/data\//, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue();
  });

export const launch = () => chromium.launch();
/** Answers the question of the app with its last button: "Delete", "Send". */
export const confirm = (page: Page) => page.getByRole("dialog").last().locator(".actions button").last().click();
