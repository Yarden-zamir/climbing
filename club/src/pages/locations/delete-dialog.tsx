import { useState } from "react";
import { deleteLocation } from "../../actions";
import { mayChange } from "../../model/access";
import type { Club, ClubLocation } from "../../model/club";
import { Dialog } from "../../ui/dialog";
import { Form } from "../../ui/form";
import { toast } from "../../ui/toast";
import { useVisitor } from "../../visitor";

/** Deletes a place. Its albums stay, with another place or with none. */
export function DeleteDialog({ club, place, onClose }: { club: Club; place: ClubLocation; onClose: () => void }) {
  const visitor = useVisitor();
  const [moveTo, setMoveTo] = useState("");
  const movable = place.albums.filter((album) => mayChange(visitor, album));
  const others = place.albums.length - movable.length;
  const remove = async () => {
    await deleteLocation(place, moveTo || null, movable);
    toast(`${place.name} deleted`, { tone: "success" });
    onClose();
  };
  return (
    <Dialog title={`Delete location "${place.name}"?`} className="small" onClose={onClose}>
      <Form submit="Delete" onSubmit={remove}>
        <p>This action cannot be undone.</p>
        {place.albums.length > 0 && (
          <label className="field">
            {place.albums.length} album{place.albums.length === 1 ? " is" : "s are"} tagged with it. They move to
            <select value={moveTo} onChange={(event) => setMoveTo(event.target.value)}>
              <option value="">no location</option>
              {club.locations.filter(({ id }) => id !== place.id).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )}
        {moveTo && others > 0 && <p className="hint">{others} of them belong to other members and will have no location.</p>}
      </Form>
    </Dialog>
  );
}
