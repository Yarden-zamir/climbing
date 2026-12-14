"""Check the Compose actions with synthetic data only."""

import os
import socket
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

import duckdb
import pytest

from scripts.club_checks import main
from store import SyncStore


def test_check_latest_local_snapshot(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("KITSHN_DATA_DIR", str(tmp_path))
    monkeypatch.setattr(sys, "argv", ["club_checks.py", "snapshot", "26"])
    backups = tmp_path / "backups"
    store = SyncStore(tmp_path / "climbing.duckdb")
    try:
        with pytest.raises(SystemExit, match="No local"):
            main()
        snapshot = store.backup(backups)
        before = snapshot.read_bytes()
        main()
        assert capsys.readouterr().out == "The latest local DuckDB snapshot meets the age and schema checks.\n"
        assert snapshot.read_bytes() == before
        stale = time.time() - 27 * 3600
        os.utime(snapshot, (stale, stale))
        with pytest.raises(SystemExit, match="age limit"):
            main()
        newest = backups / "climbing-20001231-123456.duckdb"
        with duckdb.connect(str(newest)) as incomplete:
            incomplete.execute("CREATE TABLE climbers (name TEXT)")
        with pytest.raises(SystemExit, match="required columns"):
            main()
        newest.write_bytes(b"invalid")
        with pytest.raises(SystemExit, match="Cannot read"):
            main()
    finally:
        store.close()


@pytest.mark.parametrize("status", ["healthy", "unhealthy", "html", "list"])
def test_check_health_uses_service_socket(status, monkeypatch, capsys):
    def respond():
        with listener.accept()[0] as client:
            request = client.recv(4096)
            data = {"html": "<html>", "list": "[]"}.get(status, f'{{"status":"{status}","counts":{{"users":42}}}}')
            client.sendall(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n" + data.encode())
            return request

    with TemporaryDirectory(dir="/tmp") as tmp, socket.socket(socket.AF_UNIX) as listener:
        address = str(Path(tmp) / "default.sock")
        listener.bind(address)
        listener.settimeout(5)
        listener.listen()
        monkeypatch.setenv("KITSHN_DEFAULT_SOCKET", address)
        monkeypatch.setattr(sys, "argv", ["club_checks.py", "health"])
        with ThreadPoolExecutor() as pool:
            response = pool.submit(respond)
            if status == "healthy":
                main()
                assert capsys.readouterr().out == "The club service is healthy.\n"
            else:
                with pytest.raises(SystemExit, match="health check failed"):
                    main()
            assert response.result().startswith(b"GET /api/health HTTP/1.1\r\n")
