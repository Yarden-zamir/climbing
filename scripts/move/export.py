"""Write the whole club from a copy of its DuckDB file, in the format of the operation `site.import` of kitshn.

    uv run scripts/move/export.py --db climbing.duckdb --members members.json --out move

`members.json` maps an old account to the id of a kitshn Member: {"<old user id>": "<principal id>"}.
Things of an account without a Member belong to nobody afterwards: only administrators can change them.

The folder `move` gets three things. All of it is private data of the club, so it stays out of the repository.
  snapshot.json   the rows and the preferences, for `site.import`
  pictures.json   every picture with the row that shows it, for upload-pictures.mjs, and pictures/ with the files
  report.json     counts for each kind of thing, and what needs a look: everything that the new app would not show is in it

It needs Node 24 or later, to read the rows with the code of the new app (check-rows.ts).
"""

import argparse
import hashlib
import io
import json
import math
import subprocess
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import duckdb
from PIL import Image, ImageOps

EXTENSIONS = {"WEBP": "webp", "PNG": "png", "JPEG": "jpg", "GIF": "gif"}
CONTENT_TYPES = {"webp": "image/webp", "png": "image/png", "jpg": "image/jpeg", "gif": "image/gif"}
UPLOAD_LIMIT = 10_000_000  # club/site.recipe.ts
IMPORT_LIMIT = 16 * 1024 * 1024  # site.import
GPS = 0x8825  # the part of the EXIF data with the place of a photo
CHECK = Path(__file__).with_name("check-rows.ts")


def row_id(kind: str, key: str) -> str:
    """The same thing gets the same id in every export, so a second import replaces the first one."""
    return f"{kind}-{hashlib.sha256(key.encode()).hexdigest()[:24]}"


def parsed(value: Any) -> Any:
    return json.loads(value) if isinstance(value, str) else value


def crew_sort(value: dict) -> dict:
    """The old app wrote 1 for up and -1 for down, and showed new climbers first whatever the direction said."""
    key = value.get("sortKey") or "new"
    return {"sortKey": key, "sortDir": "asc" if value.get("sortDir") == 1 and key != "new" else "desc"}


