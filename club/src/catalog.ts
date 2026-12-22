/** The names of skills, achievements and attributes. An administrator changes them for the whole club. */
import { add, change, remove } from "./club-data";
import type { Club } from "./model/club";
import type { CatalogKind } from "./model/rows";

export const addToCatalog = (kind: CatalogKind, name: string) => add("catalog", { kind, name });

/** Takes a name out of the club: first from everything that uses it, then from the catalog, so a second try finds the rest. */
export async function removeFromCatalog(club: Club, kind: CatalogKind, name: string) {
  if (kind === "attribute") {
    for (const place of club.locations) {
      const attributes = place.attributes.filter(({ key }) => key !== name);
      if (attributes.length < place.attributes.length) await change("locations", place, { attributes });
    }
  } else {
    const field = kind === "skill" ? "skills" : "achievements";
    for (const climber of club.crew) {
      const kept = climber[field].filter((item) => item.name !== name);
      if (kept.length < climber[field].length) await change("crew", climber, { [field]: kept });
    }
  }
  const entry = club.catalog[kind].find((each) => each.name === name);
  if (entry?.row) await remove("catalog", entry.row);
}
