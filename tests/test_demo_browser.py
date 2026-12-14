"""Public demo browser tests with synthetic identities and no server or external requests."""

import json
import os
import subprocess
from pathlib import Path
from typing import TypedDict
from urllib.parse import parse_qs, urlsplit

import pytest
from playwright.sync_api import expect, sync_playwright

ORIGIN = "https://demo.example.test"
ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    out = tmp_path_factory.mktemp("clubdemo")
    subprocess.run(
        ["node", "--input-type=module", "-e", 'import { build } from "./demo/build-site.mjs"; await build(process.argv[1]);', str(out)],
        cwd=ROOT, check=True,
    )
    with sync_playwright() as playwright:
        executable = os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH")
        try:
            browser = playwright.chromium.launch(executable_path=executable, args=["--host-resolver-rules=MAP * ~NOTFOUND"])
        except Exception as error:
            if "Executable doesn't exist" in str(error):
                pytest.skip("Install Chromium with uv run playwright install chromium")
            raise
        yield browser, out
        browser.close()


class AccessState(TypedDict):
    approved: bool
    signedIn: bool
    control: bool
    requests: list[dict[str, str]]
    errors: list[str]


def open_demo(browser, out, width=1200):
    context = browser.new_context(service_workers="block", viewport={"width": width, "height": 850})
    page = context.new_page()
    page.set_default_timeout(5000)
    state: AccessState = {"approved": False, "signedIn": False, "control": False, "requests": [], "errors": []}
    page.on("pageerror", lambda error: state["errors"].append(str(error)))

    def respond(route):
        url = urlsplit(route.request.url)
        if url.netloc != urlsplit(ORIGIN).netloc:
            return route.abort()
        path = url.path
        if path == "/_kitshn/sdk.js":
            return route.fulfill(content_type="text/javascript", body="""
                const get = path => fetch(path).then(r => r.json());
                export default {
                  me: () => get("/_kitshn/me"),
                  login: next => location.href = "/_kitshn/login?next=" + encodeURIComponent(next),
                  logout: () => location.href = "/_kitshn/logout",
                  collection: name => ({
                    list: ({cursor} = {}) => get("/_kitshn/data/" + name + (cursor ? "?cursor=" + cursor : "")),
                    add: data => fetch("/_kitshn/data/" + name, { method: "POST", body: JSON.stringify(data) }),
                    delete: id => fetch("/_kitshn/data/" + name + "/" + id, { method: "DELETE" }),
                  }),
                  kv: () => ({ get: async () => ({ value: null }) }),
                };
            """)
        if path == "/_kitshn/me":
            signed = state["signedIn"]
            return route.fulfill(json={
                "signedIn": signed, "principalId": "member" if signed else None, "name": "Test Member" if signed else None,
                "canUse": signed and state["approved"], "canControl": signed and state["control"],
            })
        if path == "/_kitshn/login":
            assert parse_qs(url.query)["next"] == ["/auth/return"]
            if not state["approved"]:
                return route.fulfill(status=403, body="Access denied")
            state["signedIn"] = True
            return route.fulfill(content_type="text/html", body='<script>location.replace("/auth/return")</script>')
        if path == "/_kitshn/logout":
            state["signedIn"] = False
            return route.fulfill(content_type="text/html", body='<script>location.replace("/")</script>')
        if path.startswith("/_kitshn/data/"):
            if path == "/_kitshn/data/requests" and route.request.method == "POST":
                state["requests"].append(route.request.post_data_json)
                return route.fulfill(status=201, json={})
            if not state["signedIn"] or not state["approved"]:
                state["errors"].append("Unexpected collection read " + path)
                return route.fulfill(status=401)
            if path.startswith("/_kitshn/data/requests"):
                assert state["control"]
                if route.request.method == "DELETE":
                    state["requests"].pop(int(path.split("/")[-1]))
                    return route.fulfill(status=204)
                start = int(parse_qs(url.query).get("cursor", ["0"])[0])
                end = start + 50
                return route.fulfill(json={
                    "rows": [{"id": str(i), "data": d} for i, d in enumerate(state["requests"][start:end], start)],
                    "cursor": str(end) if end < len(state["requests"]) else None,
                })
            return route.fulfill(json={"rows": []})
        asset = out / path.lstrip("/")
        if asset.is_dir():
            asset /= "index.html"
        if not asset.is_file():
            return route.fulfill(status=404)
        return route.fulfill(path=asset)

    context.route("**/*", respond)
    return page, state


