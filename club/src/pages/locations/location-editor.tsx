import { useEffect, useRef, useState } from "react";
import { changeLocation } from "../../actions";
import { nameProblem, type Club, type ClubLocation } from "../../model/club";
import { groupKey, type Point } from "../../model/places";
import type { Attribute, Marker } from "../../model/rows";
import { holdForm } from "../../open-form";
import { navigate, withParams } from "../../router";
import { useWork } from "../../ui/form";
import { Problem } from "../../ui/problem";
import { toast } from "../../ui/toast";
import { AttributeEditor } from "./attribute-editor";
import { PARKING, useGuessedPoint } from "./location-card";
import { MarkerEditor, type NewMarker } from "./marker-editor";
import { PlaceMap } from "./place-map";

type LocationEditorProps = {
  club: Club;
  /** The place as it was when somebody opened the editor. */
  place: ClubLocation;
  onClose: () => void;
};
/** The card of a place while somebody changes it. Nothing is saved before 💾. */
export function LocationEditor({ club, place, onClose }: LocationEditorProps) {
  const [name, setName] = useState(place.name);
  const [description, setDescription] = useState(place.description);
  const [approach, setApproach] = useState(place.approach);
  const [attributes, setAttributes] = useState<Attribute[]>(place.attributes);
  const [edited, setMarkers] = useState<Marker[]>(place.markers);
  const [selected, setSelected] = useState<string>();
  /** The icon that the next tap on the map puts down. */
  const [placing, setPlacing] = useState<NewMarker | null>(null);
  const { busy, problem, run } = useWork();

  useEffect(holdForm, []);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    card.current!.scrollIntoView({ block: "start" }); // The taller editor would push its own top away.
  }, []);

  const guess = useGuessedPoint(place);
  const markers = edited.length === 0 && place.markers.length === 0 && guess ? [{ ...PARKING, ...guess }] : edited;

  const put = (point: Point) => {
    setMarkers([...markers, { ...placing!, ...point }]);
    setSelected(groupKey(placing!));
    setPlacing(null);
  };
  const save = () =>
    run(async () => {
      const wrong = nameProblem(name.trim(), club.locations.filter(({ id }) => id !== place.id).map((each) => each.name));
      if (wrong) throw new Error(wrong);
      await changeLocation(place, {
        name: name.trim(),
        description: description.trim(),
        approach: approach.trim(),
        markers,
        attributes,
      });
      toast(`${name.trim()} updated`, { tone: "success" });
      navigate(withParams({ highlight: name.trim(), selected_map_icon: null }), { replace: true });
      onClose();
    });
  return (
    <section ref={card} className="location selected editing" aria-label={`Edit ${place.name}`}>
      <header>
        <input aria-label="Location name" placeholder="Location name" value={name} onChange={(event) => setName(event.target.value)} />
        <div className="location-actions">
          <button className="button small primary" disabled={busy} onClick={save}>💾 Save</button>
          <button className="button small" disabled={busy} onClick={onClose}>Cancel</button>
        </div>
      </header>
      <Problem error={problem} />
      <div className="location-body">
        <div className="map-column">
          <PlaceMap
            markers={markers}
            selected={selected}
            onSelect={setSelected}
            onMove={(index, point) => setMarkers(markers.map((marker, at) => (at === index ? { ...marker, ...point } : marker)))}
            onPlace={placing ? put : undefined}
          />
          <label className="field">
            Approach
            <textarea rows={3} placeholder="Add approach..." value={approach} onChange={(event) => setApproach(event.target.value)} />
          </label>
          <MarkerEditor markers={markers} selected={selected} placing={placing} onSelect={setSelected} onChange={setMarkers} onPlacing={setPlacing} />
        </div>
        <div className="location-info">
          <label className="field">
            Description
            <textarea rows={3} placeholder="Add description..." value={description} onChange={(event) => setDescription(event.target.value)} />
          </label>
          <AttributeEditor offered={club.catalog.attribute.map((entry) => entry.name)} attributes={attributes} onChange={setAttributes} />
        </div>
      </div>
    </section>
  );
}
