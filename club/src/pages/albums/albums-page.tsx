import { useEffect, useMemo, useState } from "react";
import { useAddForm } from "../../account/add-form";
import { useMemberAction } from "../../account/sign-in";
import { mayChange } from "../../model/access";
import { filterAlbums, type AlbumFilter, type Club, type ClubAlbum } from "../../model/club";
import { navigate, useRoute, withParams } from "../../router";
import { Fab, Fabs } from "../../ui/overlay";
import { useVisitor } from "../../visitor";
import { AlbumCard } from "./album-card";
import { AlbumForm } from "./album-form";
import { FilterPanel } from "./filter-panel";

const names = (value: string | null) => value?.split(",").filter(Boolean) ?? [];

export function AlbumsPage({ club }: { club: Club }) {
  const visitor = useVisitor();
  const memberAction = useMemberAction();
  const { search } = useRoute();
  const [filtering, setFiltering] = useState(false);
  const [editing, setEditing] = useState(false);
  const [edited, setEdited] = useState<ClubAlbum | null>(null);

  const people = search.get("people");
  const places = search.get("locations");
  const filter: AlbumFilter = { people: names(people), locations: names(places) };
  const shown = useMemo(() => filterAlbums(club.albums, filter), [club, people, places]);
  const setFilter = ({ people, locations }: AlbumFilter) =>
    navigate(withParams({ people: people.join(",") || null, locations: locations.join(",") || null }), { replace: true });

  const spotlight = search.get("album");
  useSpotlight(spotlight, shown.some((album) => album.url === spotlight));
  const adding = useAddForm();
  return (
    <>
      {editing && <p className="edit-note" role="status">✏️ Click on an album to edit its crew members</p>}
      <div className={`albums-grid ${editing ? "editing" : ""}`}>
        {shown.map((album) => (
          <AlbumCard
            key={album.id}
            album={album}
            spotlight={album.url === spotlight}
            onEdit={editing && mayChange(visitor, album) ? () => setEdited(album) : undefined}
            locked={editing && !mayChange(visitor, album)}
          />
        ))}
      </div>
      {shown.length === 0 && <p className="empty">{club.albums.length ? "No albums match this filter." : "No albums yet."}</p>}

      <Fabs>
        <Fab tone="find" icon="🔍" label="Filter albums" active={filtering} onClick={() => setFiltering(!filtering)} />
        <Fab tone="add" icon="➕" label="Add an album" onClick={adding.start} />
        <Fab tone="edit" icon="✏️" label="Edit albums" active={editing} onClick={memberAction(() => setEditing(!editing))} />
      </Fabs>
      {filtering && (
        <FilterPanel club={club} filter={filter} shown={shown.length} onChange={setFilter} onClose={() => setFiltering(false)} />
      )}
      {adding.open && <AlbumForm club={club} onClose={adding.close} />}
      {edited && <AlbumForm key={edited.id} club={club} album={edited} onClose={() => setEdited(null)} />}
    </>
  );
}

const SPOTLIGHT_MS = 6000;
/** A link to one album shows it among the others, and lets go of it after a while. A new album comes only with the current rows. */
function useSpotlight(url: string | null, isThere: boolean) {
  useEffect(() => {
    if (!url || !isThere) return;
    document.querySelector(".album-card.spotlight")?.scrollIntoView({ block: "center", behavior: "smooth" });
    const timer = setTimeout(() => navigate(withParams({ album: null }), { replace: true }), SPOTLIGHT_MS);
    return () => clearTimeout(timer);
  }, [url, isThere]);
}
