"""Write a DuckDB file with a made-up club, in the format of the old server.

    uv run scripts/move/sample.py --db /tmp/club/climbing.duckdb

The rehearsal of the move (README.md in this folder) and the tests of the export start from this file.
Every person, place, album and picture in it is invented.
"""

import argparse
import colorsys
import io
import json
import os
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

from PIL import Image, ImageDraw

# The container of the old server runs in UTC and stores its local time.
os.environ["TZ"] = "UTC"
time.tzset()
ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT))

from store import SyncStore  # noqa: E402

ADMIN, MEMBER, LEAVER = "google-1001", "google-1002", "google-1003"
ACCOUNTS = {ADMIN: ("mina@example.com", "Mina Vale", "admin"), MEMBER: ("leo@example.com", "Leo Brook", "user"),
            LEAVER: ("old@example.com", "Old Friend", "user")}

PEOPLE = {
    # name: (home, skills, achievements, tags, days in the club)
    "Mina Vale": (["Haifa"], ["Belay", "Lead belay", "Rope coiler"], ["First lead"], ["Founder"], 900),
    "Leo Brook": (["Tel Aviv"], ["Belay", "Climber"], ["First outdoor climb"], [], 600),
    "Ari Fern": (["Haifa"], ["Belay"], [], [], 500),
    "Jules Moss": ([], ["Climber"], [], [], 400),
    "Rae Park": (["Jerusalem"], [], ["First outdoor climb"], [], 300),
    "Nico Lake": (["Tel Aviv"], ["Belay", "Lead belay"], [], [], 200),
    "Ivy Stone": (["Haifa"], [], [], [], 4),
}

PLACES = {
    # name: (description, approach, latitude, longitude, attributes)
    "Sunset Ridge": ("A west-facing wall above the valley.", "Follow the ridge trail for ten minutes.", 32.741, 35.071,
                     {"Shade": "Morning", "Kids": ""}),
    "Juniper Cove": ("Short routes above the water.", "Walk past the old jetty.", 32.602, 34.921, {"Shade": "Afternoon"}),
    "Moonstone": ("A cluster of granite boulders.", "", 32.861, 35.221, {"Boulders": ""}),
    "Quiet Gully": ("", "", None, None, {}),
}

ALBUMS = [
    # (title, description, days ago, place, crew, what people learned there)
    ("Golden hour", "Our first evening outside.", 200, "Sunset Ridge", ["Mina Vale", "Leo Brook", "Jules Moss"], {}),
    ("Sea breeze", "A quiet morning on the slabs.", 150, "Juniper Cove", ["Mina Vale", "Leo Brook", "Ari Fern", "Nico Lake"],
     {"Ari Fern": (["Climber"], [])}),
    ("One more try", "A weekend on the boulders.", 90, "Moonstone", ["Ari Fern", "Jules Moss", "Rae Park", "Nico Lake"],
     {"Rae Park": (["Boulderer"], [])}),
    ("Above the clouds", "Back on the ridge at sunset.", 40, "Sunset Ridge", ["Mina Vale", "Ari Fern", "Rae Park"],
     {"Mina Vale": ([], ["Multi pitch"])}),
    ("Warm-up day", "", 20, None, ["Leo Brook"], {}),
    ("New faces", "Welcome to the club!", 3, "Juniper Cove", ["Mina Vale", "Leo Brook", "Ivy Stone", "Rae Park"], {}),
]


def album_url(index: int) -> str:
    return f"https://photos.app.goo.gl/MadeUpAlbum{index:04d}"


def cover_url(index: int) -> str:
    return f"https://lh3.googleusercontent.com/pw/made-up-cover-{index}=s0"


def _color(seed: int, light: float) -> tuple[int, int, int]:
    return tuple(round(c * 255) for c in colorsys.hls_to_rgb((seed * 0.17) % 1, light, 0.55))


def _webp(image: Image.Image) -> bytes:
    out = io.BytesIO()
    image.save(out, "WEBP", quality=82)
    return out.getvalue()


def portrait(seed: int) -> bytes:
    """A face with a helmet, 256 pixels square as the server stored them."""
    image = Image.new("RGB", (256, 256), _color(seed, 0.72))
    draw = ImageDraw.Draw(image)
    skin = [(188, 103, 70), (246, 200, 158), (154, 83, 55), (248, 173, 126), (99, 62, 53), (236, 186, 144)][seed % 6]
    draw.ellipse((8, 176, 248, 420), fill=_color(seed, 0.4))
    draw.ellipse((66, 44, 190, 222), fill=skin)
    draw.pieslice((52, 12, 204, 176), 180, 360, fill=_color(seed + 3, 0.45))
    for x in (100, 156):
        draw.ellipse((x - 7, 122, x + 7, 136), fill="black")
    draw.arc((104, 146, 152, 182), 20, 160, fill="white", width=7)
    return _webp(image)


