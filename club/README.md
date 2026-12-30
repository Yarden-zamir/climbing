# The club

The app of the climbing club: one [Active Site](https://github.com/Yarden-zamir/kitshn/blob/main/docs/user/active-sites.md) of kitshn. The browser runs the whole app. kitshn stores the data and checks every request, so there is no server of our own. A small [Worker](../worker/README.md) reads Google Photos and sends the notifications.

## Run it

You need Node 24 or later.

```sh
npm ci --prefix club
npm run --prefix club build
npm run --prefix club sample
```

The last command starts the club with made-up climbers, albums and places, and prints its address. You are an administrator there. `npm run --prefix club sample use` makes you a member, and `anonymous` a guest. Nothing leaves your computer except requests for map tiles and place names to OpenStreetMap. The hooks to the Worker need the real site, so a new album cannot read its Google Photos page here.

To see each change at once, run the app from its source:

```sh
npm run --prefix club dev                                                        # http://127.0.0.1:5173, in one terminal
KITSHN_TRY_AS=use club/node_modules/.bin/kitshn try --app club --port 8790 --upstream http://127.0.0.1:5173
```

Open port 8790. `KITSHN_TRY_AS` says who you are: `anonymous`, `view` (signed in, no member), `use` (a member) or `owner` (an administrator). This club starts empty.

## Check it

```sh
cd club
npm run typecheck
npx vitest --project unit      # pure functions, in under a second
npx playwright install chromium-headless-shell   # once
npm run build && npm test      # everything: the rules, the service worker and the pages in a browser
```

[CI](../.github/workflows/check.yml) runs the same on every pull request.

## Find your way

| Where | What |
| --- | --- |
| [site.recipe.ts](site.recipe.ts) | The collections, the uploads, the hooks and **who may do what** |
| [src/site.ts](src/site.ts) | The only module that talks to kitshn (`/_kitshn/`) |
| [src/model/](src/model) | Pure functions: the stored rows, the joined club, levels, dates, places |
| [src/club-data.ts](src/club-data.ts) | The rows in memory, every change to them, and the copy for a start without a connection |
| [src/actions.ts](src/actions.ts) | Changes that need more than one write |
| [src/pages/](src/pages) | One folder for each page |
| [src/ui/](src/ui) | Dialogs, forms, pictures and messages that the pages share. [problem.tsx](src/ui/problem.tsx) shows every error |
| [src/errors.ts](src/errors.ts), [src/pictures.ts](src/pictures.ts), [src/model/dates.ts](src/model/dates.ts) | The one place for errors, pictures and dates |
| [sw/](sw) | The service worker: start without a connection, and notifications |
| [pictures/](pictures) | The diagram of the knowledge page. A [workflow](../.github/workflows/knowledge-snapshot.yml) draws it again every day |

Five rules keep it simple:

1. **The recipe decides about permission.** [access.ts](src/model/access.ts) repeats the rules only to hide a button that kitshn would refuse. A test compares both.
2. **A stored row can hold anything.** A member can write to the site without this app. [rows.ts](src/model/rows.ts) reads every row and drops what has the wrong type.
3. **Things point at each other by id.** A new name is one write. A deleted climber or place disappears from every album by itself.
4. **Nobody overwrites a change that they did not see.** A form keeps the row that it opened with, and saves with the revision of that row. After a refusal, [club-data.ts](src/club-data.ts) reads the rows again.
5. **An open form stays until the person closes it**, also when the session ends or a part of the app does not load.

## Members

| Who | How they get in | What they can do |
| --- | --- | --- |
| Everybody | Opens the address | Read everything |
| Member (`use`) | Signs in with Google or a code by email. Nobody has to let them in | Add things, change and delete their own |
| Administrator (`control`) | The same | Change everything, manage the names of skills and attributes, refresh album covers, send an announcement |

The site has a share with **Anyone who signs in** (`all:signed-in`) at `use` on the kitshn map. To close the club to new people, remove it and share the site with each person instead.

To stop somebody, open **Active Site → Visitors** on the map and choose **Block**. Their things stay, and administrators can change or delete them. A blocked person can come back with another address. kitshn limits how much one visitor writes in a day.

## What to know

- **Everything is public.** Members have to know that before they upload. The [privacy page](src/pages/privacy.tsx) says so.
- **Old phones.** The club had a server of its own until December 2026. The service worker lives at `/sw.js`, like the one of that server, so a phone with the old app gets this one on its next visit. The worker keeps the files of one release before, so an open tab still works after a release. [legacy.ts](src/legacy.ts) removes the old login.
- **Notifications** carry only a random number. The service worker asks the site for the text, and the site gives it only to a member.
- **Unused uploads.** The one who uploaded a file or an administrator can delete it. A picture from the move belongs to the administrator who uploaded it. When its owner deletes the meme, the file stays until an administrator removes it.
