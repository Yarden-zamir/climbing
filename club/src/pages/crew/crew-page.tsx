import { useEffect, useState } from "react";
import { useAddForm } from "../../account/add-form";
import { mayChange } from "../../model/access";
import { DEFAULT_SORT, readSort, sameName, sortCrew, UNCOUNTED_TAG, type Club, type ClubClimber, type CrewSort } from "../../model/club";
import { navigate, useRoute, withParams } from "../../router";
import { readPreference, savePreference } from "../../site";
import { Fab, Fabs, useLeave } from "../../ui/overlay";
import { toastProblem } from "../../ui/toast";
import { useVisitor } from "../../visitor";
import { ClimberForm } from "./climber-form";
import { CrewTable } from "./crew-table";
import { ItemsDialog } from "./items-dialog";

const SORT_PREFERENCE = "crew_sort";

export function CrewPage({ club }: { club: Club }) {
  const visitor = useVisitor();
  const { search } = useRoute();
  const { sort, isSaved, setSort } = useSavedSort();
  const adding = useAddForm();
  /** The open form, with the climber as they were when somebody opened it. */
  const [form, setForm] = useState<{ kind: "edit" | "items"; climber: ClubClimber } | null>(null);

  const wanted = search.get("highlight")?.split(",") ?? [];
  const selected = club.crew.filter((climber) => wanted.some((name) => sameName(name, climber.name)));
  const only = selected.length === 1 ? selected[0] : undefined;
  const editable = only && mayChange(visitor, only) ? only : undefined;

  const select = (name: string | null) => navigate(withParams({ highlight: name }), { replace: true });
  const table = useLeave<HTMLDivElement>(() => select(null), selected.length > 0 && form === null);

  return (
    <>
      <Headlines club={club} />
      <CrewTable
        key={String(isSaved)} // The saved order moves the rows, so a new table scrolls to the selected climber again.
        ref={table}
        crew={sortCrew(club.crew, sort)}
        sort={sort}
        selected={selected}
        onSort={setSort}
        onSelect={(climber) => select(climber === only ? null : climber.name)}
        onAddItems={editable && (() => setForm({ kind: "items", climber: editable }))}
      />
      <Fabs>
        <Fab tone="add" icon="➕" label="Add a climber" onClick={adding.start} />
        {editable && <Fab tone="edit" icon="✏️" label={`Edit ${editable.name}`} onClick={() => setForm({ kind: "edit", climber: editable })} />}
      </Fabs>
      {adding.open && <ClimberForm club={club} onClose={adding.close} onSaved={(name) => adding.close({ highlight: name })} />}
      {form?.kind === "edit" && (
        <ClimberForm
          club={club}
          climber={form.climber}
          onClose={() => setForm(null)}
          onSaved={(name) => (setForm(null), select(name))}
        />
      )}
      {form?.kind === "items" && <ItemsDialog club={club} climber={form.climber} onClose={() => setForm(null)} />}
    </>
  );
}

/** The order of the table. A member finds the last one again on every device. */
function useSavedSort() {
  const { signedIn, canUse, principalId } = useVisitor();
  const isMember = signedIn && canUse;
  const [order, setOrder] = useState({ sort: DEFAULT_SORT, isSaved: false });
  useEffect(() => {
    if (!isMember) return;
    // Somebody who sorts before the answer is there keeps the new order.
    const show = (saved: unknown) =>
      saved !== null && setOrder((now) => (now.sort === DEFAULT_SORT ? { sort: readSort(saved), isSaved: true } : now));
    readPreference(SORT_PREFERENCE).then(show, console.warn);
  }, [isMember, principalId]);
  const setSort = (sort: CrewSort) => {
    setOrder({ ...order, sort });
    if (isMember) savePreference(SORT_PREFERENCE, sort).catch(toastProblem);
  };
  return { ...order, setSort };
}

function Headlines({ club }: { club: Club }) {
  const counted = club.crew.filter((climber) => !climber.tags.includes(UNCOUNTED_TAG));
  const newcomers = counted.filter((climber) => climber.isNew).length;
  return (
    <header className="headlines">
      <p>Crew: <CountUp to={counted.length} /></p>
      <p>Crew Level: <CountUp to={counted.reduce((sum, climber) => sum + climber.level.total, 0)} /></p>
      {newcomers > 0 && <p className="newcomers">✨ {newcomers} New Climber{newcomers === 1 ? "" : "s"}!</p>}
    </header>
  );
}

const COUNT_MS = 700;
function CountUp({ to }: { to: number }) {
  const [shown, setShown] = useState(matchMedia("(prefers-reduced-motion: reduce)").matches ? to : 0);
  useEffect(() => {
    const start = performance.now();
    const from = shown;
    let frame = requestAnimationFrame(function step(now) {
      const done = Math.min(1, (now - start) / COUNT_MS);
      setShown(Math.round(from + (to - from) * done));
      if (done < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return <>{shown}</>;
}
