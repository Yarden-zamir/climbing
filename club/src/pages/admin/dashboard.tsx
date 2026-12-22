import { useRef, useState } from "react";
import { refreshCovers, type Progress } from "../../covers";
import type { Club } from "../../model/club";
import { useWork } from "../../ui/form";
import { Problem } from "../../ui/problem";

export function Dashboard({ club }: { club: Club }) {
  const counts = { Climbers: club.crew, Albums: club.albums, Locations: club.locations, Memes: club.memes };
  const [progress, setProgress] = useState<Progress | null>(null);
  const stop = useRef(new AbortController());
  const { busy, problem, run } = useWork();
  const start = () =>
    run(async () => {
      stop.current = new AbortController();
      await refreshCovers(club.albums, setProgress, stop.current.signal);
    });
  return (
    <>
      <dl className="counts">
        {Object.entries(counts).map(([name, things]) => <div key={name}><dd>{things.length}</dd><dt>{name}</dt></div>)}
      </dl>
      <section className="card">
        <h2>Refresh albums</h2>
        <p>Google Photos changes the address of a cover from time to time. This reads the title, the text and the cover of every album again.</p>
        {busy ? (
          <button className="button" onClick={() => stop.current.abort()}>Stop</button>
        ) : (
          <button className="button primary" onClick={start}>🔄 Refresh album covers</button>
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
