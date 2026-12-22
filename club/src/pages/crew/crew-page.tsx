import { useEffect, useState } from "react";
import { useMemberAction } from "../../account/sign-in";
import { mayChange } from "../../model/access";
import { DEFAULT_SORT, readSort, sameName, sortCrew, UNCOUNTED_TAG, type Club, type CrewSort } from "../../model/club";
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
  const memberAction = useMemberAction();
  const { search } = useRoute();
  const [sort, setSort] = useSavedSort();
  const [dialog, setDialog] = useState<"edit" | "items" | null>(null);

  const adding = search.get("action") === "add";
  const wanted = search.get("highlight")?.split(",") ?? [];
  const selected = club.crew.filter((climber) => wanted.some((name) => sameName(name, climber.name)));
  const only = selected.length === 1 ? selected[0] : undefined;
  const editable = only && mayChange(visitor, only) ? only : undefined;

  const select = (name: string | null) => navigate(withParams({ highlight: name }), { replace: true });
  const table = useLeave<HTMLDivElement>(() => select(null), selected.length > 0 && dialog === null);

  return (
    <>
      <Headlines club={club} />
      <CrewTable
        ref={table}
        crew={sortCrew(club.crew, sort)}
        sort={sort}
        selected={selected}
        onSort={setSort}
        onSelect={(climber) => select(climber === only ? null : (climber?.name ?? null))}
        onAddItems={editable && (() => setDialog("items"))}
      />
      <Fabs>
        <Fab
          tone="add"
          icon="➕"
          label="Add a climber"
          onClick={memberAction(() => navigate(withParams({ action: "add" })), "/crew?action=add")}
        />
        {editable && <Fab tone="edit" icon="✏️" label={`Edit ${editable.name}`} onClick={() => setDialog("edit")} />}
      </Fabs>
      {adding && visitor.canUse && (
        <ClimberForm
          club={club}
          onClose={() => navigate(withParams({ action: null }), { replace: true })}
          onSaved={(name) => navigate(withParams({ action: null, highlight: name }), { replace: true })}
        />
      )}
      {editable && dialog === "edit" && (
        <ClimberForm
          key={editable.id}
          club={club}
          climber={editable}
          onClose={() => setDialog(null)}
          onSaved={(name) => (setDialog(null), select(name))}
        />
      )}
      {editable && dialog === "items" && <ItemsDialog club={club} climber={editable} onClose={() => setDialog(null)} />}
    </>
  );
}

/** The order of the table. A member finds the last one again on every device. */
function useSavedSort() {
  const { signedIn, canUse, principalId } = useVisitor();
  const isMember = signedIn && canUse;
  const [sort, setSort] = useState(DEFAULT_SORT);
  useEffect(() => {
    if (!isMember) return;
    readPreference(SORT_PREFERENCE).then((saved) => setSort(readSort(saved)), console.warn);
  }, [isMember, principalId]);
  const save = (next: CrewSort) => {
    setSort(next);
    if (isMember) savePreference(SORT_PREFERENCE, next).catch(toastProblem);
  };
  return [sort, save] as const;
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
