"""Exercise the workflow's parameter step for the old server with synthetic settings only."""

import json
import os
import subprocess
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]


def test_only_the_old_server_receives_compose_settings(tmp_path):
    job = yaml.safe_load((ROOT / ".github/workflows/kitshn.yml").read_text())["jobs"]["deploy"]
    # The old server gives up an address before the club takes it.
    assert job["strategy"]["matrix"]["target"] == ["server", "sites"]
    assert job["strategy"]["max-parallel"] == 1
    assert job["environment"] == "${{ matrix.target == 'server' && 'prod' || '' }}"
    server = [step for step in job["steps"] if step.get("if") == "matrix.target == 'server'"]
    other = [step for step in job["steps"] if step not in server]
    assert "secrets." not in json.dumps(other)
    assert "KITSHN_PARAMS_JSON" not in json.dumps(other)
    assert "KITSHN_PARAMS_JSON" not in job["env"]
    assert [line.split(" deploy ")[1] for step in other for line in step.get("run", "").splitlines()
            if " deploy " in line] == ["--app worker", "--app clubdemo", "--app club"]

    prepare, deploy = server
    compose = yaml.safe_load((ROOT / "compose.yml").read_text())
    settings = {key for key, value in compose["services"]["app"]["environment"].items() if ":?" in value}
    assert settings
    assert prepare["env"] == {
        f"CLUB_{k}": "${{ secrets.KITSHN_" + k + " || vars.KITSHN_" + k + " }}" for k in settings
    }
    env = {"RUNNER_TEMP": str(tmp_path), "PATH": os.environ["PATH"], "KITSHN_UNRELATED": "unused"}
    env.update({k: f"synthetic-{k}" for k in prepare["env"]})
    subprocess.run(["bash", "-ec", prepare["run"]], env=env, check=True)
    params = tmp_path / "club.json"
    assert params.stat().st_mode & 0o777 == 0o600
    assert json.loads(params.read_text()) == {"secrets": {f"KITSHN_{k}": f"synthetic-CLUB_{k}" for k in settings}}
    assert deploy["env"] == {"KITSHN_PARAMS_JSON": "${{ runner.temp }}/club.json"}
    assert deploy["run"] == 'node "$RUNNER_TEMP/kitshn.mjs" deploy --app app'
