import { useEffect, useState } from "react";
import { formatMoment } from "../../model/dates";
import { joinRequests, removeJoinRequest } from "../../site";
import { useWork } from "../../ui/form";
import { Problem } from "../../ui/problem";

type Requests = Awaited<ReturnType<typeof joinRequests>>;
export function JoinRequests() {
  const [page, setPage] = useState<Requests | null>(null);
  const { busy, problem, run } = useWork();
  const load = () => run(async () => setPage(await joinRequests()));
  useEffect(() => void load(), []);
  const remove = (id: string) => run(async () => (await removeJoinRequest(id), setPage(await joinRequests())));
  return (
    <section className="card">
      <h2>Join Requests</h2>
      <p>
        Anybody can type any address here, so check first that you know the person. Then add them as a member in kitshn, tell them
        that they can sign in, and remove the request.
      </p>
      <Problem error={problem} />
      {page?.rows.length === 0 && <p>Nobody is waiting.</p>}
      <ul className="requests">
        {page?.rows.map((request) => (
          <li key={request.id}>
            <span>{request.data.email}</span>
            <time>{formatMoment(request.createdAt)}</time>
            <button className="button" disabled={busy} onClick={() => remove(request.id)}>Remove</button>
          </li>
        ))}
      </ul>
      {page && page.rows.length < (page.total ?? 0) && <p>The latest {page.rows.length} of {page.total}. Remove some to see the rest.</p>}
    </section>
  );
}
