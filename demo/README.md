# Serverless demo

The demo runs the club app with no server and no database of its own. It lives on two kitshn cards in the Room Private, so only the owner sees it. The production app (`app` in `kitshn.recipe.ts`, onion-climbers.com) stays as it is and shares nothing with the demo.

| App key | Card | What it does |
| --- | --- | --- |
| `demo` | Active Site at `climbing-demo` | The pages, the rows and the uploads. It replaces DuckDB, the image store and the CRUD routes. |
| `demoapi` | Worker at `climbing-demo-api` | Two jobs that a site cannot do: `/get-meta` (read a Google Photos album page) and Web Push with VAPID keys. |

## How the parts map

| Club app | Demo |
| --- | --- |
| Tables `albums`, `album_crew` | Collection `albums`; the crew is a list of names in each row |
| Tables `climbers`, `climber_skills`, `climber_achievements`, `climber_tags` | Collection `crew`; skills, achievements and tags are lists in each row |
| Tables `memes`, `images` | Collection `memes` and the site's uploads (crew faces shrink to 256 px WebP in the browser) |
| Tables `locations`, `location_attributes` | Collection `locations`; the attributes are an object in each row |
| Derived climbs, levels and "new" badges (`store.py`) | The named query `crewstats` and `site/js/model.js` |
| Roles and ownership (`permissions.py`) | kitshn Wires: `use` adds rows, the author edits its own rows, `control` is the admin |
| Google sign-in (`auth.py`) | Cloudflare Access in front of the site |
| `/get-meta` (`utils/metadata_parser.py`) | Hook `meta` to the Worker's `/get-meta` |
| `routes/notifications.py` | Hooks `push`, `notify` and `broadcast` to the Worker; devices live in the Worker's KV namespace `PUSH_DEVICES` |
| Daily metadata refresh (`utils/background_tasks.py`) | **Refresh now** on the Admin page |

Each Worker route is a hook of the site. kitshn calls the Worker with the Worker card's own Access token and puts the caller in the body. So the Worker never trusts the page for who did what, and no page talks to the Worker directly.

Pages report an event with the queued hook `notify` after they add a row. A `site.submitted` subscription cannot do this: a subscription runs an op or a machine command, and no op calls a Worker. An `http` Action cannot call a host of kitshn's own zone either.

The Worker fetches only the Google Photos hosts that `utils/metadata_parser.py` allows. It also refuses private, loopback and link-local addresses, credentials, ports and plain http. It checks each redirect hop before it follows it.

## Set it up

The first deploy of each card needs the owner's approval. The demo cards deploy only from `main`.

1. Merge the pull request. The workflow `kitshn` deploys `app` as before, and asks the owner to create `demoapi` and `demo`.
2. Open each `/ask` link from the workflow log and approve it. Keep the Room Private and add no Wire for `everyone`.
3. Make a VAPID key pair for the demo, and put its private key on the Worker card. Do not reuse the keys of `app`: its devices subscribed with them. Run this from the repo root, and replace `<demoapi card id>` with the id that the map shows for `climbing-demo-api`. The script writes `keys/` into the current folder, so the commands run it in an empty temporary folder.

   ```sh
   repo="$PWD"; cd "$(mktemp -d)"
   uv run --project "$repo" "$repo/scripts/generate_vapid_keys.py" > /dev/null
   base64 < keys/private_key.pem | tr -d '\n' | kitshn vault set <demoapi card id> VAPID_PRIVATE_KEY_B64
   cd "$repo"
   ```

4. Redeploy the Worker so that it gets the key: `kitshn redeploy <demoapi card id>`.

5. Set `DEMO_API_CARD` in `kitshn.recipe.ts` to the same card id, and merge that change. The next deploy adds the hooks to the site.

Until step 5, the demo works without album previews and without push.

## Load the club's data

1. Copy the production database to your computer. The export opens it read-only.
2. Write the export folder:

   ```sh
   uv run scripts/demo_export.py --db climbing.duckdb --out demo-export
   ```

3. Open the demo's **Admin** page, and pick the folder `demo-export` under **Import from the club database**.

The import adds only rows that the site does not hold yet, so a second run adds nothing. Users, push devices, API tokens and preferences stay behind.

## Work on it

```sh
cd demo
npm ci
npm test            # the Worker in workerd, and the page model in Node
npm run typecheck
```

Run the site with local data:

```sh
sh demo/build-site.sh
kitshn try --app demo --port 8790
```

`kitshn try` builds nothing, so run `demo/build-site.sh` again after each change. It also prints hook calls instead of sending them, so album previews and push need the deployed Worker. `kitshn try` cannot run the Worker: it passes the TypeScript entry to workerd as it is. The tests run the Worker in workerd instead.
