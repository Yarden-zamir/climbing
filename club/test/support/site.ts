/**
 * The club on this computer: the built app behind `kitshn try`, which applies the real rules to local data. The tests and
 * the rehearsal of the move (scripts/move) use it. `kitshn try` has no import and one visitor for each process, so this
 * writes the rows into its database, and starts one site for each visitor that a test needs.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { preview } from "vite";

const CLUB = fileURLToPath(new URL("../..", import.meta.url));
const REPOSITORY = join(CLUB, "..");
const START_MS = 60_000;

/** `use` is a member, `owner` an administrator, `view` somebody who signed in without being a member. */
export type Identity = "anonymous" | "view" | "use" | "owner";
export type StoredRow = {
  collection: string;
  id: string;
  data: object;
  version: number;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
};
export type StoredKey = { scope: string; key: string; value: unknown; version: number; updatedAt: number; updatedBy: string | null };
/** What `site.import` of kitshn takes. */
export type Snapshot = { version: 1; kv: StoredKey[]; rows: StoredRow[] };

export type LocalSite = {
  url: string;
  /** Replaces the rows and preferences, as `site.import` does. */
  load(snapshot: Snapshot): void;
  rows(collection: string): (Omit<StoredRow, "data"> & { data: Record<string, unknown> })[];
  uploads(): number;
  stop(): Promise<void>;
};

/** Serves club/dist. All sites of a test run share it. */
export async function serveApp(): Promise<{ url: string; stop(): Promise<void> }> {
  if (!existsSync(join(CLUB, "dist/sw.js"))) throw new Error("Build the app first: npm run build");
  const server = await preview({ root: CLUB, configFile: false, logLevel: "silent", preview: { port: 0, host: "127.0.0.1" } });
  const { port } = server.httpServer.address() as { port: number };
  return { url: `http://127.0.0.1:${port}`, stop: () => server.close() };
}

export async function startSite(identity: Identity, app: { url: string }): Promise<LocalSite> {
  const folder = mkdtempSync(join(tmpdir(), "club-"));
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const process_ = spawn(
    join(CLUB, "node_modules/.bin/kitshn"),
    ["try", "--app", "club", "--port", String(port), "--upstream", app.url],
    { cwd: REPOSITORY, env: { ...process.env, TMPDIR: folder, KITSHN_TRY_AS: identity }, stdio: ["ignore", "pipe", "pipe"] },
  );
  await started(process_);
  const data = readdirSync(folder).map((name) => join(folder, name, "site/site.sqlite")).find((file) => existsSync(file));
  if (!data) throw new Error("kitshn try left no database.");
  const query = <T>(work: (database: DatabaseSync) => T): T => {
    const database = new DatabaseSync(data, { timeout: 5000 });
    try {
      return work(database);
    } finally {
      database.close();
    }
  };
  // A test reads the rows while the app writes. Without this mode such a read makes `kitshn try` refuse the write (status 500).
  query((database) => database.exec("PRAGMA journal_mode = WAL"));
  return {
    url,
    load: (snapshot) => query((database) => writeSnapshot(database, snapshot)),
    rows: (collection) =>
      query((database) =>
        database.prepare("SELECT * FROM rows WHERE collection = ? ORDER BY created_at, id").all(collection).map((row) => ({
          collection,
          id: String(row.id),
          data: JSON.parse(String(row.data_json)) as Record<string, unknown>,
          version: Number(row.version),
          createdBy: row.created_by === null ? null : String(row.created_by),
          createdAt: Number(row.created_at),
          updatedAt: Number(row.updated_at),
        })),
      ),
    uploads: () => query((database) => Number(database.prepare("SELECT count(*) AS n FROM uploads").get()!.n)),
    async stop() {
      const exited = new Promise((resolve) => process_.once("exit", resolve));
      process_.kill("SIGINT");
      await exited;
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

const revision = () => `r${crypto.randomUUID().replaceAll("-", "")}`;
function writeSnapshot(database: DatabaseSync, { rows, kv }: Snapshot) {
  database.exec("BEGIN IMMEDIATE; DELETE FROM rows; DELETE FROM kv;");
  const row = database.prepare("INSERT INTO rows (collection, id, data_json, version, created_by, created_at, updated_at, revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  for (const each of rows)
    row.run(each.collection, each.id, JSON.stringify(each.data), each.version, each.createdBy, each.createdAt, each.updatedAt, revision());
  const key = database.prepare("INSERT INTO kv (scope, key, value_json, version, updated_at, updated_by, revision) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (const each of kv)
    key.run(each.scope, each.key, JSON.stringify(each.value), each.version, each.updatedAt, each.updatedBy, revision());
  database.exec("COMMIT");
}

function started(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`kitshn try did not start:\n${output}`)), START_MS);
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes(" runs at ")) resolve(clearTimeout(timer));
    };
    child.stdout!.on("data", read);
    child.stderr!.on("data", read);
    child.once("exit", () => reject(new Error(`kitshn try stopped:\n${output}`)));
  });
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
