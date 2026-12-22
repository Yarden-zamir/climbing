import { useEffect, useRef, useState } from "react";
import { addAlbum, addLocation, noteLearned, type LearnedOnAlbum } from "../../actions";
import { change, remove } from "../../club-data";
import { explain } from "../../errors";
import { mayChange } from "../../model/access";
import { nameProblem, type Club, type ClubAlbum, type ClubClimber } from "../../model/club";
import { isAlbumLink } from "../../model/rows";
import { readAlbumPage, type AlbumPage } from "../../site";
import { ask, Dialog } from "../../ui/dialog";
import { Field, Form, useWork } from "../../ui/form";
import { Problem } from "../../ui/problem";
import { Face } from "../../ui/picture";
import { toast, toastProblem } from "../../ui/toast";
import { useVisitor } from "../../visitor";
import { ClimberForm } from "../crew/climber-form";
import { Cover, dateText } from "./album-card";
import { LearnedDialog } from "./learned-dialog";

type AlbumFormProps = { club: Club; album?: ClubAlbum; onClose: () => void };
/** Adds an album, or changes where an album was and who was there. */
export function AlbumForm({ club, album, onClose }: AlbumFormProps) {
  const [url, setUrl] = useState("");
  const link = useAlbumLink(url, club);
  const [location, setLocation] = useState(album?.location?.id ?? null);
  const [chosen, setChosen] = useState(() => album?.crew.map((climber) => climber.id) ?? []);
  const [learned, setLearned] = useState<LearnedOnAlbum>({});
  const crew = club.crew.filter((climber) => chosen.includes(climber.id));

  const save = async () => {
    const fields = { location, crew: chosen };
    let id = album?.id;
    if (album) await change("albums", album, fields);
    else {
      const { title, description, date, dateIso, imageUrl } = link.page!;
      id = await addAlbum({ ...fields, url: url.trim(), title, description, date, day: dateIso ?? "", cover: imageUrl }, crew);
    }
    toast(album ? `${album.title} updated` : "Album added", { tone: "success" });
    // From here on the album is saved, so a failure must not leave the form open for a second try.
    onClose();
    const news = learnedText(crew, learned);
    if (news) await noteLearned(id!, crew, learned).then(() => toast(news, { tone: "success" }), toastProblem);
  };
  const removeAlbum = async () => {
    const text = "It disappears from the club. The photos stay at Google Photos. This action cannot be undone.";
    if (!(await ask({ title: `Delete ${album!.title}?`, text, yes: "Delete", danger: true }))) return;
    await remove("albums", album!);
    toast(`${album!.title} deleted`, { tone: "success" });
    onClose();
  };
  const missing = !album && !link.page ? "Enter the link of an album" : chosen.length === 0 ? "Choose who was there" : null;
  return (
    <Dialog title={album ? "Edit Album" : "Add New Album"} onClose={onClose}>
      <Form submit={album ? "Update Album" : "Add Album"} missing={missing} onSubmit={save} onDelete={album && removeAlbum}>
        {album ? (
          <Preview title={album.title} description={album.description} date={dateText(album)} cover={album.cover} />
        ) : (
          <>
            <Field
              label="Google Photos Album URL"
              type="url"
              placeholder="https://photos.app.goo.gl/..."
              value={url}
              onChange={setUrl}
              problem={link.problem}
              autoFocus
            />
            {link.failed && <button type="button" className="button" onClick={link.retry}>Try again</button>}
            {link.busy && <p className="hint" role="status">Looking at the album…</p>}
            {link.page && (
              <>
                <p className="success" role="status">✅ Album found and accessible!</p>
                <Preview {...link.page} cover={link.page.imageUrl} />
              </>
            )}
          </>
        )}
        <LocationPicker club={club} chosen={location} onChange={setLocation} />
        <CrewPicker club={club} chosen={chosen} learned={learned} onChange={setChosen} onLearned={setLearned} />
      </Form>
    </Dialog>
  );
}

const Preview = ({ title, description, date, cover }: Pick<AlbumPage, "title" | "description" | "date"> & { cover: string }) => (
  <div className="album-preview">
    <Cover album={{ title, cover }} size={256} />
    <div>
      <strong dir="auto">{title}</strong>
      <p dir="auto">{description}</p>
      <small>{date}</small>
    </div>
  </div>
);

const TYPING_MS = 500;
type LinkState = { busy: boolean; page: AlbumPage | null; problem: string | null; failed: boolean };
const NOTHING: LinkState = { busy: false, page: null, problem: null, failed: false };

