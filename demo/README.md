# Serverless demo

The demo runs the club app with no server and no database of its own. It lives on two kitshn cards in the Room Private, so only the owner sees it. The production app (`app` in `kitshn.recipe.ts`, onion-climbers.com) stays as it is and shares nothing with the demo.

| App key | Card | What it does |
| --- | --- | --- |
| `demo` | Active Site at `climbing-demo` | The club app's own pages from `static/`, the rows and the uploads. It replaces DuckDB, the image store and the API routes. |
| `demoapi` | Worker at `climbing-demo-api` | Two jobs that a site cannot do: `/get-meta` (read a Google Photos album page) and Web Push with VAPID keys. |

## The pages

The demo serves the club app's `static/` frontend unchanged, so it looks and behaves as onion-climbers.com: the same pages, animations, modals, Leaflet map, Cropper and emoji picker. `demo/build-site.sh` copies `static/` into `demo/dist`, writes each HTML route of `main.py` at its clean path (`/` and `/crew` are the crew page), and puts `demo/shim.js` first in every `<head>`.

`demo/shim.js` stands in for the FastAPI server in the browser:

- It answers every `fetch` of `/api/*` and `/get-meta` with `demo/shim/api.js`, which reads and writes the Active Site through `/_kitshn/sdk.js` and answers in the JSON shape of each route in `routes/`.
- It turns the image paths of the old server into real URLs before the browser requests them: `/images/climber/<name>/face` and `/images/meme/<id>` become the row's image, `/get-image?url=` becomes the sized Google Photos URL, and `/api/profile-picture/<id>` becomes an initials avatar.
- When someone else changes a row, the live socket tells the page, and the page refreshes its list as it does when the club app's service worker reports a change.

`demo/sw.js` replaces the club app's `sw.js` at `/sw.js`. It keeps the push and notification click handlers and caches nothing, so no cached page or answer outlives a deploy or a sign-out.

`/auth/login` and `/auth/logout` hand over to kitshn's sign-in. The demo has no API tokens and no `/docs`: the token menu explains that.

## How the parts map

| Club app | Demo |
| --- | --- |
| Tables `albums`, `album_crew` | Collection `albums`; the crew is a list of names in each row |
| Tables `climbers`, `climber_skills`, `climber_achievements`, `climber_tags` | Collection `crew`; skills, achievements and tags are lists in each row |
| Tables `memes`, `images` | Collection `memes` and the site's uploads (crew faces shrink to 256 px WebP in the browser) |
| Tables `locations`, `location_attributes` | Collection `locations`; the attributes are an object in each row |
| Derived climbs, levels and "new" badges (`store.py`) | `demo/shim/model.js`, from the rows in the browser |
| Tables `skills`, `achievements`, `attribute_keys` | Every name that a row holds, plus the custom ones in `catalog` of the site's state document |
| Table `users` | `people` of the state document: each member's name, written on a visit |
| Table `user_preferences` | The personal key `preferences` of each member |
| Roles and ownership (`permissions.py`) | kitshn Wires: `use` adds rows (role `user`), the author edits its own rows, `control` is the admin. A reader with only `view` shows as `pending` |
| Google sign-in (`auth.py`) | Cloudflare Access in front of the site; `/api/auth/user` comes from `kitshn.me()` |
| `/get-meta` (`utils/metadata_parser.py`) | Hook `meta` to the Worker's `/get-meta` |
| `routes/notifications.py` | Hooks `push`, `notify` and `broadcast` to the Worker; devices live in the Worker's KV namespace `PUSH_DEVICES` |
| Daily metadata refresh (`utils/background_tasks.py`) | **Refresh Album Metadata** on the Admin page |
| **Export Database** on the Admin page | A JSON file in the format of `scripts/demo_export.py`, without images |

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

3. Open the demo's **Admin** page, and pick the folder `demo-export` on the card **Import from the club database** (`demo/admin-import.js`, which the build adds to the club app's Admin page).

The import adds only rows that the site does not hold yet, so a second run adds nothing. Users, push devices, API tokens and preferences stay behind.

## Work on it

```sh
cd demo
npm ci
npm test            # the Worker in workerd; the API adapter, the model, the shim and the build in Node
npm run typecheck
```

Change the demo in `demo/` only: the pages are `static/` of the club app, so a change there reaches both. When a route of `routes/` changes its JSON, change its answer in `demo/shim/api.js` too.

Run the site with local data:

```sh
sh demo/build-site.sh
kitshn try --app demo --port 8790
```

`kitshn try` builds nothing, so run `demo/build-site.sh` again after each change. It also prints hook calls instead of sending them, so album previews and push need the deployed Worker. `kitshn try` cannot run the Worker: it passes the TypeScript entry to workerd as it is. The tests run the Worker in workerd instead.
