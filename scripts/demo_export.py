"""Export the club's DuckDB into a folder that the demo Active Site imports (demo/README.md).

Opens the database read-only, so it is safe to point at a copy of production data:

    uv run scripts/demo_export.py --db /path/to/climbing.duckdb --out demo-export

The folder holds export.json and images/: crew faces and memes as files. The admin page of the demo site
(Import) reads the folder in the browser, uploads the images and adds the rows. Users, push devices, API tokens and
preferences stay behind: the demo gets its people from kitshn and its push devices from the demo Worker.
"""

import argparse
import hashlib
import json
from datetime import date, datetime
from pathlib import Path
from typing import Any, Optional

import duckdb

EXPORT_VERSION = 1
EXTENSIONS = {"image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif"}


def _iso(value: Any) -> Optional[str]:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def _json_list(value: Any) -> list:
    if value is None:
        return []
    return json.loads(value) if isinstance(value, str) else list(value)


def _rows(con: duckdb.DuckDBPyConnection, sql: str, params: Optional[list] = None) -> list[dict]:
    cursor = con.execute(sql, params or [])
    names = [column[0] for column in cursor.description]
    return [dict(zip(names, row)) for row in cursor.fetchall()]


def _write_image(out: Path, kind: str, key: str, data: bytes, content_type: Optional[str]) -> str:
    """Writes one image under images/<kind>/ and returns its path relative to the export folder."""
    extension = EXTENSIONS.get(content_type or "", "bin")
    name = f"{hashlib.sha256(key.encode()).hexdigest()[:24]}.{extension}"
    path = out / "images" / kind / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return f"images/{kind}/{name}"


def export(db_path: Path, out: Path) -> dict:
    """Reads every club table that the demo has a collection for and writes the export folder."""
    out.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(db_path), read_only=True)
    try:
        crew_by_album: dict[str, list[str]] = {}
        for row in _rows(con, "SELECT album_url, climber FROM album_crew ORDER BY album_url, climber"):
            crew_by_album.setdefault(row["album_url"], []).append(row["climber"])
        albums = [
            {
                "url": row["url"],
                "title": row["title"],
                "description": row["description"],
                "date": row["date_text"],
                "dateIso": _iso(row["climb_date"]),
                "imageUrl": row["image_url"],
                "location": row["location"] or None,
                "crew": crew_by_album.get(row["url"], []),
                "createdAt": _iso(row["created_at"]),
            }
            for row in _rows(con, "SELECT * FROM albums ORDER BY created_at")
        ]

        def items(table: str, column: str) -> dict[str, list[dict]]:
            grouped: dict[str, list[dict]] = {}
            sql = f"SELECT climber, {column} AS name, learned_in FROM {table} ORDER BY added_at, {column}"
            for row in _rows(con, sql):
                grouped.setdefault(row["climber"], []).append({"name": row["name"], "learnedIn": row["learned_in"]})
            return grouped

        skills = items("climber_skills", "skill")
        achievements = items("climber_achievements", "achievement")
        tags: dict[str, list[str]] = {}
        for row in _rows(con, "SELECT climber, tag FROM climber_tags ORDER BY tag"):
            tags.setdefault(row["climber"], []).append(row["tag"])
        faces = {
            row["identifier"].removesuffix("/face"): row
            for row in _rows(con, "SELECT identifier, data, content_type FROM images WHERE kind = 'climber'")
        }
        crew = []
        for row in _rows(con, "SELECT * FROM climbers ORDER BY created_at, name"):
            name = row["name"]
            face = faces.get(name)
            crew.append(
                {
                    "name": name,
                    "homeLocations": _json_list(row["home_locations"]),
                    "skills": skills.get(name, []),
                    "achievements": achievements.get(name, []),
                    "tags": tags.get(name, []),
                    "image": _write_image(out, "climber", name, bytes(face["data"]), face["content_type"]) if face else None,
                    "createdAt": _iso(row["created_at"]),
                }
            )
        meme_images = {
            row["identifier"]: row
            for row in _rows(con, "SELECT identifier, data, content_type FROM images WHERE kind = 'meme'")
        }
        memes = []
        for row in _rows(con, "SELECT id, created_at FROM memes ORDER BY created_at"):
            image = meme_images.get(row["id"])
            if image is None:
                continue  # a meme row without its image shows nothing in the club app either
            memes.append(
                {
                    "id": row["id"],
                    "image": _write_image(out, "meme", row["id"], bytes(image["data"]), image["content_type"]),
                    "createdAt": _iso(row["created_at"]),
                }
            )
        attributes: dict[str, dict[str, str]] = {}
        for row in _rows(con, "SELECT location, key, value FROM location_attributes ORDER BY key"):
            attributes.setdefault(row["location"], {})[row["key"]] = row["value"]
        locations = [
            {
                "name": row["name"],
                "description": row["description"],
                "approach": row["approach"],
                "latitude": row["latitude"],
                "longitude": row["longitude"],
                "attributes": attributes.get(row["name"], {}),
            }
            for row in _rows(con, "SELECT * FROM locations ORDER BY name")
        ]
    finally:
        con.close()
    exported = {
        "version": EXPORT_VERSION,
        "exportedAt": datetime.now().isoformat(timespec="seconds"),
        "albums": albums,
        "crew": crew,
        "memes": memes,
        "locations": locations,
    }
    (out / "export.json").write_text(json.dumps(exported, ensure_ascii=False, indent=1))
    return exported


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--db", type=Path, required=True, help="the DuckDB file, opened read-only")
    parser.add_argument("--out", type=Path, required=True, help="the export folder to write")
    args = parser.parse_args()
    if not args.db.is_file():
        parser.error(f"{args.db} is no file")
    exported = export(args.db, args.out)
    counts = ", ".join(f"{len(exported[key])} {key}" for key in ("albums", "crew", "memes", "locations"))
    print(f"Wrote {args.out / 'export.json'}: {counts}")


if __name__ == "__main__":
    main()
