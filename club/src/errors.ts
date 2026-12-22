/** The one place that turns a failure into words for a person. */

/** A request without an answer. Only the code that makes a request may say so: a `TypeError` of the app is a defect. */
export class Unreachable extends Error {}
/** A file of the app that did not load, such as the one of a page that nobody opened yet. */
export class PartMissing extends Error {}

/** Runs a request. The browser reports a missing answer as a `TypeError`. */
export async function reach<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    throw error instanceof TypeError ? new Unreachable(error.message) : error;
  }
}

export const statusOf = (error: unknown) => (error as { status?: number } | null)?.status;
/** The site does not let this visitor read or write: nobody is signed in, or the membership ended. */
export const isRefused = (error: unknown) => statusOf(error) === 401 || statusOf(error) === 403;
/** The row of a change is not there any more. */
export class Removed extends Error {
  readonly status = 404;
}

type Failure = { status?: number; code?: string; message?: string; name?: string };
export function explain(error: unknown): string {
  const { status, code, message, name } = (error ?? {}) as Failure;
  if (error instanceof Unreachable)
    return navigator.onLine ? "The club did not answer. Try again in a moment." : "You are offline. Try again when you have a connection.";
  if (error instanceof PartMissing) return "This part of the app did not load. Check your connection, then load the page again.";
  if (code === "paused") return "The club is paused for a moment. Try again later.";
  if (status === 401) return "You are not signed in any more. What you typed stays here: sign in in another tab, then come back.";
  if (status === 403) return "You can change only what you added. An administrator can change the rest.";
  if (status === 404) return "Somebody removed this in the meantime.";
  if (status === 409) return "Somebody changed this in the meantime. Close this and open it again to see the new version.";
  if (status === 413) return "This is too large.";
  if (status === 429) return "That was a lot at once. Wait a minute and try again.";
  if (name === "TimeoutError") return "The club took too long to answer. Try again.";
  // The app and the site write their messages for people. The browser writes the rest for developers.
  return name === "Error" && message ? message : "Something went wrong. Try again.";
}
