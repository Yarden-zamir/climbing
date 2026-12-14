import { describe, expect, it, vi } from "vitest";
import { createSite, sdkOf } from "./fake-kitshn.js";
import { join, returnPath } from "../shim/access.js";
import { demoData, demoHooks } from "../site.recipe.ts";

describe("public demo", () => {
  it("returns to the same page, query and fragment only", () => {
    const origin = "https://club.example";
    expect(returnPath("/albums/?people=Ari%20Fern#card", origin)).toBe("/albums/?people=Ari%20Fern#card");
    for (const path of [null, "//example.org", "/\\example.org", "/..//example.org", "https://example.org", "/auth/login", "/_kitshn/logout"])
      expect(returnPath(path, origin)).toBe("/");
  });

  it("applies the recipe to requests, rows, hooks and uploads across a membership change", async () => {
    const me = { signedIn: false, principalId: null };
    const hooks = Object.fromEntries(Object.keys(demoHooks("worker")).map(name => [name, vi.fn()]));
    const sdk = sdkOf(createSite({ me, hooks }));
    await join(sdk, "guest@example.test");
    for (const invalid of ["", "not-an-email", "a@b\u202ec", "a@b.c" + "x".repeat(250)])
      await expect(join(sdk, invalid)).rejects.toThrow("Invalid email");
    for (const name of Object.keys(demoData.collections)) {
      const rows = sdk.collection(name);
      await expect(rows.list()).rejects.toMatchObject({ status: 401 });
      await expect(rows.get("r1")).rejects.toMatchObject({ status: 401 });
      if (name !== "requests") await expect(rows.add({})).rejects.toMatchObject({ status: 401 });
    }
    for (const name of Object.keys(hooks)) await expect(sdk.hook(name, {})).rejects.toMatchObject({ status: 401 });
    Object.assign(me, { signedIn: true, canUse: true, principalId: "member" });
    await expect(sdk.collection("requests").list()).rejects.toMatchObject({ status: 403 });
    await expect(sdk.collection("catalog").add({})).rejects.toMatchObject({ status: 403 });
    await expect(sdk.hook("broadcast", {})).rejects.toMatchObject({ status: 403 });
    const file = await sdk.upload(new File(["test"], "photo.png"));
    await sdk.hook("push", { action: "details" });
    const own = await sdk.collection("crew").add({ name: "Me" });
    me.canUse = false;
    await expect(sdk.collection("crew").get(own.id)).rejects.toMatchObject({ status: 403 });
    // Author rules still recognize a signed-in author with view until their Access session ends.
    await sdk.collection("crew").delete(own.id);
    await expect(sdk.hook("push", { action: "details" })).rejects.toMatchObject({ status: 403 });
    expect(hooks.push).toHaveBeenCalledTimes(1);
    Object.assign(me, { canUse: true, principalId: "peer" });
    await expect(sdk.deleteUpload(file.id)).rejects.toMatchObject({ status: 403 });
    me.canControl = true;
    await sdk.deleteUpload(file.id);
    const requests = sdk.collection("requests");
    const { rows } = await requests.list();
    expect(rows).toMatchObject([{ data: { email: "guest@example.test" }, createdBy: null }]);
    await expect(requests.patch(rows[0].id, {})).rejects.toMatchObject({ status: 403 });
    await requests.delete(rows[0].id);
    expect((await requests.list()).rows).toEqual([]);
  });

  it("allows only a deliberate join request from a guest, with no public directory or status lookup", async () => {
    const add = vi.fn();
    const collection = vi.fn(() => ({ add }));
    await join({ collection }, "  visitor@example.test  ");
    expect(collection).toHaveBeenCalledWith("requests");
    expect(add).toHaveBeenCalledExactlyOnceWith({ email: "visitor@example.test" });
    expect(demoData.collections.requests).toEqual({
      rules: { create: "view", read: "control", update: "none", delete: "control" },
      createRateLimit: { max: 3, windowSec: 60 },
      maxCreateBodyBytes: 1024,
    });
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
