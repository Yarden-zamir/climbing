import type { ClubAlbum } from "../../model/club";
import { formatDay } from "../../model/dates";
import { coverAt } from "../../pictures";
import { Link, links } from "../../router";
import { Face } from "../../ui/picture";

type AlbumCardProps = { album: ClubAlbum; spotlight?: boolean; locked?: boolean; onEdit?: (() => void) | undefined };
/** The whole card opens the album at Google Photos, or its form while the page is in edit mode. */
export function AlbumCard({ album, spotlight, locked, onEdit }: AlbumCardProps) {
  const { url, title, description, crew, location, isNew } = album;
  return (
    <article className={`album-card ${isNew ? "new" : ""} ${spotlight ? "spotlight" : ""} ${locked ? "locked" : ""}`}>
      <Cover album={album} size={800} />
      <div className="album-text">
        <h3 dir="auto">
          {onEdit || locked ? (
            <button className="card-link" disabled={locked} onClick={onEdit}>{title}</button>
          ) : (
            <a className="card-link" href={url} target="_blank" rel="noopener noreferrer">{title}</a>
          )}
        </h3>
        <p dir="auto">{description}</p>
        <footer>
          <div className="faces">
            {crew.map((climber) => (
              <Link key={climber.id} href={links.climber(climber.name)} title={climber.name}><Face climber={climber} /></Link>
            ))}
          </div>
          <span className="album-date">
            {dateText(album)}
            {location && <> · 📍 <Link href={links.location(location.name)}>{location.name}</Link></>}
          </span>
        </footer>
      </div>
    </article>
  );
}

/** What Google Photos says, because it can name several days. Otherwise the day that the club knows. */
export const dateText = (album: ClubAlbum) => album.date || formatDay(album.climbed);

export function Cover({ album: { cover, title }, size }: { album: Pick<ClubAlbum, "cover" | "title">; size: number }) {
  return (
    <div className="cover">
      {cover && (
        <img
          src={coverAt(cover, size)}
          alt={title}
          loading="lazy"
          draggable={false}
          // Google Photos refuses some pictures when it learns which site asks.
          referrerPolicy="no-referrer"
          // Hidden and not removed: React still owns it, and the next cover can load.
          onError={(event) => (event.currentTarget.style.visibility = "hidden")}
          onLoad={(event) => (event.currentTarget.style.visibility = "")}
        />
      )}
    </div>
  );
}
