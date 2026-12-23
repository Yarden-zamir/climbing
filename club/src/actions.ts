/**
 * Every change of the club that needs more than one write, in the order that leaves no half: a picture first and the row
 * that shows it second, the row first and its old picture second. The rules of the recipe decide about each write.
 */
import { add, change, latestClimber, remove } from "./club-data";
import { statusOf } from "./errors";
import { nameProblem, type Club, type ClubAlbum, type ClubClimber, type ClubLocation } from "./model/club";
import type { Album, Climber, Kept, Learned, Location, Meme } from "./model/rows";
import { discard, withPicture, type ReadyPicture } from "./pictures";
import { tellMembers } from "./site";

const namesOf = (things: { name: string }[]) => things.map((thing) => thing.name);
/** Why a climber or a place cannot take this name, or null. */
const renameProblem = (name: string, id: string, all: { id: string; name: string }[]) =>
  nameProblem(name, namesOf(all.filter((each) => each.id !== id)));

type ClimberFields = Pick<Climber, "name" | "homes" | "skills">;

export async function addClimber(fields: ClimberFields, face: ReadyPicture | null): Promise<string> {
  const save = (picture: Climber["face"]) =>
    add("crew", { ...fields, achievements: [], tags: [], face: picture }, (club) => nameProblem(fields.name, namesOf(club.crew)));
  const { id } = await (face ? withPicture(face, "face", save) : save(null));
  tellMembers({ type: "crew_member_added", name: fields.name });
  return id;
}

export async function changeClimber(climber: ClubClimber, fields: Partial<Climber>, face: ReadyPicture | null = null) {
  const { name } = fields;
  const taken = name === undefined ? undefined : (club: Club) => renameProblem(name, climber.id, club.crew);
  if (!face) await change("crew", climber, fields, taken);
  else {
    await withPicture(face, "face", (picture) => change("crew", climber, { ...fields, face: picture }, taken));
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

export async function addAlbum(album: Album, crew: ClubClimber[]): Promise<string> {
  const { id } = await add("albums", album, (club) =>
    club.albums.some((each) => each.url === album.url) ? "This album already exists." : null,
  );
  tellMembers({
    type: "album_created",
    title: album.title,
    url: album.url,
    imageUrl: album.cover,
    crew: crew.map((climber) => climber.name).slice(0, 50),
  });
  return id;
}

/** Adds it to the climbers, after the album is saved. It only adds, so it can go on top of a change of somebody else. */
export async function noteLearned(album: string, crew: ClubClimber[], learned: LearnedOnAlbum) {
  const withNew = (has: Learned[], names: string[]) => [
    ...has,
    ...names.filter((name) => !has.some((item) => item.name === name)).map((name) => ({ name, album })),
  ];
  const note = (climber: ClubClimber, { skills, achievements }: LearnedOnAlbum[string]) =>
    change("crew", climber, { skills: withNew(climber.skills, skills), achievements: withNew(climber.achievements, achievements) });
  await Promise.all(
    crew.map(async (climber) => {
      const items = learned[climber.id];
      if (!items || items.skills.length + items.achievements.length === 0) return;
      await note(climber, items).catch((error: unknown) => {
        const latest = statusOf(error) === 409 && latestClimber(climber.id);
        if (!latest) throw error;
        return note(latest, items);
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
  (await add("locations", { description: "", approach: "", markers: [], attributes: [], ...fields }, (club) =>
    nameProblem(fields.name, namesOf(club.locations)),
  )).id;

export const changeLocation = (place: ClubLocation, fields: Pick<Location, "name"> & Partial<Location>) =>
  change("locations", place, fields, (club) => renameProblem(fields.name, place.id, club.locations));
