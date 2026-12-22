import { useState } from "react";
import type { LearnedOnAlbum } from "../../actions";
import type { Club, ClubClimber } from "../../model/club";
import { Dialog } from "../../ui/dialog";
import { Chips } from "../../ui/form";

type Items = LearnedOnAlbum[string];
type LearnedDialogProps = {
  club: Club;
  climber: ClubClimber;
  chosen: Items | undefined;
  onClose: () => void;
  onDone: (items: Items) => void;
};
/** What a climber learned on the day of the album. What the climber has already is shown and stays as it is. */
export function LearnedDialog({ club, climber, chosen, onClose, onDone }: LearnedDialogProps) {
  const [skills, setSkills] = useState(chosen?.skills ?? []);
  const [achievements, setAchievements] = useState(chosen?.achievements ?? []);
  const names = (items: { name: string }[]) => items.map((item) => item.name);
  return (
    <Dialog title="⚡ Learned something new?" className="small" onClose={onClose}>
      <p>{climber.name}</p>
      <Chips label="Skills" names={names(club.catalog.skill)} fixed={names(climber.skills)} chosen={skills} onChange={setSkills} />
      <Chips
        label="Achievements"
        names={names(club.catalog.achievement)}
        fixed={names(climber.achievements)}
        chosen={achievements}
        onChange={setAchievements}
      />
      <div className="actions">
        <button type="button" className="button primary wide" onClick={() => onDone({ skills, achievements })}>Done</button>
      </div>
    </Dialog>
  );
}
