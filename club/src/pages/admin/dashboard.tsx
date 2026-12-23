import { refreshCovers, stopCoverRefresh, useCoverRefresh } from "../../covers";
import type { Club } from "../../model/club";
import { Problem } from "../../ui/problem";

export function Dashboard({ club }: { club: Club }) {
  const counts = { Climbers: club.crew, Albums: club.albums, Locations: club.locations, Memes: club.memes };
  const { busy, progress, problem } = useCoverRefresh();
  return (
    <>
      <dl className="counts">
        {Object.entries(counts).map(([name, things]) => <div key={name}><dd>{things.length}</dd><dt>{name}</dt></div>)}
      </dl>
      <section className="card">
        <h2>Refresh albums</h2>
        <p>Google Photos changes the address of a cover from time to time. This reads the title, the text and the cover of every album again.</p>
        {busy ? (
          <button className="button" onClick={stopCoverRefresh}>Stop</button>
        ) : (
          <button className="button primary" onClick={() => refreshCovers(club.albums)}>🔄 Refresh album covers</button>
        )}
        {progress && (
          <p role="status">
            {progress.done} of {progress.total} albums read, {progress.changed} changed
            {progress.failed.length > 0 && <>. Google Photos did not show: {progress.failed.join(", ")}</>}
          </p>
        )}
        <Problem error={problem} />
      </section>
    </>
  );
}
