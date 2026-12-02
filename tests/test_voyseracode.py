"""VoyseraCode sign-in, endpoint provisioning and gateway headers."""
import base64
import hashlib
import json
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import routes.voyseracode_routes as vr
from core.database import Base, ModelEndpoint
from src import voyseracode
from src.endpoint_resolver import build_headers


@pytest.fixture
def db(monkeypatch):
    engine = create_engine(
        "sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(bind=engine)
    session = sessionmaker(bind=engine)
    monkeypatch.setattr(vr, "SessionLocal", session)
    return session


@pytest.fixture
def settings_store(monkeypatch):
    store = {}
    import src.settings as settings_mod

    monkeypatch.setattr(settings_mod, "load_settings", lambda: dict(store))
    monkeypatch.setattr(settings_mod, "save_settings", lambda s: (store.clear(), store.update(s)))
    return store


@pytest.fixture
def state_file(tmp_path, monkeypatch):
    path = tmp_path / "voyseracode.json"
    monkeypatch.setattr(voyseracode, "STATE_FILE", str(path))
    return path


MODELS = [
    {"id": "qwen3.8-max", "kind": "text"},
    {"id": "qwen3.8-flash", "kind": "text"},
    {"id": "qwen-image-3.0", "kind": "image"},
]


def test_pkce_challenge_matches_the_account_site():
    verifier = voyseracode.new_verifier()
    expected = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    assert voyseracode.challenge_of(verifier) == expected
    assert 43 <= len(verifier) <= 128


def test_gateway_detection_and_headers():
    assert voyseracode.is_voyseracode_base("https://api.code.voysera.si/v1")
    assert not voyseracode.is_voyseracode_base("https://api.openai.com/v1")
    assert not voyseracode.is_voyseracode_base("https://code.voysera.si.evil.com/v1")
    headers = build_headers("vck_x", "https://api.code.voysera.si/v1")
    assert headers["Authorization"] == "Bearer vck_x"
    assert headers["X-VC-Purpose"] == "chat"
    assert headers["User-Agent"].startswith("VoyseraCode/")
    assert "X-VC-Purpose" not in build_headers("sk", "https://api.openai.com/v1")


def test_agent_turns_are_marked():
    h = voyseracode.apply_request_headers({"X-VC-Purpose": "chat"}, [{"role": "user"}, {"role": "tool"}])
    assert h["X-VC-Purpose"] == "agent"
    h = voyseracode.apply_request_headers({"X-VC-Purpose": "chat"}, [{"role": "user"}])
    assert h["X-VC-Purpose"] == "chat"
    h = voyseracode.apply_request_headers({"X-VC-Purpose": "utility"}, [{"role": "tool"}])
    assert h["X-VC-Purpose"] == "utility"


def test_provisioning_stores_the_key_encrypted_and_text_models_only(db, monkeypatch):
    monkeypatch.setattr(vr.voyseracode, "fetch_models", lambda base, key: MODELS)
    first = vr._provision_endpoint("vck_old", "https://api.code.voysera.si/v1", "admin")
    second = vr._provision_endpoint("vck_new", "https://api.code.voysera.si/v1", "admin")
    assert first["id"] == second["id"]
    assert second["models"] == ["qwen3.8-max", "qwen3.8-flash"]
    s = db()
    try:
        rows = s.query(ModelEndpoint).all()
        assert len(rows) == 1
        assert rows[0].api_key == "vck_new"
        assert rows[0].supports_tools is True
        assert json.loads(rows[0].cached_models) == ["qwen3.8-max", "qwen3.8-flash"]
    finally:
        s.close()


def test_defaults_only_fill_what_the_user_left_empty(settings_store):
    vr._apply_defaults("ep1", ["qwen3.8-max", "qwen3.8-flash"])
    assert settings_store["default_endpoint_id"] == "ep1"
    assert settings_store["default_model"] == "qwen3.8-max"
    assert settings_store["utility_model"] == "qwen3.8-flash"
    settings_store.update({"default_endpoint_id": "mine", "default_model": "llama"})
    vr._apply_defaults("ep2", ["qwen3.8-max"])
    assert settings_store["default_endpoint_id"] == "mine"


def _client(monkeypatch):
    monkeypatch.setattr(vr, "require_admin", lambda request: None)
    monkeypatch.setattr(vr, "get_current_user", lambda request: "admin")
    app = FastAPI()
    app.include_router(vr.setup_voyseracode_routes())
    return TestClient(app, base_url="http://127.0.0.1:7011")


def test_sign_in_round_trip(db, settings_store, state_file, monkeypatch):
    monkeypatch.setattr(vr.voyseracode, "fetch_models", lambda base, key: MODELS)
    seen = {}

    def exchange(code, verifier, redirect):
        seen.update(code=code, verifier=verifier, redirect=redirect)
        return {
            "key": "vck_device",
            "openai_base_url": "https://api.code.voysera.si/v1",
            "workspace": "Sara Labs",
            "email": "dev@code.test",
            "key_id": "k1",
        }

    monkeypatch.setattr(vr.voyseracode, "exchange_code", exchange)
    client = _client(monkeypatch)
    url = client.post("/api/voyseracode/signin").json()["url"]
    q = parse_qs(urlparse(url).query)
    assert url.startswith(voyseracode.ACCOUNT_URL + "/desktop?")
    assert q["redirect"][0] == "http://127.0.0.1:7011/api/voyseracode/callback"
    state, challenge = q["state"][0], q["challenge"][0]

    done = client.get(f"/api/voyseracode/callback?code=one-time&state={state}")
    assert done.status_code == 200
    assert "Signed in to VoyseraCode" in done.text
    assert seen["code"] == "one-time"
    assert voyseracode.challenge_of(seen["verifier"]) == challenge
    assert json.loads(state_file.read_text())["workspace"] == "Sara Labs"
    assert settings_store["default_model"] == "qwen3.8-max"

    # The state is single-use.
    again = client.get(f"/api/voyseracode/callback?code=one-time&state={state}")
    assert again.status_code == 400


def test_unknown_state_is_refused(db, monkeypatch):
    client = _client(monkeypatch)
    res = client.get("/api/voyseracode/callback?code=x&state=forged")
    assert res.status_code == 400


class FakeAuth:
    def __init__(self):
        self.users = {}

    @property
    def is_configured(self):
        return bool(self.users)

    def setup(self, username, password):
        self.users[username] = {"is_admin": True, "password": password}
        return True

    def list_users(self):
        return [{"username": u, "is_admin": d["is_admin"]} for u, d in self.users.items()]

    def create_session_trusted(self, username):
        return f"session-for-{username}"


def test_desktop_launch_signs_in_without_a_password(monkeypatch):
    client = _client(monkeypatch)
    client.app.state.auth_manager = FakeAuth()
    monkeypatch.delenv("VOYSERACODE_LAUNCH_TOKEN", raising=False)
    assert client.get("/api/voyseracode/launch?token=x", follow_redirects=False).status_code == 404
    monkeypatch.setenv("VOYSERACODE_LAUNCH_TOKEN", "launch-secret")
    assert client.get("/api/voyseracode/launch?token=wrong", follow_redirects=False).status_code == 404
    res = client.get("/api/voyseracode/launch?token=launch-secret", follow_redirects=False)
    assert res.status_code == 303
    assert res.headers["location"] == "/"
    assert "odysseus_session=session-for-admin" in res.headers["set-cookie"]
    assert client.app.state.auth_manager.users["admin"]["is_admin"] is True


def test_desktop_shell_sign_in_returns_through_the_app_link(db, monkeypatch):
    client = _client(monkeypatch)
    url = client.post("/api/voyseracode/signin?via=app").json()["url"]
    assert parse_qs(urlparse(url).query)["redirect"][0] == "voyseracode://auth/callback"


def test_status_and_sign_out(db, settings_store, state_file, monkeypatch):
    monkeypatch.setattr(vr.voyseracode, "fetch_models", lambda base, key: MODELS)
    monkeypatch.setattr(
        vr.voyseracode,
        "fetch_me",
        lambda base, key: {"plan": "pro", "credits": 1234.5, "upgrade_url": "https://app/billing"},
    )
    ep = vr._provision_endpoint("vck_device", "https://api.code.voysera.si/v1", "admin")
    vr._apply_defaults(ep["id"], ep["models"])
    client = _client(monkeypatch)
    status = client.get("/api/voyseracode/status").json()
    assert status["signed_in"] is True
    assert (status["plan"], status["credits"]) == ("pro", 1234.5)
    assert client.post("/api/voyseracode/signout").json() == {"ok": True}
    assert client.get("/api/voyseracode/status").json()["signed_in"] is False
    assert settings_store["default_endpoint_id"] == ""
