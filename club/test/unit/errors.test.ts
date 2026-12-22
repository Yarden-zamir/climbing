import { afterEach, expect, it, vi } from "vitest";
import { explain, PartMissing, reach, Unreachable } from "../../src/errors";

afterEach(() => vi.unstubAllGlobals());
const failure = (work: () => Promise<unknown>) => work().then(() => null, (error: unknown) => error);

it("says that somebody is offline only when a request got no answer", async () => {
  vi.stubGlobal("navigator", { onLine: false });
  const missing = await failure(() => reach(() => Promise.reject(new TypeError("Failed to fetch"))));
  expect(missing).toBeInstanceOf(Unreachable);
  expect(explain(missing)).toContain("You are offline");
  // The same kind of error from the app itself is a defect, on a mountain as well.
  expect(explain(new TypeError("cleanup is not a function"))).toBe("Something went wrong. Try again.");
  vi.stubGlobal("navigator", { onLine: true });
  expect(explain(missing)).toContain("did not answer");
});

it("passes on an answer of the site, and words that are for a person", async () => {
  const refusal = Object.assign(new Error("If-Match failed."), { status: 409 });
  expect(await failure(() => reach(() => Promise.reject(refusal)))).toBe(refusal);
  expect(explain(refusal)).toContain("Somebody changed this");
  expect(explain(new Error("Leave out the comma."))).toBe("Leave out the comma.");
  expect(explain(new PartMissing())).toContain("did not load");
});
