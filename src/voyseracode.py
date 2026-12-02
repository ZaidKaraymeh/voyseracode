# src/voyseracode.py
"""VoyseraCode account and model gateway.

VoyseraCode builds of this app sign in to a VoyseraCode account and reach their
models through the VoyseraCode gateway, an OpenAI- and Anthropic-compatible API
(``https://api.code.voysera.si/v1``) that meters usage against the account's
credits. Sign-in mirrors an OAuth authorization-code flow with PKCE:

  1. the app makes a verifier/challenge pair and opens the account site at
     ``/desktop?challenge=…&state=…&redirect=<this server>/api/voyseracode/callback``;
  2. the signed-in customer approves; the browser lands on the callback with a
     one-time ``code``;
  3. the callback trades ``code`` + verifier for a device key, which becomes the
     (encrypted) ``api_key`` of an owner-scoped ``ModelEndpoint``.

The key never passes through the browser. This module holds the constants and
pure helpers; the HTTP orchestration lives in :mod:`routes.voyseracode_routes`.
"""

import base64
import hashlib
import json
import os
import secrets
from typing import Dict, List, Optional
from urllib.parse import urlencode, urlparse

import httpx

from src.constants import DATA_DIR

ACCOUNT_URL = os.environ.get("VOYSERACODE_ACCOUNT_URL", "https://app.code.voysera.si").rstrip("/")
GATEWAY_URL = os.environ.get("VOYSERACODE_GATEWAY_URL", "https://api.code.voysera.si/v1").rstrip("/")
APP_VERSION = os.environ.get("VOYSERACODE_VERSION", "0.1.0")
USER_AGENT = f"VoyseraCode/{APP_VERSION}"
SOURCE_URL = "https://github.com/ZaidKaraymeh/voyseracode"
# The desktop shell registers this scheme and forwards the code to /api/voyseracode/callback.
APP_REDIRECT = "voyseracode://auth/callback"
STATE_FILE = os.path.join(DATA_DIR, "voyseracode.json")

ENDPOINT_NAME = "VoyseraCode"
# Default chat and background models once signed in (only applied when the
# user hasn't chosen their own and the model is on the account's plan).
DEFAULT_CHAT_MODEL = os.environ.get("VOYSERACODE_DEFAULT_MODEL", "qwen3.8-max")
DEFAULT_UTILITY_MODEL = os.environ.get("VOYSERACODE_UTILITY_MODEL", "qwen3.8-flash")

# Endpoint-resolver role → purpose reported to the gateway (usage analytics).
PURPOSES = {"default": "chat", "research": "research", "task": "task", "utility": "utility"}


def is_voyseracode_base(url: Optional[str]) -> bool:
    """True when a base URL is the VoyseraCode gateway (or a configured override)."""
    if not url:
        return False
    try:
        host = (urlparse(url).hostname or "").lower().rstrip(".")
        gateway = (urlparse(GATEWAY_URL).hostname or "").lower()
    except Exception:
        return False
    return bool(host) and (host == gateway or host.endswith(".code.voysera.si"))


def voyseracode_headers(purpose: str = "chat") -> Dict[str, str]:
    return {"User-Agent": USER_AGENT, "X-VC-Purpose": purpose}


def apply_request_headers(headers: Dict[str, str], messages) -> Dict[str, str]:
    """A turn whose last message isn't the user's is the agent working (tool loop)."""
    msgs = messages or []
    last = msgs[-1] if msgs else None
    if headers.get("X-VC-Purpose", "chat") == "chat" and isinstance(last, dict) and last.get("role") not in (None, "user"):
        headers["X-VC-Purpose"] = "agent"
    headers.setdefault("User-Agent", USER_AGENT)
    return headers


# --- PKCE ----------------------------------------------------------------------------------


def new_verifier() -> str:
    return secrets.token_urlsafe(48)[:96]


def challenge_of(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode()


def authorize_url(*, challenge: str, state: str, redirect: str, device: str, os_name: str) -> str:
    query = urlencode(
        {"challenge": challenge, "state": state, "redirect": redirect, "device": device, "os": os_name}
    )
    return f"{ACCOUNT_URL}/desktop?{query}"


# --- account and gateway calls -------------------------------------------------------------


def exchange_code(code: str, verifier: str, redirect: str, *, timeout: float = 15.0) -> Dict:
    """Trade the one-time code for a device key and the gateway addresses."""
    r = httpx.post(
        f"{ACCOUNT_URL}/api/v1/code/desktop/token",
        json={"code": code, "verifier": verifier, "redirect_uri": redirect, "app_version": APP_VERSION},
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
        timeout=timeout,
    )
    if r.status_code >= 400:
        try:
            detail = r.json().get("detail") or r.json().get("title")
        except ValueError:
            detail = r.text[:200]
        raise RuntimeError(detail or f"HTTP {r.status_code}")
    return r.json()


def fetch_models(base: str, key: str, *, timeout: float = 15.0) -> List[Dict]:
    r = httpx.get(
        base.rstrip("/") + "/models",
        headers={"Authorization": f"Bearer {key}", "User-Agent": USER_AGENT},
        timeout=timeout,
    )
    r.raise_for_status()
    return [m for m in (r.json() or {}).get("data") or [] if m.get("id")]


def fetch_me(base: str, key: str, *, timeout: float = 8.0) -> Dict:
    """Plan and credits left, for the credit chip."""
    r = httpx.get(
        base.rstrip("/") + "/me",
        headers={"Authorization": f"Bearer {key}", "User-Agent": USER_AGENT},
        timeout=timeout,
    )
    if r.status_code in (401, 402):
        err = (r.json() or {}).get("error") or {}
        return {"error": err.get("code") or "invalid", "message": err.get("message", "")}
    r.raise_for_status()
    return r.json()


# --- local state (no secrets: the key lives encrypted on the ModelEndpoint) ----------------


def load_state() -> Dict:
    try:
        with open(STATE_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_state(state: Dict) -> None:
    from core.atomic_io import atomic_write_json

    atomic_write_json(STATE_FILE, state)


def clear_state() -> None:
    try:
        os.remove(STATE_FILE)
    except OSError:
        pass