def poster(seed: int, width: int = 600, height: int = 800, caption: str = "") -> bytes:
    """A cliff at sunset: covers of albums and pictures of memes."""
    image = Image.new("RGB", (width, height), _color(seed, 0.75))
    draw = ImageDraw.Draw(image)
    draw.ellipse((width * 0.2, height * 0.18, width * 0.48, height * 0.18 + width * 0.28), fill="#fff3c5")
    ridge = [(0, 0.62), (0.2, 0.55), (0.45, 0.68), (0.7, 0.5), (1, 0.6), (1, 1), (0, 1)]
    draw.polygon([(x * width, y * height) for x, y in ridge], fill=_color(seed, 0.5))
    cliff = [(0.55, 1), (0.6, 0.6), (0.74, 0.35), (0.8, 0), (1, 0), (1, 1)]
    draw.polygon([(x * width, y * height) for x, y in cliff], fill=_color(seed, 0.25))
    if caption:
        draw.text((width / 2, height * 0.9), caption, fill="white", anchor="mm", font_size=width // 11,
                  stroke_width=4, stroke_fill="black")
    return _webp(image)


def write_sample(path: Path, now: datetime) -> None:
    store = SyncStore(path)
    db = store.db
    try:
        for account, (email, name, role) in ACCOUNTS.items():
            store.upsert_user(account, email, name, "")
            store.set_user_role(account, role)
        store.set_user_preference(MEMBER, "crew_sort", {"sortKey": "level", "sortDir": "desc"})
        for i, (name, (home, skills, achievements, tags, days)) in enumerate(PEOPLE.items()):
            store.add_climber(name, home, skills, tags, achievements)
            store.store_image("climber", f"{name}/face", portrait(i))
            db.run("UPDATE climbers SET created_at = ?, updated_at = ? WHERE name = ?", [now - timedelta(days=days)] * 2 + [name])
        for name, (description, approach, lat, lng, attributes) in PLACES.items():
            markers = [] if lat is None else [
                {"emoji": "🅿️", "label": "Parking", "lat": lat, "lng": lng, "primary": True},
                {"emoji": "🧗", "label": "Wall", "lat": lat + 0.002, "lng": lng + 0.002, "primary": False},
                {"emoji": "🧗", "label": "Wall", "lat": lat + 0.003, "lng": lng + 0.001, "primary": False},
            ]
            store.add_location(name, description=description, approach=approach, latitude=lat, longitude=lng, custom_markers=markers)
            store.set_location_attributes(name, [{"key": key, "value": value} for key, value in attributes.items()])
        for i, (title, description, days, place, crew, learned) in enumerate(ALBUMS):
            day = now - timedelta(days=days)
            store.add_album(album_url(i), crew, {"title": title, "description": description, "imageUrl": cover_url(i),
                                                 "date": f"{day:%b} {day.day}, {day.year}"}, location=place)
            db.run("UPDATE albums SET created_at = ?, updated_at = ? WHERE url = ?", [day, day, album_url(i)])
            for name, (skills, achievements) in learned.items():
                store.record_learned_items(name, album_url(i), skills, achievements)
        for i, caption in enumerate(["LAST TRY", "SO IS THE GROUND", "ONE HOLD LEFT"]):
            meme = f"00000000-0000-4000-8000-00000000000{i}"
            store.add_meme(meme, poster(i + 1, 600, [800, 500, 700][i], caption), ADMIN if i else MEMBER)
            db.run("UPDATE memes SET created_at = ? WHERE id = ?", [now - timedelta(days=30 * i + 1), meme])
        # The first meme has a second picture, as some of the oldest ones do.
        store.store_image("meme", "00000000-0000-4000-8000-000000000000/2", poster(9, 600, 500, "TWICE"))
        owners = [("album", album_url(i), MEMBER if i % 2 else ADMIN) for i in range(len(ALBUMS))]
        owners += [("album", album_url(1), ADMIN), ("album", album_url(4), LEAVER)]
        owners += [("crew_member", name, MEMBER if name == "Leo Brook" else ADMIN) for name in PEOPLE if name != "Rae Park"]
        owners += [("location", name, MEMBER if name == "Moonstone" else ADMIN) for name in PLACES]
        owners += [("meme", f"00000000-0000-4000-8000-00000000000{i}", ADMIN if i else MEMBER) for i in range(3)]
        for owner in owners:
            store.add_owner(*owner)
        store.add_location_attribute_key("Dogs")
    finally:
        store.close()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--db", type=Path, required=True)
    args = parser.parse_args()
    args.db.parent.mkdir(parents=True, exist_ok=True)
    if args.db.exists():
        parser.error(f"{args.db} exists already")
    write_sample(args.db, datetime.now())
    members = {ADMIN: "local-owner", MEMBER: "local-use"}
    (args.db.parent / "members.json").write_text(json.dumps(members, indent=2))
    print(f"Wrote {args.db} and members.json next to it")


if __name__ == "__main__":
    main()
