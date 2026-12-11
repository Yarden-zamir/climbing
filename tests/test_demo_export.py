"""The DuckDB export of the demo Active Site (scripts/demo_export.py) reads the real schema and never writes the database."""

import json
from pathlib import Path

import duckdb

from scripts.demo_export import export

ROOT = Path(__file__).resolve().parent.parent


def _database(path: Path) -> None:
    con = duckdb.connect(str(path))
    con.execute((ROOT / "schema.sql").read_text())
    con.execute(
        "INSERT INTO albums (url, title, description, date_text, climb_date, image_url, location) VALUES "
        "('https://photos.app.goo.gl/a', 'Crag day', 'Sun', 'Sep 27, 2025', DATE '2025-09-27', 'https://lh3.googleusercontent.com/pw/a=s0', 'Ein Prat')"
    )
    con.execute("INSERT INTO album_crew VALUES ('https://photos.app.goo.gl/a', 'Bo'), ('https://photos.app.goo.gl/a', 'Ari')")
    con.execute("""INSERT INTO climbers (name, home_locations) VALUES ('Ari', '["Tel Aviv"]'), ('Bo', '[]')""")
    con.execute("INSERT INTO climber_skills (climber, skill, learned_in) VALUES ('Ari', 'Lead', 'https://photos.app.goo.gl/a')")
    con.execute("INSERT INTO climber_achievements (climber, achievement) VALUES ('Bo', 'First 6a')")
    con.execute("INSERT INTO climber_tags VALUES ('Ari', 'coach')")
    con.execute("INSERT INTO images (kind, identifier, data, content_type) VALUES ('climber', 'Ari/face', 'face'::BLOB, 'image/webp')")
    con.execute("INSERT INTO memes (id, creator_id) VALUES ('m1', 'u1'), ('m-lost', 'u1')")
    con.execute("INSERT INTO images (kind, identifier, data, content_type) VALUES ('meme', 'm1', 'meme'::BLOB, 'image/png')")
    con.execute("INSERT INTO locations (name, description, latitude, longitude) VALUES ('Ein Prat', 'Desert crag', 31.8, 35.3)")
    con.execute("INSERT INTO location_attributes VALUES ('Ein Prat', 'rock', 'limestone')")
    con.close()


def test_export_writes_rows_and_images(tmp_path: Path) -> None:
    db = tmp_path / "club.duckdb"
    _database(db)
    before = db.read_bytes()
    out = tmp_path / "export"

    exported = export(db, out)

    assert db.read_bytes() == before
    assert json.loads((out / "export.json").read_text()) == exported
    assert exported["version"] == 1
    [album] = exported["albums"]
    assert album | {"createdAt": None} == {
        "url": "https://photos.app.goo.gl/a",
        "title": "Crag day",
        "description": "Sun",
        "date": "Sep 27, 2025",
        "dateIso": "2025-09-27",
        "imageUrl": "https://lh3.googleusercontent.com/pw/a=s0",
        "location": "Ein Prat",
        "crew": ["Ari", "Bo"],
        "createdAt": None,
    }
    crew = {person["name"]: person for person in exported["crew"]}
    assert crew["Ari"]["homeLocations"] == ["Tel Aviv"]
    assert crew["Ari"]["skills"] == [{"name": "Lead", "learnedIn": "https://photos.app.goo.gl/a"}]
    assert crew["Ari"]["tags"] == ["coach"]
    assert crew["Bo"]["achievements"] == [{"name": "First 6a", "learnedIn": None}]
    assert crew["Bo"]["image"] is None
    assert (out / crew["Ari"]["image"]).read_bytes() == b"face"
    assert crew["Ari"]["image"].endswith(".webp")
    # A meme row without its image is left out, as the club app shows nothing for it.
    [meme] = exported["memes"]
    assert meme["id"] == "m1" and (out / meme["image"]).read_bytes() == b"meme"
    assert exported["locations"] == [
        {
            "name": "Ein Prat",
            "description": "Desert crag",
            "approach": "",
            "latitude": 31.8,
            "longitude": 35.3,
            "attributes": {"rock": "limestone"},
        }
    ]

