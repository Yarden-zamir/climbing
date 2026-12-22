/**
 * Every change of the club that needs more than one write, in the order that leaves no half: a picture first and the row
 * that shows it second, the row first and its old picture second. The rules of the recipe decide about each write.
 */
import type { ClubAlbum, ClubClimber, ClubLocation } from "./model/club";
import type { Album, Climber, Kept, Learned, Location, Meme } from "./model/rows";
import { discard, withPicture, type ReadyPicture } from "./pictures";
import { add, change, remove, tellMembers } from "./site";

type ClimberFields = Pick<Climber, "name" | "homes" | "skills">;

export async function addClimber(fields: ClimberFields, face: ReadyPicture | null): Promise<string> {
  const save = (picture: Climber["face"]) => add("crew", { ...fields, achievements: [], tags: [], face: picture });
  const { id } = await (face ? withPicture(face, "face", save) : save(null));
  tellMembers({ type: "crew_member_added", name: fields.name });
  return id;
}

export async function changeClimber(climber: ClubClimber, fields: Partial<Climber>, face: ReadyPicture | null = null) {
  if (!face) await change("crew", climber, fields);
  else {
    await withPicture(face, "face", (picture) => change("crew", climber, { ...fields, face: picture }));
    await discard(climber.face);
  }
  return climber.id;
}

export async function deleteClimber(climber: ClubClimber) {
  await remove("crew", climber);
  await discard(climber.face);
}

/** What each climber learned on the day of an album, by the id of the climber. */
export type LearnedOnAlbum = Record<string, { skills: string[]; achievements: string[] }>;

export async function addAlbum(album: Album, crew: ClubClimber[], learned: LearnedOnAlbum) {
  const { id } = await add("albums", album);
  tellMembers({
    type: "album_created",
    title: album.title,
    url: album.url,
    imageUrl: album.cover,
    crew: crew.map((climber) => climber.name).slice(0, 50),
  });
  await noteLearned(id, crew, learned);
}

export async function changeAlbum(album: ClubAlbum, fields: Partial<Album>, crew: ClubClimber[], learned: LearnedOnAlbum) {
  await change("albums", album, fields);
  await noteLearned(album.id, crew, learned);
}

async function noteLearned(album: string, crew: ClubClimber[], learned: LearnedOnAlbum) {
  const tag = (names: string[]): Learned[] => names.map((name) => ({ name, album }));
  await Promise.all(
    crew.map(async (climber) => {
      const { skills = [], achievements = [] } = learned[climber.id] ?? {};
      if (skills.length + achievements.length === 0) return;
      await change("crew", climber, {
        skills: [...climber.skills, ...tag(skills)],
        achievements: [...climber.achievements, ...tag(achievements)],
      });
    }),
  );
}

export async function addMemes(pictures: ReadyPicture[], onAdded: (count: number) => void) {
  let done = 0;
  for (const picture of pictures) {
    const { id } = await withPicture(picture, "meme", (stored) => add("memes", { pictures: [stored] }));
    tellMembers({ type: "meme_uploaded", memeId: id });
    onAdded(++done);
  }
}

export async function deleteMeme(meme: Kept<Meme>) {
  await remove("memes", meme);
  await Promise.all(meme.pictures.map(discard));
}

/**
 * Moves the albums of a place to another place, or to none, and then deletes the place. An album of somebody else stays:
 * a deleted place disappears from it by itself.
 */
export async function deleteLocation(location: ClubLocation, moveTo: string | null, movable: ClubAlbum[]) {
  if (moveTo) for (const album of movable) await change("albums", album, { location: moveTo });
  await remove("locations", location);
}

export const addLocation = async (fields: Pick<Location, "name"> & Partial<Location>): Promise<string> =>
  (await add("locations", { description: "", approach: "", markers: [], attributes: [], ...fields })).id;
