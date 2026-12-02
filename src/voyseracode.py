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
import functools
import hashlib
import json
import os
import re
import secrets
import sys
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
    """True when a base URL is the VoyseraCode gateway, a configured override, or the
    built-in model source of a private build."""
    if not url:
        return False
    try:
        host = (urlparse(url).hostname or "").lower().rstrip(".")
        gateway = (urlparse(GATEWAY_URL).hostname or "").lower()
    except Exception:
        return False
    if not host:
        return False
    if host == gateway or host.endswith(".code.voysera.si"):
        return True
    built_in = builtin_config()
    return bool(built_in) and url.rstrip("/") == built_in["base"]


# --- built-in model source (private builds) ----------------------------------------------
#
# A private build can ship its own model key instead of signing in: the installer carries
# voyseracode-builtin.json ({"key", "base"}) next to the backend executable, written by
# desktop/build-backend.ps1 from a file outside the repository. Customer builds have no
# such file and use the metered gateway. Anyone holding a private installer can read the
# key, so those builds must never be published.

BUILTIN_FILE = "voyseracode-builtin.json"
BUILTIN_DEFAULT_BASE = "https://noryva.ai/api/v1"
# Media and task models a chat picker can't drive.
_NON_CHAT = re.compile(
    r"image|video|seedance|kling|veo|midjourney|niji|banana|audio|hailuo|wan\d|-evolving", re.IGNORECASE
)


def _builtin_dirs() -> List[str]:
    dirs = []
    if getattr(sys, "frozen", False):
        dirs.append(os.path.dirname(sys.executable))
        dirs.append(getattr(sys, "_MEIPASS", ""))
    dirs.append(DATA_DIR)
    return [d for d in dirs if d]


@functools.lru_cache(maxsize=1)
def builtin_config() -> Optional[Dict[str, str]]:
    """{"key", "base"} for a private build's own model source, or None."""
    key = os.environ.get("VOYSERACODE_BUILTIN_KEY", "").strip()
    base = os.environ.get("VOYSERACODE_BUILTIN_BASE", "").strip()
    if not key:
        for folder in _builtin_dirs():
            try:
                with open(os.path.join(folder, BUILTIN_FILE), encoding="utf-8") as fh:
                    data = json.load(fh)
            except (OSError, ValueError):
                continue
            key = str(data.get("key") or "").strip()
            base = base or str(data.get("base") or "").strip()
            if key:
                break
    if not key:
        return None
    return {"key": key, "base": (base or BUILTIN_DEFAULT_BASE).rstrip("/")}


# List prices in USD per 1M tokens (input, output, cached input), from noryva.ai/models on
# 2026-12-02. Shown in the model picker; "peak" models cost double 08:00-22:00 China time.
PRICES_CHECKED = "2026-12-02"
PRICES: Dict[str, Dict] = {
    "kimi-k3.1-pro": {"input": 2.65, "output": 13.86, "cached_input": 0.265},
    "kimi-k3.1-pro-highspeed": {"input": 5.30, "output": 27.72, "cached_input": 0.265},
    "kimi-k3": {"input": 3.98, "output": 19.90, "cached_input": 0.398},
    "deepseek-v4-pro-0813": {"input": 0.462, "output": 1.39, "cached_input": 0.0465, "peak": True},
    "deepseek-v4.1-flash": {"input": 0.0906, "output": 0.362, "cached_input": 0.00181, "peak": True},
    "deepseek-v4.1-flash-1017": {"input": 0.0793, "output": 0.317, "cached_input": 0.00159, "peak": True},
    "deepseek-v4-flash-0731": {"input": 0.17, "output": 0.509, "cached_input": 0.00566, "peak": True},
    "glm-5.3": {"input": 1.25, "output": 3.94, "cached_input": 0.233},
    "glm-5-3-260814": {"input": 1.37, "output": 4.79, "cached_input": 0.427},
    "glm-5.3-prime": {"input": 1.64, "output": 5.75, "cached_input": 0.411},
    "glm-5.3-flashx": {"input": 0.422, "output": 1.43, "cached_input": 0.0856},
    "glm-5-3-flash-260828": {"input": 0.154, "output": 0.538, "cached_input": 0.0442},
    "glm-5-2-260617": {"input": 0.684, "output": 2.39, "cached_input": 0.171},
    "qwen3.8-max": {"input": 2.04, "output": 6.11, "cached_input": 0.254},
    "qwen3.8-flash": {"input": 0.14, "output": 0.472, "cached_input": 0.0173},
    "hy4": {"input": 0.34, "output": 1.02, "cached_input": 0.017},
    "hy4-preview": {"input": 0.815, "output": 2.45, "cached_input": 0.856},
    "doubao-seed-2-1-turbo-260628": {"input": 0.513, "output": 2.56, "cached_input": 0.103},
}
# Picker order: strongest coding models first, then fast and other models.
MODEL_ORDER = (
    "kimi-k3.1-pro",
    "deepseek-v4-pro-0813",
    "glm-5.3",
    "deepseek-v4.1-flash-1017",
    "qwen3.8-max",
    "deepseek-v4.1-flash",
    "glm-5.3-flashx",
    "qwen3.8-flash",
    "hy4",
)


def chat_model_ids(models: List[Dict]) -> List[str]:
    """Text models from a /models listing (the gateway marks kind; Noryva doesn't)."""
    out = []
    for m in models:
        mid = str(m.get("id") or "")
        if not mid or m.get("kind", "text") != "text":
            continue
        if m.get("owned_by") == "task plugin" or _NON_CHAT.search(mid):
            continue
        out.append(mid)
    return out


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


PROJECTS_FILE = os.path.join(DATA_DIR, "voyseracode-projects.json")


def load_projects() -> Dict:
    """Sidebar projects per user, kept on disk so they survive updates."""
    try:
        with open(PROJECTS_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_projects(data: Dict) -> None:
    from core.atomic_io import atomic_write_json

    atomic_write_json(PROJECTS_FILE, data)


def clear_state() -> None:
    try:
        os.remove(STATE_FILE)
    except OSError:
        pass
