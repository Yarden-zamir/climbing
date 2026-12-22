import { useEffect, useRef, useState, type Ref } from "react";
import { daysSince, formatDay } from "../../model/dates";
import { CLIMBS_PER_LEVEL, type ClubClimber, type CrewSort, type SortKey } from "../../model/club";
import type { Learned } from "../../model/rows";
import { Link, links } from "../../router";
import { Face } from "../../ui/picture";

const COLUMNS: { key: SortKey; title: string }[] = [
  { key: "name", title: "Name" },
  { key: "location", title: "Location" },
  { key: "skills", title: "Attributes" },
  { key: "new", title: "New" },
  { key: "level", title: "Level" },
  { key: "climbs", title: "Climbs" },
];

type TableProps = {
  ref: Ref<HTMLDivElement>;
  crew: ClubClimber[];
  sort: CrewSort;
  selected: ClubClimber[];
  onSort: (sort: CrewSort) => void;
  onSelect: (climber: ClubClimber) => void;
  onAddItems: (() => void) | undefined;
};
export function CrewTable({ ref, crew, sort, selected, onSort, onSelect, onAddItems }: TableProps) {
  const [levelOpen, setLevelOpen] = useState<string | null>(null);
  const sortBy = (key: SortKey) =>
    onSort({ sortKey: key, sortDir: sort.sortKey === key && sort.sortDir === "desc" ? "asc" : "desc" });
  const direction = sort.sortDir === "desc" ? "descending" : "ascending";
  return (
    <div className="crew" ref={ref}>
      <table>
        <thead>
          <tr>
            <th />
            {COLUMNS.map(({ key, title }) => (
              <th key={key} aria-sort={sort.sortKey === key ? direction : "none"}>
                <button onClick={() => sortBy(key)}>{title}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {crew.map((climber) => (
            <ClimberRow
              key={climber.id}
              climber={climber}
              selected={selected.includes(climber)}
              levelOpen={levelOpen === climber.id}
              onLevel={() => setLevelOpen(levelOpen === climber.id ? null : climber.id)}
              onSelect={() => onSelect(climber)}
              onAddItems={selected.includes(climber) ? onAddItems : undefined}
            />
          ))}
        </tbody>
      </table>
      {crew.length === 0 && <p className="empty">No climbers yet.</p>}
    </div>
  );
}

type RowProps = {
  climber: ClubClimber;
  selected: boolean;
  levelOpen: boolean;
  onLevel: () => void;
  onSelect: () => void;
  onAddItems: (() => void) | undefined;
};
function ClimberRow({ climber, selected, levelOpen, onLevel, onSelect, onAddItems }: RowProps) {
  const [large, setLarge] = useState(false);
  const row = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (selected) row.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    else setLarge(false);
  }, [selected]);
  const { name, homes, tags, visited, albums, level } = climber;
  return (
    <tr
      ref={row}
      aria-selected={selected}
      onClick={(event) => {
        if (!(event.target as Element).closest("a, button")) onSelect();
      }}
    >
      <td className="col-face">
        <button className="face-button" aria-label={`Show ${name} larger`} aria-pressed={large} onClick={() => setLarge(!large)}>
          <Face climber={climber} />
        </button>
        {climber.firstClimb && climber.isNew && (
          <Link className="new-badge" href={links.albumsOf(name)} title={firstClimbText(climber.firstClimb)}>NEW</Link>
        )}
      </td>
      <td className="col-name"><button aria-pressed={selected} onClick={onSelect}>{name}</button></td>
      <td className="col-home">
        {homes.map((home, index) => (
          <span key={index}>{index > 0 && ", "}<Link href={links.locationSearch(home)}>{home}</Link></span>
        ))}
      </td>
      <td className="col-badges">
        {climber.skills.map((item) => <LearnedBadge key={item.name} item={item} kind="skill" climber={climber} />)}
        {tags.map((tag) => <span key={tag} className="badge tag">{tag}</span>)}
        {climber.achievements.map((item) => <LearnedBadge key={item.name} item={item} kind="achievement" climber={climber} />)}
        {visited.map((place) => (
          <Link key={place.id} className="badge place" href={links.location(place.name)}>{place.name}</Link>
        ))}
        {onAddItems && <button className="badge plus" title="Add skill" aria-label={`Add skills to ${name}`} onClick={onAddItems}>+</button>}
      </td>
      <td className="col-new">{climber.isNew ? "Yes" : "No"}</td>
      <td className="col-level">
        <button className="level-badge" aria-expanded={levelOpen} onClick={onLevel}>Lv. {level.total}</button>
      </td>
      <td className="col-climbs">
        <Link className="climbs-badge" href={links.albumsOf(name)} title={`View albums with ${name}`}>Cl. {albums.length}</Link>
      </td>
      {levelOpen && <LevelDetails climber={climber} />}
    </tr>
  );
}

function firstClimbText(day: string): string {
  const days = daysSince(day);
  const ago = days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return `first onion climb: ${ago}, ${formatDay(day)}`;
}

/** A badge leads to the album of the day on which the climber learned it. */
function LearnedBadge({ item, kind, climber }: { item: Learned; kind: "skill" | "achievement"; climber: ClubClimber }) {
  const album = item.album && climber.albums.find((each) => each.id === item.album);
  if (!album) return <span className={`badge ${kind}`}>{item.name}</span>;
  const title = `Learned at ${album.title} (${formatDay(album.climbed)}) – open the album`;
  return <Link className={`badge ${kind}`} href={links.album(album.url)} title={title}>{item.name}<small aria-hidden>⚡</small></Link>;
}

function LevelDetails({ climber: { name, level, skills, albums, visited, achievements } }: { climber: ClubClimber }) {
  const done = albums.length % CLIMBS_PER_LEVEL;
  const parts = [
    { kind: "crew", levels: 1, text: <>1 level from being crew</> },
    { kind: "skills", levels: level.skills, text: <>{level.skills} levels from {skills.length} skills</> },
    {
      kind: "climbs",
      levels: level.climbs,
      text: <>{level.climbs} levels from <Link href={links.albumsOf(name)}>{count(albums.length, "climb")}</Link></>,
    },
    { kind: "locations", levels: level.locations, text: <>{level.locations} levels from {visited.length} locations</> },
    { kind: "achievements", levels: level.achievements, text: <>{level.achievements} levels from {achievements.length} achievements</> },
  ];
  return (
    <td className="level-details">
      <h3>Progress to Next Level</h3>
      <div className="bar next">
        <span className="climbs" style={{ width: `${(done / CLIMBS_PER_LEVEL) * 100}%` }} />
        <b>{count(CLIMBS_PER_LEVEL - done, "climb")} to next level</b>
      </div>
      <h3>Level Breakdown</h3>
      <div className="bar">
        {parts.map(({ kind, levels }) => <span key={kind} className={kind} style={{ width: `${(levels / level.total) * 100}%` }} />)}
        <b>Lv. {level.total}</b>
      </div>
      <p>{parts.filter(({ levels, kind }) => levels > 0 || kind === "climbs").map(({ kind, text }) => <span key={kind} className={kind}>{text}</span>)}</p>
    </td>
  );
}
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
