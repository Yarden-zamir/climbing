/** The caches of this origin. The app and its service worker (sw/sw.ts) share the names; every other cache is old. */
export const OUR_PREFIX = "club-";
/** The files of the app, in one cache for each release. */
export const SHELL_PREFIX = "club-shell-";
export const PICTURES_CACHE = "club-pictures";
export const DATA_CACHE = "club-data";

/** What a signed-out browser should not keep. */
export const forgetOfflineCopies = async () => {
  if ("caches" in window) await Promise.all([caches.delete(PICTURES_CACHE), caches.delete(DATA_CACHE)]);
};