/** Reads the album behind a link as soon as somebody stops typing, and again when they signed in again. */
function useAlbumLink(value: string, club: Club): LinkState & { retry: () => void } {
  const [state, setState] = useState(NOTHING);
  const [tries, setTries] = useState(1);
  const { canUse } = useVisitor();
  const url = value.trim();
  const read = useRef("");
  useEffect(() => {
    if (url && url === read.current) return;
    read.current = "";
    setState(NOTHING);
    if (!url) return;
    let stopped = false;
    const show = (next: Partial<LinkState>) => !stopped && setState({ ...NOTHING, ...next });
    const timer = setTimeout(async () => {
      if (!isAlbumLink(url)) return show({ problem: "Use the share link of an album: https://photos.app.goo.gl/…" });
      if (club.albums.some((album) => album.url === url)) return show({ problem: "This album already exists." });
      show({ busy: true });
      await readAlbumPage(url).then(
        (page) => {
          if (!stopped) read.current = url;
          show({ page });
        },
        (error: unknown) => show({ problem: explain(error), failed: true }),
      );
    }, TYPING_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [url, canUse, tries]);
  return { ...state, retry: () => setTries(tries + 1) };
}

type LocationPickerProps = { club: Club; chosen: string | null; onChange: (id: string | null) => void };
function LocationPicker({ club, chosen, onChange }: LocationPickerProps) {
  const [name, setName] = useState<string | null>(null);
  const { busy, problem, run } = useWork();
  const create = () =>
    run(async () => {
      const wrong = nameProblem(name!.trim(), club.locations.map((place) => place.name));
      if (wrong) throw new Error(wrong);
      onChange(await addLocation({ name: name!.trim() }));
      setName(null);
    });
  return (
    <fieldset className="picker">
      <legend>Location (optional)</legend>
      <div className="options" role="group">
        {club.locations.map((place) => (
          <label key={place.id} className="option">
            <input type="checkbox" checked={chosen === place.id} onChange={() => onChange(chosen === place.id ? null : place.id)} />
            <span aria-hidden>{place.markers[0]?.emoji ?? "📍"}</span>
            {place.name}
          </label>
        ))}
      </div>
      {name === null ? (
        <button type="button" className="button" onClick={() => setName("")}>+ Add new location…</button>
      ) : (
        <div className="add-row">
          <input aria-label="Name of the new location" placeholder="Name of the new location" autoFocus value={name} onChange={(event) => setName(event.target.value)} />
          <button type="button" className="button primary" disabled={busy || !name.trim()} onClick={create}>Add</button>
        </div>
      )}
      <Problem error={problem} />
    </fieldset>
  );
}

type CrewPickerProps = {
  club: Club;
  chosen: string[];
  learned: LearnedOnAlbum;
  onChange: (ids: string[]) => void;
  onLearned: (learned: LearnedOnAlbum) => void;
};
function CrewPicker({ club, chosen, learned, onChange, onLearned }: CrewPickerProps) {
  const visitor = useVisitor();
  const [adding, setAdding] = useState(false);
  const [asked, setAsked] = useState<ClubClimber | null>(null);
  const toggle = (id: string) => onChange(chosen.includes(id) ? chosen.filter((each) => each !== id) : [...chosen, id]);
  return (
    <fieldset className="picker">
      <legend>Crew Members</legend>
      <div className="options">
        {club.crew.map((climber) => (
          <div key={climber.id} className="option">
            <label>
              <input type="checkbox" checked={chosen.includes(climber.id)} onChange={() => toggle(climber.id)} />
              <Face climber={climber} />
              {climber.name}
            </label>
            {chosen.includes(climber.id) && mayChange(visitor, climber) && (
              <button type="button" className="learned-button" title={`Did ${climber.name} learn something new?`} onClick={() => setAsked(climber)}>
                ⚡{learnedCount(learned[climber.id]) || ""}
              </button>
            )}
          </div>
        ))}
      </div>
      <button type="button" className="button" onClick={() => setAdding(true)}>+ Add New Person</button>
      {adding && (
        <ClimberForm
          club={club}
          onClose={() => setAdding(false)}
          onSaved={(_name, id) => (setAdding(false), onChange([...chosen, id]))}
        />
      )}
      {asked && (
        <LearnedDialog
          club={club}
          climber={asked}
          chosen={learned[asked.id]}
          onClose={() => setAsked(null)}
          onDone={(items) => (setAsked(null), onLearned({ ...learned, [asked.id]: items }))}
        />
      )}
    </fieldset>
  );
}

const learnedCount = (items: LearnedOnAlbum[string] | undefined) => (items?.skills.length ?? 0) + (items?.achievements.length ?? 0);
const learnedText = (crew: ClubClimber[], learned: LearnedOnAlbum) => {
  const parts = crew.flatMap(({ id, name }) => {
    const { skills = [], achievements = [] } = learned[id] ?? {};
    return skills.length + achievements.length ? [`${name}: ${[...skills, ...achievements].join(", ")}`] : [];
  });
  return parts.length ? `⚡ Learned: ${parts.join(" · ")}` : null;
};
