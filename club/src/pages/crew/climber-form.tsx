import { useState } from "react";
import { addClimber, changeClimber, deleteClimber } from "../../actions";
import { nameProblem, type Club, type ClubClimber } from "../../model/club";
import type { Learned } from "../../model/rows";
import { pictureUrl, type ReadyPicture } from "../../pictures";
import { ask, Dialog } from "../../ui/dialog";
import { Chips, Field, Form } from "../../ui/form";
import { FaceField } from "../../ui/picture";
import { toast } from "../../ui/toast";

type ClimberFormProps = {
  club: Club;
  /** The climber to change. A new one without. */
  climber?: ClubClimber;
  onClose: () => void;
  onSaved: (name: string, id: string) => void;
};
export function ClimberForm({ club, climber, onClose, onSaved }: ClimberFormProps) {
  const [name, setName] = useState(climber?.name ?? "");
  const [city, setCity] = useState(climber?.homes[0] ?? "");
  const [country, setCountry] = useState(climber?.homes[1] ?? "");
  const [skills, setSkills] = useState(climber?.skills.map((skill) => skill.name) ?? []);
  const [face, setFace] = useState<ReadyPicture | null>(null);

  const others = club.crew.filter((each) => each.id !== climber?.id).map((each) => each.name);
  const wrong = nameProblem(name.trim(), others);

  const save = async () => {
    const homes = [city.trim(), country.trim(), ...(climber?.homes.slice(2) ?? [])].filter(Boolean);
    const fields = { name: name.trim(), homes, skills: keepAlbums(climber?.skills ?? [], skills) };
    const id = climber ? await changeClimber(climber, fields, face) : await addClimber(fields, face);
    toast(climber ? `${fields.name} updated` : `${fields.name} joined the crew`, { tone: "success" });
    onSaved(fields.name, id);
  };
  const remove = async () => {
    const text = `${climber!.name} disappears from the crew and from every album. This action cannot be undone.`;
    if (!(await ask({ title: `Delete ${climber!.name}?`, text, yes: "Delete", danger: true }))) return;
    await deleteClimber(climber!);
    toast(`${climber!.name} deleted`, { tone: "success" });
    onClose();
  };
  return (
    <Dialog title={climber ? "Edit Crew Member" : "Add New Crew Member"} onClose={onClose}>
      <Form
        submit={climber ? "Update Crew Member" : "Add Crew Member"}
        missing={name ? null : "Enter a name"}
        onSubmit={async () => {
          if (wrong) throw new Error(wrong);
          await save();
        }}
        onDelete={climber && remove}
      >
        <Field label="Full Name" value={name} onChange={setName} problem={name ? wrong : null} maxLength={100} />
        <FaceField face={climber?.face ? pictureUrl(climber.face) : null} onChange={setFace} />
        <div className="pair">
          <Field label="City" value={city} onChange={setCity} maxLength={100} />
          <Field label="Country" value={country} onChange={setCountry} maxLength={100} />
        </div>
        <Chips label="Skills" names={club.catalog.skill.map((skill) => skill.name)} chosen={skills} onChange={setSkills} />
      </Form>
    </Dialog>
  );
}

/** A skill that stays keeps the album in which the climber learned it. */
const keepAlbums = (before: Learned[], names: string[]): Learned[] =>
  names.map((name) => before.find((item) => item.name === name) ?? { name });
