# Public club demo

The public demo uses the club frontend and a separate Kitshn Active Site. The production Compose app keeps its DuckDB, Google OAuth, keys and devices.

| App or address | Purpose | Access |
| --- | --- | --- |
| `clubdemo` at `climbing-club-demo` | Public pages, member data and join requests | Give `everyone` only `view` |
| `demoapi` at `climbing-demo-api` | Google Photos metadata and Web Push | Keep the Worker private |
| Previous site at `climbing-demo` | Private imports, uploads and browser sessions | Keep private. Never reuse its card or hostname for the public demo |

## First deploy

1. Approve a **new** card for `clubdemo`. Check the Room and inherited Wires. Grant `everyone` only `view`.
2. Keep the Worker and its VAPID key private. The new site needs hooks to the existing Worker card. Only the hook service and trusted administrators need direct access.
3. Check the public site in a signed-out browser. Verify the sample crew, albums, map and memes. Check that the old site still requires Access.
4. Test sign-in with a member. Check one test upload and a push opt-in from an installed PWA. Remove the test upload and subscription afterward.

Do not import a database. The build generates the artwork in `art.mjs` for the fictional rows in `shim/sample.js`. No visit creates rows, records a name, or creates an empty preferences key. The public build excludes the club photo folder and import tool.

## Join and sign in

- Choose **Join the demo** and submit the email to use for sign-in. Only people with `control` can list or delete requests. The address is unverified.
- In **Admin Panel → Dashboard → Join requests**, review the address. In Kitshn, add or select the intended Member and grant `use` on the new site only. Remove the request after the decision. Removal only clears the inbox. Revoke membership on the map.
- Choose **Sign in** with the approved address. Cloudflare Access checks the identity. The site returns to the same local path, query and fragment. A blocked form reopens after approval. A signed-in reader can use **Check access** on the crew page.
- Sign out through the profile menu. The demo clears its cached profile and pending action and unsubscribes this browser from notifications.

The public request collection permits anonymous creates. It does not send email or grant access. Monitor the inbox for spam. The first 50 open requests appear in the dashboard. Removal loads the next one.

## Data and limits

The public pages show read-only examples. Approved members see those examples and each other’s demo posts. Use only test data. Sample map points are fictional.

The site enforces member reads on the crew, album, meme, location and catalog collections and on uploads. Authors and administrators can change saved rows. Only administrators edit the catalog. Preferences use personal KV. Shared state and live presence stay off so visitors cannot read member activity. The browser refreshes lists on new reads after a short cache period.

`build-site.mjs` builds the clean paths of `main.py` and adapts the copied sign-in and notification controls. `shim.js` and `shim/api.js` translate the club routes and image URLs. The demo has no API tokens. Roles and access grants belong to the Kitshn map. The admin user list includes the current account and row authors only.

The Worker reads Google Photos metadata through the `meta` hook. Its push hooks use a separate device key prefix for each site. The private site retains its original prefix. Devices belong to the subscribing principal. The service worker handles pushes and does not cache pages or API responses.

## Local checks

```sh
npm ci --prefix demo
npm --prefix demo test
npm --prefix demo run typecheck
sh demo/build-site.sh
kitshn check
KITSHN_TRY_AS=anonymous kitshn try --app clubdemo --port 8790 --no-build
```

Set `KITSHN_TRY_AS` to `view`, `use` or `owner` to test each role. Local previews have separate temporary stores. Access, hooks and actual push delivery require the deployed service. The Worker tests use local workerd fixtures.
