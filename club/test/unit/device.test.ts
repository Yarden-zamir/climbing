import { afterEach, expect, it, vi } from "vitest";
import { isAppleMobile } from "../../src/device";

afterEach(() => vi.unstubAllGlobals());
const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

it.each([
  ["an iPhone", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15", 5, true],
  ["an iPad, which calls itself a Mac", mac, 5, true],
  ["a Mac", mac, 0, false],
  ["an Android phone", "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36", 5, false],
])("knows %s", (_name, userAgent, maxTouchPoints, expected) => {
  vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
  expect(isAppleMobile()).toBe(expected);
});
