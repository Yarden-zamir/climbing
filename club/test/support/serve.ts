/**
 * The club with made-up people on this computer, to look at it: `npm run sample`. You are an administrator, unless you name
 * somebody else: `use` is a member, `view` signed in without being one, and `anonymous` a guest.
 */
import { sampleClub } from "./sample.ts";
import { serveApp, startSite, type Identity } from "./site.ts";

const app = await serveApp();
const site = await startSite((process.argv[2] ?? "owner") as Identity, app);
site.load(sampleClub());
console.log(`The club runs at ${site.url}. Ctrl-C stops it.`);
process.once("SIGINT", async () => {
  await site.stop();
  await app.stop();
});
