/** Reads the title, the text and the cover of every album at Google Photos again. */
import { change } from "./club-data";
import { isRefused } from "./errors";
import type { ClubAlbum } from "./model/club";
import { readAlbumPage } from "./site";

export type Progress = { total: number; done: number; changed: number; failed: string[] };

/** The site allows 60 calls a minute to each member. */
const PAUSE_MS = 1100;
const FULL_MINUTE_MS = 60_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function refreshCovers(albums: ClubAlbum[], report: (progress: Progress) => void, stop: AbortSignal) {
  let progress: Progress = { total: albums.length, done: 0, changed: 0, failed: [] };
  const step = (next: Partial<Progress>) => report((progress = { ...progress, ...next }));
  step({});
  for (const album of albums) {
    if (stop.aborted) return;
    try {
      const changed = await refreshOne(album);
      step({ done: progress.done + 1, changed: progress.changed + Number(changed) });
    } catch (error) {
      if (isRefused(error)) throw error;
      step({ done: progress.done + 1, failed: [...progress.failed, album.title] });
    }
    await wait(PAUSE_MS);
  }
}

async function refreshOne(album: ClubAlbum): Promise<boolean> {
  const page = await readAlbumPage(album.url).catch(async (error: { status?: number }) => {
    if (error.status !== 429) throw error;
    await wait(FULL_MINUTE_MS);
    return readAlbumPage(album.url);
  });
  // The date stays as it is: Google Photos leaves out the year for an album of this year, and the year has passed since.
  const { title, description, imageUrl: cover } = page;
  // Google answers with a page of its own when it does not show the album. Its title is not the one of the album.
  if (!cover) throw new Error("The page has no album.");
  if (title === album.title && description === album.description && cover === album.cover) return false;
  await change("albums", album, { title, description, cover });
  return true;
}
