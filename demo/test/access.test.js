import { describe, expect, it, vi } from "vitest";
import { join, returnPath } from "../shim/access.js";
import { demoData, demoHooks } from "../site.recipe.ts";

describe("public demo", () => {
  it("returns to the same page, query and fragment only", () => {
    const origin = "https://club.example";
    expect(returnPath("/albums/?people=Ari%20Fern#card", origin)).toBe("/albums/?people=Ari%20Fern#card");
    for (const path of [null, "//example.org", "/\\example.org", "/..//example.org", "https://example.org", "/auth/login", "/_kitshn/logout"])
      expect(returnPath(path, origin)).toBe("/");
  });

  it("allows only a deliberate join request from a guest, with no public directory or status lookup", async () => {
    const add = vi.fn();
    const collection = vi.fn(() => ({ add }));
    await join({ collection }, "  visitor@example.test  ");
    expect(collection).toHaveBeenCalledWith("requests");
    expect(add).toHaveBeenCalledExactlyOnceWith({ email: "visitor@example.test" });
    expect(demoData.collections.requests.rules).toEqual({ create: "view", read: "control", update: "none", delete: "control" });
    for (const [name, { rules }] of Object.entries(demoData.collections)) {
      if (name === "requests") continue;
      expect(rules.read).toBe("use");
      expect(Object.values(rules)).not.toContain("view");
    }
    expect(demoData.uploads).toMatchObject({ read: "use", create: "use", delete: "author | control" });
    expect(demoData.state).toBeFalsy();
    expect(demoData.live).toBeFalsy();
    expect(demoHooks("worker").broadcast.level).toBe("control");
  });
});
