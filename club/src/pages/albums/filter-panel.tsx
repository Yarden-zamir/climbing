import type { AlbumFilter, Club } from "../../model/club";
import { sameName } from "../../model/club";
import { Panel } from "../../ui/overlay";
import { Face } from "../../ui/picture";

type FilterPanelProps = {
  club: Club;
  filter: AlbumFilter;
  shown: number;
  onChange: (filter: AlbumFilter) => void;
  onClose: () => void;
};
export function FilterPanel({ club, filter, shown, onChange, onClose }: FilterPanelProps) {
  const toggle = (kind: keyof AlbumFilter, name: string) => {
    const without = filter[kind].filter((each) => !sameName(each, name));
    onChange({ ...filter, [kind]: without.length < filter[kind].length ? without : [...without, name] });
  };
  const isOn = (kind: keyof AlbumFilter, name: string) => filter[kind].some((each) => sameName(each, name));
  const people = club.crew.filter((climber) => climber.albums.length > 0);
  const places = club.locations.filter((place) => place.albums.length > 0);
  const active = filter.people.length + filter.locations.length > 0;
  return (
    <Panel
      title="Filter by People"
      onClose={onClose}
      footer={<button className="button" onClick={() => onChange({ people: [], locations: [] })}>🗑️ Clear All</button>}
    >
      <div className="options">
        {people.map((climber) => (
          <label key={climber.id} className="option">
            <input type="checkbox" checked={isOn("people", climber.name)} onChange={() => toggle("people", climber.name)} />
            <Face climber={climber} />
            {climber.name}
          </label>
        ))}
      </div>
      <h3>Locations</h3>
      <div className="options">
        {places.map(({ id, name }) => (
          <label key={id} className="option">
            <input type="checkbox" checked={isOn("locations", name)} onChange={() => toggle("locations", name)} />
            {name}
          </label>
        ))}
      </div>
      {active && (
        <p className="filter-status" role="status">
          ✨ Showing <b>{shown}</b> of <b>{club.albums.length}</b> albums
          {filter.people.length > 0 && <> people: <b>{filter.people.join(", ")}</b></>}
          {filter.locations.length > 0 && <> locations: <b>{filter.locations.join(", ")}</b></>}
        </p>
      )}
    </Panel>
  );
}