def coordinate(value: Any) -> Any:
    """The number, also when it was stored as text. What is no number stays as it is, and the report names it."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return value
    return number if math.isfinite(number) else str(value)


class Export:
    def __init__(self, con: duckdb.DuckDBPyConnection, members: dict[str, str], timezone: ZoneInfo, copied_at: int):
        """`copied_at`, in milliseconds, is the date of what the old server stored without one."""
        self.con = con
        self.copied_at = copied_at
        self.members = members
        self.timezone = timezone
        self.rows: list[dict] = []
        self.kv: list[dict] = []
        self.pictures: list[dict] = []
        self.files: dict[str, bytes] = {}
        self.report: dict[str, Any] = {
            "several owners": [], "no owner": [], "first owner without a Member": [], "accounts without a Member": [],
            "pictures without a row": [], "rows without a picture": [], "names without a row": [],
            "names with a comma": [], "preferences that the app does not have": [], "pictures that say where they were taken": [],
        }
        # The order in which the owners were stored. The table has no column for it.
        self.owners: dict[tuple[str, str], list[str]] = defaultdict(list)
        for kind, thing, account in con.execute(
            "SELECT resource_type, resource_id, user_id FROM ownership ORDER BY rowid"
        ).fetchall():
            self.owners[kind, thing].append(account)

    def query(self, sql: str) -> list[dict]:
        cursor = self.con.execute(sql)
        names = [column[0] for column in cursor.description]
        return [dict(zip(names, values)) for values in cursor.fetchall()]

    def millis(self, moment: datetime) -> int:
        """The old server stored its local time without a time zone."""
        return round(moment.replace(tzinfo=self.timezone).timestamp() * 1000)

    def owner(self, kind: str, thing: str, creator: str | None = None) -> str | None:
        owners = [creator] if creator else []
        owners += [account for account in self.owners.get((kind, thing), []) if account != creator]
        label = f"{kind}: {thing}"
        if len(owners) > 1:
            self.report["several owners"].append(label)
        if not owners:
            self.report["no owner"].append(label)
        elif owners[0] not in self.members:
            self.report["first owner without a Member"].append(label)
        return self.members.get(owners[0]) if owners else None

    def add(self, collection: str, id: str, data: dict, created_by: str | None, row: dict | None = None) -> None:
        created = self.millis(row["created_at"]) if row else self.copied_at
        updated = self.millis(row["updated_at"]) if row and row.get("updated_at") else created
        self.rows.append({"collection": collection, "id": id, "data": data, "version": 1, "createdBy": created_by,
                          "createdAt": created, "updatedAt": max(created, updated)})

    def check_name(self, kind: str, name: str) -> None:
        """Shared links separate names with commas, so such a link does not find it. The app asks for another name."""
        if "," in name:
            self.report["names with a comma"].append(f"{kind}: {name}")

    def picture(self, data: bytes, collection: str, id: str, field: str) -> None:
        name = hashlib.sha256(data).hexdigest()[:24]
        with Image.open(io.BytesIO(data)) as image:
            extension = EXTENSIONS[image.format]
            width, height = ImageOps.exif_transpose(image).size
            if image.getexif().get_ifd(GPS):
                self.report["pictures that say where they were taken"].append(f"{collection}: {id}")
        if len(data) > UPLOAD_LIMIT:
            raise SystemExit(f"A picture of {collection}/{id} has {len(data)} bytes. The site takes {UPLOAD_LIMIT}.")
        file = f"pictures/{name}.{extension}"
        self.files[file] = data
        self.pictures.append({"file": file, "contentType": CONTENT_TYPES[extension], "width": width, "height": height,
                              "collection": collection, "id": id, "field": field})

    def images(self, kind: str) -> dict[str, bytes]:
        """In the order of their names. Only `climber` and `meme` pictures belong to things that move."""
        return {row["identifier"]: bytes(row["data"]) for row in
                self.query(f"SELECT identifier, data FROM images WHERE kind = '{kind}' ORDER BY identifier")}

    # ------------------------------------------------------------------ the kinds of things

    def crew(self) -> None:
        def learned(table: str, column: str) -> dict[str, list[dict]]:
            items = defaultdict(list)
            for row in self.query(f"SELECT climber, {column} AS name, learned_in FROM {table} ORDER BY added_at, name"):
                album = {"album": row_id("album", row["learned_in"])} if row["learned_in"] else {}
                items[row["climber"]].append({"name": row["name"], **album})
            return items

        skills, achievements = learned("climber_skills", "skill"), learned("climber_achievements", "achievement")
        tags = defaultdict(list)
        for row in self.query("SELECT climber, tag FROM climber_tags ORDER BY tag"):
            tags[row["climber"]].append(row["tag"])
        faces = {name.removesuffix("/face"): data for name, data in self.images("climber").items()}
        for row in self.query("SELECT * FROM climbers ORDER BY name"):
            name, id = row["name"], row_id("climber", row["name"])
            self.check_name("crew_member", name)
            self.add("crew", id, {
                "name": name, "homes": [home for home in parsed(row["home_locations"]) or [] if home],
                "skills": skills[name], "achievements": achievements[name], "tags": tags[name], "face": None,
            }, self.owner("crew_member", name), row)
            if name in faces:
                self.picture(faces.pop(name), "crew", id, "face")
            else:
                self.report["rows without a picture"].append(f"crew_member: {name}")
        self.report["pictures without a row"] += [f"crew_member: {name}" for name in faces]

    def albums(self) -> None:
        known = {(row["kind"], row["name"]) for row in self.query(
            "SELECT 'climber' AS kind, name FROM climbers UNION ALL SELECT 'location', name FROM locations")}
        crew = defaultdict(list)
        for row in self.query("SELECT album_url, climber FROM album_crew ORDER BY climber"):
            if ("climber", row["climber"]) in known:
                crew[row["album_url"]].append(row_id("climber", row["climber"]))
            else:
                self.report["names without a row"].append(f"climber: {row['climber']}")
        for row in self.query("SELECT * FROM albums ORDER BY created_at, url"):
            place = row["location"] or None
            if place and ("location", place) not in known:
                self.report["names without a row"].append(f"location: {place}")
            climbed: date | None = row["climb_date"]
            self.add("albums", row_id("album", row["url"]), {
                "url": row["url"], "title": row["title"], "description": row["description"], "date": row["date_text"],
                "day": climbed.isoformat() if climbed else "", "cover": row["image_url"],
                "location": row_id("location", place) if place else None, "crew": crew[row["url"]],
            }, self.owner("album", row["url"]), row)

    def locations(self) -> None:
        attributes = defaultdict(list)
        for row in self.query("SELECT location, key, value FROM location_attributes ORDER BY key"):
            attributes[row["location"]].append({"key": row["key"], "value": row["value"]})
        for row in self.query("SELECT * FROM locations ORDER BY name"):
            # The first marker is where the place is. The old app marked that one as `primary`.
            markers = sorted(parsed(row["custom_markers"]) or [], key=lambda marker: not marker.get("primary"))
            markers = [{"emoji": marker.get("emoji") or "📍", "label": marker.get("label") or "",
                        "lat": coordinate(marker.get("lat")), "lng": coordinate(marker.get("lng"))} for marker in markers]
            self.check_name("location", row["name"])
            on_map = any(isinstance(marker["lat"], float) and isinstance(marker["lng"], float) for marker in markers)
            if not on_map and row["latitude"] is not None and row["longitude"] is not None:
                markers = [*markers, {"emoji": "🅿️", "label": "Parking", "lat": row["latitude"], "lng": row["longitude"]}]
            self.add("locations", row_id("location", row["name"]), {
                "name": row["name"], "description": row["description"], "approach": row["approach"], "markers": markers,
                "attributes": attributes[row["name"]],
            }, self.owner("location", row["name"]), row)

    def memes(self) -> None:
        images = self.images("meme")
        for row in self.query("SELECT * FROM memes ORDER BY created_at, id"):
            key, id = row["id"], row_id("meme", row["id"])
            self.add("memes", id, {"pictures": []}, self.owner("meme", key, row["creator_id"]), row)
            # The first picture has the id of the meme. More of them add something to it, such as `<id>/2`.
            own = [name for name in images if name == key or (name.startswith(key) and not name[len(key)].isalnum())]
            for name in own:
                self.picture(images.pop(name), "memes", id, "pictures")
            if not own:
                self.report["rows without a picture"].append(f"meme: {key}")
        self.report["pictures without a row"] += [f"meme: {name}" for name in images]

    def catalog(self) -> None:
        for kind, table in {"skill": "skills", "achievement": "achievements", "attribute": "attribute_keys"}.items():
            for row in self.query(f"SELECT name FROM {table} ORDER BY name"):
                self.add("catalog", row_id(kind, row["name"]), {"kind": kind, "name": row["name"]}, None)

    def preferences(self) -> None:
        """The new app has one preference: the order of the crew."""
        for row in self.query("SELECT user_id, key, value FROM user_preferences ORDER BY user_id, key"):
            member = self.members.get(row["user_id"])
            if row["key"] != "crew_sort":
                self.report["preferences that the app does not have"].append(f"{row['user_id']}: {row['key']}")
            elif member:
                self.kv.append({"scope": f"p:{member}", "key": "crew_sort", "value": crew_sort(parsed(row["value"])),
                                "version": 1, "updatedAt": self.copied_at, "updatedBy": member})

    def run(self) -> dict:
        for part in (self.crew, self.albums, self.locations, self.memes, self.catalog, self.preferences):
            part()
        accounts = [row["id"] for row in self.query("SELECT id FROM users ORDER BY id")]
        self.report["accounts without a Member"] = [account for account in accounts if account not in self.members]
        counts: dict[str, int] = defaultdict(int)
        for row in self.rows:
            counts[row["collection"]] += 1
        for picture in self.pictures:
            counts[f"pictures of {picture['collection']}"] += 1
        counts["preferences"] = len(self.kv)
        counts["things that belong to a Member"] = sum(row["createdBy"] is not None for row in self.rows)
        return {"counts": dict(counts), "to check": {what: things for what, things in self.report.items() if things}}


def export(db: Path, members: dict[str, str], out: Path, timezone: ZoneInfo) -> dict:
    con = duckdb.connect(str(db), read_only=True)
    try:
        club = Export(con, members, timezone, copied_at=round(db.stat().st_mtime * 1000))
        report = club.run()
    finally:
        con.close()
    snapshot = json.dumps({"version": 1, "kv": club.kv, "rows": club.rows}, ensure_ascii=False)
    if len(snapshot.encode()) > IMPORT_LIMIT:
        raise SystemExit("The rows are larger than the 16 MiB that site.import takes.")
    (out / "pictures").mkdir(parents=True, exist_ok=True)
    for file, data in club.files.items():
        (out / file).write_bytes(data)
    (out / "snapshot.json").write_text(snapshot)
    checked = subprocess.run(["node", str(CHECK), str(out / "snapshot.json")], stdout=subprocess.PIPE, text=True, check=True)
    report["to check"] |= {what: things for what, things in json.loads(checked.stdout).items() if things}
    (out / "pictures.json").write_text(json.dumps(club.pictures, indent=1))
    (out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--db", type=Path, required=True, help="a copy of the DuckDB file, opened read-only")
    parser.add_argument("--members", type=Path, required=True, help="the map from old account to kitshn Member")
    parser.add_argument("--out", type=Path, required=True, help="the folder to write, outside of the repository")
    parser.add_argument("--timezone", type=ZoneInfo, default=ZoneInfo("UTC"), help="of the old server (default: UTC)")
    args = parser.parse_args()
    report = export(args.db, json.loads(args.members.read_text()), args.out, args.timezone)
    # Only numbers: the names of people and places stay in the file.
    for what, count in report["counts"].items():
        print(f"{count:6}  {what}")
    for what, things in report["to check"].items():
        print(f"{len(things):6}  {what} (names in {args.out / 'report.json'})")


if __name__ == "__main__":
    main()
