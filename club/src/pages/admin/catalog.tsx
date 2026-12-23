import { useEffect, useState } from "react";
import { sameWords, type Club } from "../../model/club";
import type { CatalogKind } from "../../model/rows";
import { addToCatalog, removeFromCatalog } from "../../catalog";
import { holdForm } from "../../open-form";
import { ask } from "../../ui/dialog";
import { useWork } from "../../ui/form";
import { Problem } from "../../ui/problem";
import { toast } from "../../ui/toast";

const KINDS: { kind: CatalogKind; title: string }[] = [
  { kind: "skill", title: "Skills" },
  { kind: "achievement", title: "Achievements" },
  { kind: "attribute", title: "Location Attributes" },
];

/** The names that the forms offer. */
export const Catalog = ({ club }: { club: Club }) => KINDS.map((each) => <CatalogSection key={each.kind} club={club} {...each} />);

function CatalogSection({ club, kind, title }: { club: Club; kind: CatalogKind; title: string }) {
  const [name, setName] = useState("");
  const { busy, problem, run } = useWork();
  useEffect(holdForm, []);
  const entries = club.catalog[kind];
  const add = () =>
    run(async () => {
      if (entries.some((entry) => sameWords(entry.name, name))) throw new Error(`${name.trim()} exists already.`);
      await addToCatalog(kind, name.trim());
      setName("");
    });
  const remove = async (entry: string) => {
    const users = usersOf(club, kind, entry);
    const text = users.length
      ? `It also disappears from ${users.join(", ")}. This action cannot be undone.`
      : "Nobody uses it. This action cannot be undone.";
    if (!(await ask({ title: `Delete ${entry}?`, text, yes: "Delete", danger: true }))) return;
    await run(async () => {
      await removeFromCatalog(club, kind, entry);
      toast(`${entry} deleted`, { tone: "success" });
    });
  };
  return (
    <section className="card">
      <h2>{title}</h2>
      <form className="add-row" onSubmit={(event) => (event.preventDefault(), void add())}>
        <input aria-label={`New name in ${title}`} placeholder="New name" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} />
        <button className="button primary" disabled={busy || !name.trim()}>Add</button>
      </form>
      <Problem error={problem} />
      <ul className="entries">
        {entries.map((entry) => (
          <li key={entry.name}>
            {entry.name}
            <button className="close" aria-label={`Delete ${entry.name}`} disabled={busy} onClick={() => remove(entry.name)}>×</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const usersOf = (club: Club, kind: CatalogKind, name: string) => {
  if (kind === "attribute") return club.locations.filter((place) => place.attributes.some(({ key }) => key === name)).map((place) => place.name);
  const field = kind === "skill" ? "skills" : "achievements";
  return club.crew.filter((climber) => climber[field].some((item) => item.name === name)).map((climber) => climber.name);
};
