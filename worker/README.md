# The Worker of the club

An Active Site cannot fetch the page of a Google Photos album and cannot send Web Push. This Worker does these two things and nothing else. It is private: only the hooks of the sites reach it, and kitshn puts the name of the caller into each request.

| Hook of the site | Route | Who | What |
| --- | --- | --- | --- |
| `meta` | `/get-meta` | members | Reads the title, text, date and cover of a shared album |
| `push` | `/push` | members | Gives the public key, keeps the devices of a member, and gives the text of a notification |
| `notify` | `/push/send` | members | Tells the devices about a new album, climber or meme |
| `broadcast` | `/push/broadcast` | administrators | Sends an announcement |

The [recipe of the club](../club/site.recipe.ts) sets the hooks. The Worker keeps the devices of each site apart in the KV namespace `PUSH_DEVICES`.

- **The key** `VAPID_PRIVATE_KEY_B64` is a secret of the Worker card. `scripts/generate_vapid_keys.py` makes one. With another key, every device has to subscribe again.
- **A push message carries only a random number.** The Worker keeps the text for up to 24 hours. The service worker asks for it through the `push` hook, so somebody whose membership ended gets no text.
- **Only Google Photos.** [ssrf.ts](src/ssrf.ts) refuses every other address, also after a redirect.
- **2,048 characters** is the longest answer that a hook passes on. The Worker shortens a long title and refuses the rest, so the page never gets half of a link.

The card keeps its first id and its address from the time of the demo: `app-climbing-999493699-demoapi-prod` and `climbing-demo-api`. Both sites name the id, and the key and the devices live on the card.

```sh
cd worker
npm ci
npm run typecheck
npm test
```
