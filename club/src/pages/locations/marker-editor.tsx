import { Suspense, useState } from "react";
import { groupKey, groupMarkers, moveGroup, ungroup } from "../../model/places";
import type { Marker } from "../../model/rows";
import { Boundary, part, Problem } from "../../ui/problem";

// The list of all emojis is large, and few people open it.
const EmojiPicker = part(async () => (await import("./emoji-picker")).EmojiPicker);

/** What the club marks most often. The first one is where the cars stay. */
const USUAL = [
  ["🅿️", "Parking"],
  ["🧗", "Climbing area"],
  ["🚰", "Water"],
  ["🚻", "Restroom"],
  ["🔥", "Campfire allowed area"],
  ["⛺", "Recommended camping area"],
  ["📷", "Camera"],
  ["⚠️", "Warning"],
  ["🧭", "Compass"],
  ["🚗", "Car"],
  ["📍", "Pin"],
] as const;

export type NewMarker = Pick<Marker, "emoji" | "label">;
type MarkerEditorProps = {
  markers: readonly Marker[];
  selected: string | undefined;
  placing: NewMarker | null;
  onSelect: (key: string) => void;
  onChange: (markers: Marker[]) => void;
  onPlacing: (marker: NewMarker | null) => void;
};
export function MarkerEditor({ markers, selected, placing, onSelect, onChange, onPlacing }: MarkerEditorProps) {
  const [emoji, setEmoji] = useState("📍");
  const [label, setLabel] = useState("");
  const [picking, setPicking] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);
  const groups = groupMarkers(markers);
  const choose = (next: string, name?: string) => {
    setEmoji(next);
    if (name && !label) setLabel(name);
    setPicking(false);
  };
  return (
    <div className="markers">
      <h3>Map Icons</h3>
      {groups.length > 1 && <p className="hint">The first icon is where the place is. Drag a row to change the order.</p>}
      <ul>
        {groups.map((group, index) => (
          <li
            key={group.key}
            aria-current={group.key === selected}
            draggable
            onDragStart={() => setDragged(index)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => dragged !== null && onChange(moveGroup(markers, dragged, index))}
            onDragEnd={() => setDragged(null)}
          >
            <button type="button" className="marker-name" onClick={() => onSelect(group.key)}>{group.emoji} <span dir="auto">{group.label}</span></button>
            {group.points.length > 1 && <small title={`${group.points.length} points`}>{group.points.length}</small>}
            {index > 0 && (
              <button type="button" className="button small" title="Move up" onClick={() => onChange(moveGroup(markers, index, index - 1))}>↑</button>
            )}
            <button
              type="button"
              className="button small"
              title="Add another point"
              aria-pressed={placing !== null && groupKey(placing) === group.key}
              onClick={() => onPlacing({ emoji: group.emoji, label: group.label })}
            >
              +
            </button>
            <button
              type="button"
              className="button small"
              title={`Remove ${group.label || group.emoji}`}
              onClick={() => onChange(ungroup(groups.filter((each) => each !== group)))}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className="add-row">
        <button type="button" className="button" title="Choose icon" aria-expanded={picking} onClick={() => setPicking(!picking)}>{emoji}</button>
        <input aria-label="Text of the icon" placeholder="Hover text" maxLength={100} value={label} onChange={(event) => setLabel(event.target.value)} />
        <button type="button" className="button" aria-pressed={placing !== null} onClick={() => onPlacing(placing ? null : { emoji, label: label.trim() })}>
          {placing ? "Cancel" : "Place"}
        </button>
      </div>
      {placing && <p className="hint" role="status">Tap the map to put {placing.emoji} there.</p>}
      {picking && (
        <div className="emoji-choice">
          {USUAL.map(([each, name]) => <button key={each} type="button" title={name} onClick={() => choose(each, name)}>{each}</button>)}
          <Boundary fallback={(error) => <Problem error={error} />}>
            <Suspense fallback={<p className="hint">Loading all emojis…</p>}><EmojiPicker onPick={choose} /></Suspense>
          </Boundary>
        </div>
      )}
    </div>
  );
}
