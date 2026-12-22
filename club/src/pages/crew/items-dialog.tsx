import { useState } from "react";
import { changeClimber } from "../../actions";
import type { Club, ClubClimber } from "../../model/club";
import { Dialog } from "../../ui/dialog";
import { Chips, Form } from "../../ui/form";
import { toast } from "../../ui/toast";

/** Adds skills and achievements that the climber does not have yet. */
export function ItemsDialog({ club, climber, onClose }: { club: Club; climber: ClubClimber; onClose: () => void }) {
  const [skills, setSkills] = useState<string[]>([]);
  const [achievements, setAchievements] = useState<string[]>([]);
  const missing = (offered: { name: string }[], has: { name: string }[]) =>
    offered.map((item) => item.name).filter((name) => !has.some((item) => item.name === name));
  const save = async () => {
    const named = (names: string[]) => names.map((name) => ({ name }));
    await changeClimber(climber, {
      skills: [...climber.skills, ...named(skills)],
      achievements: [...climber.achievements, ...named(achievements)],
    });
    toast(`${climber.name} updated`, { tone: "success" });
    onClose();
  };
  return (
    <Dialog title={`Add Items to ${climber.name}`} onClose={onClose}>
      <Form submit="Add Items" missing={skills.length + achievements.length ? null : "Choose something"} onSubmit={save}>
        <Chips label="Skills" names={missing(club.catalog.skill, climber.skills)} chosen={skills} onChange={setSkills} />
        <Chips
          label="Achievements"
          names={missing(club.catalog.achievement, climber.achievements)}
          chosen={achievements}
          onChange={setAchievements}
        />
      </Form>
    </Dialog>
  );
}
