# Move the club from the old server

These scripts take the data out of the DuckDB file of the old server and put it into the new site. They only read the old file. A second run gives the same ids, so you can repeat every step.

You need Node 24 or later and [uv](https://docs.astral.sh/uv/). The export reads its rows with the code of the new app.

Everything that they write is private data of the club. Keep it outside of the repository and delete it at the end.

## Rehearse it with a made-up club

```sh
npm ci --prefix club && npm run --prefix club build
npm --prefix club exec playwright install chromium-headless-shell
node scripts/move/rehearse.ts
```

This goes through all of the steps below on your computer and checks that every row and every picture arrived. Add `--stay` to look at the result. CI runs it on every pull request.

## Move the real club

1. **Stop changes on the old server.** Whatever somebody adds after the copy gets lost.
2. **Copy the database file** to your computer, for example the snapshot that the admin page downloads. Never open the file that the server still writes.
3. **Map the accounts.** Write `members.json`, from the id of each old account to the id of the kitshn Member:

   ```json
   { "<old user id>": "<principal id>" }
   ```

   A thing of an account that is missing here belongs to nobody afterwards. Only administrators can change it.

4. **Export.**

   ```sh
   uv run scripts/move/export.py --db climbing.duckdb --members members.json --out ~/move
   ```

   It prints only numbers. Read `~/move/report.json`: it has the counts of each kind of thing, and the names of what needs a look:

   | In the report | What happens to it |
   | --- | --- |
   | `rows that the app does not show`, `parts that the app does not show` | It moves, but nobody sees it, for example an album whose link is no link of Google Photos. Correct it in the copy of the database and export again. |
   | `several owners` | The first owner keeps it. |
   | `no owner`, `first owner without a Member`, `accounts without a Member` | Only administrators can change it. |
   | `names without a row` | An album names a climber or a place that does not exist. The album moves without that name. |
   | `rows without a picture`, `pictures without a row` | The row moves without a picture. A picture that belongs to no row stays behind. |
   | `pictures that say where they were taken` | The file moves unchanged, with the place in it. |
   | `names with a comma` | A shared link to it does not find it. Give it another name in the app. |
   | `preferences that the app does not have` | They stay behind. |

   The old server stored its dates without a time zone. The export takes them as UTC, the time of the container. Use `--timezone` if the server ran in another one.

5. **Import the rows.** This replaces all rows and preferences of the site.

   ```sh
   jq --arg card <card id> '{cardId: $card, snapshot: .}' ~/move/snapshot.json > ~/move/import.json
   kitshn op site.import --input ~/move/import.json
   ```

6. **Upload the pictures.** kitshn cannot import files yet, so they go in through a browser in which you are signed in as an administrator.

   ```sh
   npm --prefix club exec playwright install chromium
   node scripts/move/upload-pictures.mjs https://<address of the site> ~/move
   ```

   A window opens. Sign in there, and the script goes on by itself. If it stops, run it again: it skips what is there already.

   **After another import, run it again.** The import empties the pictures of the rows, so all of them go in again. The script first deletes the files of the run before. It knows them from `~/move/uploads.txt`, so keep the folder until the move is done. The site refuses to delete a file that a row shows.

   **Each picture belongs to the administrator who uploads it**, and not to the person who added the climber or the meme. When that person deletes the meme later, the file stays until an administrator deletes it.

7. **Compare.** Hold the numbers of `report.json` against **Admin Panel → Dashboard**. Look at some climbers, albums, places and memes, also as a guest.
8. **Delete** `~/move`, the copy of the database and `members.json`. The folder also holds the browser session of an administrator.
