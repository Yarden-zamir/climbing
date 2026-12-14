"""Read-only Kitshn actions for the Compose service. Never open the live database."""

import argparse
import http.client
import json
import os
import socket
import time
from pathlib import Path


def check_health(address: str) -> None:
    client = http.client.HTTPConnection("app", timeout=10)
    try:
        client.sock = socket.socket(socket.AF_UNIX)
        client.sock.settimeout(10)
        client.sock.connect(address)
        client.request("GET", "/api/health")
        response = client.getresponse()
        try:
            body = json.load(response) if response.status == 200 else None
        except (json.JSONDecodeError, UnicodeDecodeError):
            body = None
        if not isinstance(body, dict) or body.get("status") != "healthy":
            raise SystemExit("The club health check failed.")
    finally:
        client.close()
    print("The club service is healthy.")


def check_snapshot(directory: Path, max_hours: int) -> None:
    import duckdb

    latest = max(directory.glob("climbing-*.duckdb"), key=lambda path: path.stat().st_mtime_ns, default=None)
    if latest is None:
        raise SystemExit("No local DuckDB snapshot found.")
    age = time.time() - latest.stat().st_mtime
    if not 0 <= age <= max_hours * 3600:
        raise SystemExit("The latest local snapshot falls outside the requested age limit.")

    # Compare schema metadata only. No member rows or keys enter the action log.
    columns = "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'main'"
    with duckdb.connect(":memory:") as reference:
        reference.execute((Path(__file__).resolve().parents[1] / "schema.sql").read_text())
        expected = set(reference.execute(columns).fetchall())
    try:
        with duckdb.connect(str(latest), read_only=True) as snapshot:
            actual = set(snapshot.execute(columns).fetchall())
    except duckdb.Error:
        raise SystemExit("Cannot read the latest local snapshot.") from None
    if not expected <= actual:
        raise SystemExit("The latest local snapshot lacks required columns or types.")
    print("The latest local DuckDB snapshot meets the age and schema checks.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="check", required=True)
    commands.add_parser("health")
    commands.add_parser("snapshot").add_argument("max_hours", type=int)
    args = parser.parse_args()
    if args.check == "health":
        check_health(os.environ["KITSHN_DEFAULT_SOCKET"])
    else:
        check_snapshot(Path(os.environ["KITSHN_DATA_DIR"]) / "backups", args.max_hours)


if __name__ == "__main__":
    main()
