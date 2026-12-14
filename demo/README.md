# Public club demo

The public demo uses the club frontend and a separate Kitshn Active Site. The production Compose app keeps its DuckDB, Google OAuth, keys and devices.

| App or address | Purpose | Access |
| --- | --- | --- |
| `clubdemo` at `climbing-club-demo` | Public pages, member data and join requests | Give `everyone` only `view` |
| `demoapi` at `climbing-demo-api` | Google Photos metadata and Web Push | Keep the Worker private |
| Previous site at `climbing-demo` | Private imports, uploads and browser sessions | Keep private. Never reuse its card or hostname for the public demo |

## First deploy

1. Approve a **new** card for `clubdemo`. Inspect the destination Room and all inherited Wires. Exclude untrusted writers. Grant `everyone` only `view`.
2. Check the actual deployment identity, including the GitHub Actions OIDC leaf. It needs `control` on `clubdemo` and at least `use` for `site.hook` on `app-climbing-999493699-demoapi-prod`. Keep the grant after deployment. Kitshn checks the grantor on each hook delivery.
3. Keep `demoapi` behind Kitshn Access. Only the hook service and trusted operators need direct access. The Worker trusts the hook envelope. Keep its own VAPID key and KV binding. Deploy the Worker before the new site.
4. Before public traffic, apply an edge rate limit to POST requests on the new host at `/_kitshn/data/requests`. Include requests with query strings. Where supported, cap bodies at 1 KiB. Verify a normal request and a rate refusal. See [Request limits](#request-limits).
5. Check all public pages in a signed-out browser. Check that the old site still requires Access. Confirm that the real club has no demo rows or devices.
6. Test the flow below with a synthetic identity. Verify one upload and a notification from an installed PWA. Revoke access and confirm that the next push reveals no content. Remove the test upload, request and subscription.

Do not import a database. The build generates fictional artwork and rows. A visit creates no rows or preference keys. The public build excludes the club photo folder and import tool.

## Join and sign in

1. Choose **Join the demo** or start a form and follow **Sign in**. Submit the email you plan to use. The tab remembers that you sent a request. It cannot check the decision.
2. In **Admin Panel → Dashboard → Join requests**, verify the address with the applicant. Only administrators with `control` can read or delete requests.
3. In Kitshn, select or create the intended Member. Grant full `use` on the new site only. Tell the applicant your decision separately. The demo sends no approval email. Remove the request to clear the inbox.
4. After approval, choose **Sign in with Cloudflare Access** in the same tab. Complete any passkey prompt. Access denies unapproved emails before the demo gets a callback. Use Back if Access refuses you.
5. The demo checks membership and restores the local path, query and fragment. It reopens the blocked form once. It saves no files or form contents.
6. Sign out through the profile menu. The demo clears the profile, request status, pending action and notification flags. It also attempts to unsubscribe the current browser.

To revoke access, remove the grant on the Kitshn map. Removing an inbox entry has no effect on membership. A session that still identifies the person without `use` sees samples and a sign-out link. Kitshn evaluates `author | control` separately from read access. Until the old session ends, the platform still permits author changes to known rows and deletion of owned uploads. End the Access session as well for immediate removal of author rights.

### Request limits

The form validates the email and waits a minute between submissions in a tab. Random row IDs avoid an email lookup. Direct collection writes bypass those browser checks. Kitshn permits anonymous creates on this collection and has no per-collection rate limit, Turnstile or email schema. Its hooks require at least `use`, so they cannot accept guest requests.

Treat requests as unverified input. Monitor the inbox and the SQLite write budget. The dashboard shows 50 rows at a time and can remove invalid entries in that batch. At 10,000 rows new requests fail until an administrator clears space.

## Member data and notifications

The public examples are read-only. Use test data only. Sample map points are fictional. The dashboard, resource lists and export count saved rows only. The admin user list contains the current account and row authors. Manage actual roles in Kitshn.

Crew, albums, memes, locations, the catalog and uploads require `use` to read. Only administrators edit the catalog. Preferences use personal KV at `/_kitshn/kv/me/preferences`. Kitshn also enables shared KV with public reads and member writes. Never put member data there. The demo uses no shared keys, live presence or shared state.

The `meta` hook accepts 30 calls per member per minute and 4 KiB per request. The Worker limits upstream HTML to 2 MB and allows eight seconds for the fetch. Kitshn returns only the first 2,048 characters of a hook reply. The Worker shortens large previews and refuses oversized results instead of returning partial links. The `notify` hook allows 20 events per member per minute. Kitshn also caps each hook at ten times its per-member rate across the site.

The Worker separates devices by site. The old private site keeps its original device prefix and push format. The public site sends only a random receipt. The Worker stores details and recipients in private KV for up to 24 hours. The service worker requests details through the `use`-only push hook. The Worker checks the site, recipient, device and preferences. It uses a public app icon. Announcements support text for all subscribers or selected authors. Device statistics cover this browser only. The demo keeps no delivery history.

A revoked device can still receive opaque receipts until it unsubscribes or the push service retires it. The device cannot fetch new details without a live grant. Offline sessions, expired cookies and KV propagation delays can suppress a notification. Some browsers display a generic background update. Revocation cannot recall text or shared album links already delivered. The service worker caches no private responses.

## Local checks

```sh
npm ci --prefix demo
npm --prefix demo test
npm --prefix demo run typecheck
sh demo/build-site.sh
uv run pytest -q tests/test_demo_browser.py tests/test_club_checks.py
kitshn check
KITSHN_TRY_AS=anonymous kitshn try --app clubdemo --port 8790 --no-build
```

Use `use` or `owner` for member and administrator previews. The synthetic `view` identity models a session without current membership. A new applicant stays anonymous. The local preview has no Access redirects or hook delivery. The browser tests intercept requests and simulate Access. The Worker tests use local workerd fixtures. Verify real Access, passkeys, map tiles, hooks and Web Push separately after deployment.