def test_guest_request_approval_return_revocation_and_logout(demo):
    page, state = open_demo(*demo, width=390)
    target = ORIGIN + "/albums?people=Mina%20Vale#grid"
    page.goto(target)
    expect(page.locator(".album-card")).to_have_count(4)
    expect(page.locator("#edit-album-fab")).to_be_hidden()
    page.click("#add-album-fab")
    page.click(".toast-action")
    expect(page.locator("#back")).to_have_attribute("href", target.removeprefix(ORIGIN))
    page.fill('input[name="email"]', "visitor@example.test")
    page.click("form button")
    expect(page.locator("[role=status]")).to_contain_text("Request sent")
    assert state["requests"] == [{"email": "visitor@example.test"}]
    page.click("#back")
    expect(page.locator(".demo-banner")).to_contain_text("Wait for owner approval")
    page.click(".demo-banner a")
    expect(page.locator("form")).to_be_hidden()
    page.click("#change-email")
    page.fill('input[name="email"]', "alternate@example.test")
    page.click("form button")
    expect(page.locator("[role=status]")).to_contain_text("Wait a minute")
    assert len(state["requests"]) == 1
    page.click("#sign-in")
    page.wait_for_url("**/_kitshn/login?*")
    assert not state["signedIn"]
    page.go_back()
    state["approved"] = True
    page.click("#sign-in")
    page.wait_for_url(target)
    expect(page.locator("#add-album-modal-overlay.active")).to_be_visible()
    expect(page.locator(".demo-banner")).to_contain_text("Share test data only")
    assert page.evaluate("Object.keys(sessionStorage).filter(k => k.startsWith('demo_') || k === 'pending_action_v1')") == []
    page.reload(wait_until="networkidle")
    expect(page.locator("#add-album-modal-overlay")).to_be_hidden()
    state["approved"] = False
    page.goto(ORIGIN + "/crew")
    expect(page.locator(".demo-banner")).to_contain_text("no member access")
    keys = ["hadNotificationSubscription", "lastNotificationSubscription", "notificationHealthStats",
            "lastResubscribePromptTime", "demo_push_devices_member"]
    page.evaluate("keys => keys.forEach(key => localStorage.setItem(key, '1'))", keys)
    page.click(".demo-banner a")
    page.wait_for_url(ORIGIN + "/")
    assert not state["signedIn"]
    assert page.evaluate("keys => keys.every(key => !localStorage.getItem(key))", keys)
    assert state["errors"] == []
    page.context.close()


def test_revoked_session_can_sign_out_from_login(demo):
    page, state = open_demo(*demo, width=390)
    page.goto(ORIGIN + "/auth/login")
    expect(page.locator("#sign-out")).to_be_hidden()
    state["signedIn"] = True
    page.goto(ORIGIN + "/auth/return")
    page.wait_for_url("**/auth/login?retry=1*")
    expect(page.locator("[role=status]")).to_contain_text("no member access")
    expect(page.locator("#sign-out")).to_be_visible(timeout=1500)
    page.click("#sign-out a")
    page.wait_for_url(ORIGIN + "/")
    assert not state["signedIn"]
    assert state["errors"] == []
    page.context.close()


def test_admin_can_reach_requests_beyond_the_first_page(demo):
    page, state = open_demo(*demo, width=390)
    state.update(signedIn=True, approved=True, control=True, requests=[{"email": f"guest{i}@example.test"} for i in range(51)])
    page.goto(ORIGIN + "/admin")
    expect(page.locator("#requests li")).to_have_count(50)
    page.click("#next-requests")
    expect(page.locator("#requests li")).to_have_count(1)
    expect(page.locator("#requests li")).to_contain_text("guest50@example.test")
    expect(page.locator("#next-requests")).to_be_hidden()
    page.click("#first-requests")
    expect(page.locator("#requests li")).to_have_count(50)
    assert state["errors"] == []
    page.context.close()


def test_admin_return_and_request_inbox(demo):
    page, state = open_demo(*demo)
    page.goto(ORIGIN + "/admin")
    page.wait_for_url("**/auth/login?*")
    expect(page.locator("#back")).to_have_attribute("href", "/admin")
    state.update(approved=True, control=True, requests=[{"email": "guest@example.test"}, {"email": "<invalid>"}])
    page.click("#sign-in")
    page.wait_for_url(ORIGIN + "/admin")
    expect(page.locator("#requests li")).to_have_count(2)
    page.click("#clear-invalid")
    expect(page.locator("#requests li")).to_have_count(1)
    assert state["requests"] == [{"email": "guest@example.test"}]
    page.click("#requests li button")
    expect(page.locator("#requests p")).to_have_text("No open requests.")
    for selector in ["#total-albums", "#total-crew", "#unowned-resources"]:
        expect(page.locator(selector)).to_have_text("0")
    with page.expect_download() as download:
        page.click("#export-database-btn")
    assert download.value.suggested_filename.endswith(".json")
    assert json.loads(download.value.path().read_bytes()) == {"version": 1, "albums": [], "crew": [], "locations": [], "memes": []}
    expect(page.locator("#export-database-result")).not_to_contain_text("DuckDB")
    page.click('[data-section="skills"]')
    expect(page.locator("#skills-list")).to_contain_text("No skills found")
    page.click('[data-section="notifications"]')
    expect(page.locator("#reliability-rate")).to_have_text("n/a")
    page.goto(ORIGIN + "/locations")
    expect(page.locator(".location-section")).to_have_count(3)
    expect(page.locator('[data-action="toggle-edit"],[data-action="delete"]')).to_have_count(0)
    page.goto(ORIGIN + "/crew")
    page.locator('.crew-table td[data-label="Name"]').first.click()
    expect(page.locator("#edit-crew-fab")).to_be_hidden()
    expect(page.locator(".skill-add-badge:visible")).to_have_count(0)
    page.goto(ORIGIN + "/memes")
    page.locator(".meme-card").first.click(button="right")
    expect(page.locator("#context-delete")).to_be_hidden()
    assert state["errors"] == []
    page.context.close()
