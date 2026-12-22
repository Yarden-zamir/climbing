/** The one place that turns a failure into words for a person. */
type Failure = { status?: number; code?: string; message?: string; name?: string };

export function explain(error: unknown): string {
  const { status, code, message, name } = (error ?? {}) as Failure;
  if (isOffline(error)) return "You are offline. Try again when you have a connection.";
  if (code === "paused") return "The club is paused for a moment. Try again later.";
  if (status === 401) return "Sign in to do that.";
  if (status === 403) return "You can change only what you added. An administrator can change the rest.";
  if (status === 404) return "Somebody removed this in the meantime.";
  if (status === 409) return "Somebody changed this in the meantime. Close this and open it again to see the new version.";
  if (status === 413) return "This is too large.";
  if (status === 429) return "That was a lot at once. Wait a minute and try again.";
  if (name === "TimeoutError") return "The club took too long to answer. Try again.";
  return message || "Something went wrong. Try again.";
}

/** A request that never reached the site. */
export const isOffline = (error: unknown) => !navigator.onLine || error instanceof TypeError;
