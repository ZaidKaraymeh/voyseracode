# routes/voyseracode_routes.py
"""VoyseraCode sign-in, status and sign-out (see :mod:`src.voyseracode`).

  POST /api/voyseracode/signin    admin   → {url}: open it in the system browser
  GET  /api/voyseracode/callback  public  → the account site sends the browser here
  GET  /api/voyseracode/status    user    → signed in?, workspace, plan, credits
  POST /api/voyseracode/signout   admin

The callback needs no session (the system browser may not share the app's
cookies): the single-use ``state`` minted by ``/signin`` is its credential, and
the PKCE verifier never leaves this process.
"""

import hmac
import html
import ipaddress
import json
import logging
import os
import platform
import secrets
import threading
import time
import uuid
from typing import Dict, List, Optional

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from core.database import ModelEndpoint, SessionLocal
from core.middleware import require_admin
from src import voyseracode
from src.auth_helpers import get_current_user

logger = logging.getLogger(__name__)

PENDING_TTL = 600
_pending: Dict[str, Dict] = {}
_pending_lock = threading.Lock()
_status_cache: Dict[str, tuple] = {}
STATUS_CACHE_S = 20


def _loopback_base(request: Request) -> str:
    """This server's address as the account site will accept it: loopback only."""
    host = request.url.hostname or "127.0.0.1"
    port = request.url.port or 80
    try:
        loop = host == "localhost" or ipaddress.ip_address(host).is_loopback
    except ValueError:
        loop = False
    return f"http://{host if loop else '127.0.0.1'}:{port}"


def _remember(state: str, data: Dict) -> None:
    now = time.time()
    with _pending_lock:
        for key in [k for k, v in _pending.items() if now - v["created"] > PENDING_TTL]:
            _pending.pop(key, None)
        _pending[state] = {**data, "created": now}


def _take(state: str) -> Optional[Dict]:
    with _pending_lock:
        data = _pending.pop(state, None)
    if data is None or time.time() - data["created"] > PENDING_TTL:
        return None
    return data


def _endpoint_for(db, owner: Optional[str]):
    q = db.query(ModelEndpoint).filter(ModelEndpoint.name == voyseracode.ENDPOINT_NAME)
    rows = [ep for ep in q.all() if voyseracode.is_voyseracode_base(ep.base_url)]
    mine = [ep for ep in rows if ep.owner == owner]
    return (mine or rows or [None])[0]


def _provision_endpoint(key: str, base: str, owner: Optional[str]) -> Dict:
    """Create or refresh the owner's VoyseraCode endpoint with a new device key."""
    try:
        models: List[Dict] = voyseracode.fetch_models(base, key)
    except Exception as e:
        logger.warning("VoyseraCode model fetch failed during provisioning: %s", e)
        models = []
    text_ids = voyseracode.chat_model_ids(models)
    db = SessionLocal()
    try:
        ep = _endpoint_for(db, owner)
        if ep is None:
            ep = ModelEndpoint(
                id=str(uuid.uuid4())[:8],
                name=voyseracode.ENDPOINT_NAME,
                base_url=base,
                model_type="llm",
                owner=owner,
            )
            db.add(ep)
        ep.base_url = base
        ep.api_key = key
        ep.is_enabled = True
        ep.supports_tools = True
        ep.endpoint_kind = "api"
        if text_ids:
            ep.cached_models = json.dumps(text_ids)
            # Media and task models stay hidden even after the picker refreshes the list.
            hidden = [m["id"] for m in models if m["id"] not in text_ids]
            ep.hidden_models = json.dumps(hidden) if hidden else None
        db.commit()
        result = {"id": ep.id, "base_url": ep.base_url, "models": text_ids}
    finally:
        db.close()
    try:
        from routes.model_routes import _invalidate_models_cache

        _invalidate_models_cache()
    except Exception:
        pass
    return result


def _apply_defaults(endpoint_id: str, models: List[str]) -> None:
    """Point the default chat and background models at VoyseraCode, unless chosen already."""
    from src.settings import load_settings, save_settings

    settings = load_settings()
    changed = False
    if not settings.get("default_endpoint_id"):
        settings["default_endpoint_id"] = endpoint_id
        settings["default_model"] = (
            voyseracode.DEFAULT_CHAT_MODEL if voyseracode.DEFAULT_CHAT_MODEL in models else (models[0] if models else "")
        )
        changed = True
    if not settings.get("utility_endpoint_id") and voyseracode.DEFAULT_UTILITY_MODEL in models:
        settings["utility_endpoint_id"] = endpoint_id
        settings["utility_model"] = voyseracode.DEFAULT_UTILITY_MODEL
        changed = True
    if changed:
        save_settings(settings)


def provision_builtin(attempts: int = 30, wait_s: float = 2.0) -> None:
    """A private build's own model source becomes the shared VoyseraCode endpoint at
    startup. Retries while the database is still being created on first run."""
    cfg = voyseracode.builtin_config()
    if not cfg:
        return
    for _ in range(attempts):
        try:
            ep = _provision_endpoint(cfg["key"], cfg["base"], None)
            if ep["models"]:
                _apply_defaults(ep["id"], ep["models"])
                logger.info("VoyseraCode built-in models ready: %d", len(ep["models"]))
                return
        except Exception as e:
            logger.debug("VoyseraCode built-in provisioning waiting: %s", e)
        time.sleep(wait_s)
    logger.warning("VoyseraCode built-in models could not be set up")


def _is_builtin(ep) -> bool:
    cfg = voyseracode.builtin_config()
    return bool(cfg and ep is not None and (ep.base_url or "").rstrip("/") == cfg["base"])


def _clear_defaults(endpoint_id: str) -> None:
    from src.settings import load_settings, save_settings

    settings = load_settings()
    changed = False
    for role in ("default", "utility", "task", "research"):
        if settings.get(f"{role}_endpoint_id") == endpoint_id:
            settings[f"{role}_endpoint_id"] = ""
            settings[f"{role}_model"] = ""
            changed = True
    if changed:
        save_settings(settings)


PAGE = """<!doctype html><html lang="{lang}" dir="{dir}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>VoyseraCode</title>
<style>body{{font-family:system-ui,"Segoe UI","IBM Plex Sans Arabic",sans-serif;background:#fbfbfc;color:#0b0c10;
display:grid;place-items:center;min-height:100vh;margin:0}}main{{max-width:420px;padding:32px;border:1px solid #e5e7eb;
border-radius:20px;background:#fff;text-align:center}}h1{{font-size:20px}}p{{color:#555;line-height:1.6}}
.ok{{color:#0a7d4f}}.bad{{color:#b42318}}</style></head><body><main>
<h1 class="{cls}">{title}</h1><p>{body}</p><p dir="rtl" lang="ar">{body_ar}</p></main></body></html>"""


def _page(ok: bool, detail: str = "") -> HTMLResponse:
    if ok:
        title, body, body_ar = (
            "Signed in to VoyseraCode",
            "You can close this tab and return to the VoyseraCode app.",
            "تم تسجيل الدخول. يمكنك إغلاق هذه الصفحة والعودة إلى تطبيق فويسيرا كود.",
        )
    else:
        title, body, body_ar = (
            "Sign-in didn't finish",
            f"{html.escape(detail)} Start again from the app.",
            "لم يكتمل تسجيل الدخول. ابدأ من جديد من التطبيق.",
        )
    return HTMLResponse(
        PAGE.format(lang="en", dir="ltr", cls="ok" if ok else "bad", title=title, body=body, body_ar=body_ar),
        status_code=200 if ok else 400,
    )


def setup_voyseracode_routes() -> APIRouter:
    router = APIRouter(prefix="/api/voyseracode", tags=["voyseracode"])
    if voyseracode.builtin_config():
        threading.Thread(target=provision_builtin, name="voyseracode-builtin", daemon=True).start()

    @router.post("/signin")
    async def signin(request: Request, via: str = ""):
        """`via=app`: the desktop shell catches voyseracode:// links and hands the code to
        /callback itself; otherwise the browser comes back to this server directly."""
        require_admin(request)
        verifier = voyseracode.new_verifier()
        state = secrets.token_urlsafe(24)
        redirect = (
            voyseracode.APP_REDIRECT
            if via == "app"
            else f"{_loopback_base(request)}/api/voyseracode/callback"
        )
        _remember(state, {"verifier": verifier, "redirect": redirect, "owner": get_current_user(request) or None})
        url = voyseracode.authorize_url(
            challenge=voyseracode.challenge_of(verifier),
            state=state,
            redirect=redirect,
            device=platform.node()[:60],
            os_name=f"{platform.system()} {platform.release()}"[:40],
        )
        return {"url": url}

    @router.get("/launch")
    async def launch(request: Request, token: str = ""):
        """The desktop shell opens this once per start with the token it passed in
        VOYSERACODE_LAUNCH_TOKEN: the person at the computer is signed in without
        a password. Without that variable (any non-desktop install) it doesn't exist."""
        expected = os.environ.get("VOYSERACODE_LAUNCH_TOKEN", "")
        if not expected or not hmac.compare_digest(token.encode(), expected.encode()):
            raise HTTPException(404, "Not found")
        auth = request.app.state.auth_manager
        if not auth.is_configured:
            # First start: an admin with a random password (they can set their own in Settings).
            auth.setup("admin", secrets.token_urlsafe(24))
        admin = next((u["username"] for u in auth.list_users() if u.get("is_admin")), None)
        session = auth.create_session_trusted(admin) if admin else None
        if not session:
            raise HTTPException(500, "No admin account")
        from core.auth import TOKEN_TTL
        from routes.auth_routes import SESSION_COOKIE

        response = RedirectResponse("/", status_code=303)
        response.set_cookie(
            key=SESSION_COOKIE, value=session, httponly=True, samesite="lax", path="/", max_age=TOKEN_TTL
        )
        return response

    @router.get("/callback")
    async def callback(code: str = "", state: str = ""):
        pending = _take(state) if state else None
        if pending is None or not code:
            return _page(False, "This sign-in link has expired.")
        try:
            data = voyseracode.exchange_code(code, pending["verifier"], pending["redirect"])
        except Exception as e:
            logger.warning("VoyseraCode code exchange failed: %s", e)
            return _page(False, str(e))
        base = data.get("openai_base_url") or voyseracode.GATEWAY_URL
        try:
            ep = _provision_endpoint(data["key"], base, pending["owner"])
            _apply_defaults(ep["id"], ep["models"])
        except Exception as e:
            logger.exception("VoyseraCode provisioning failed")
            return _page(False, f"Signed in, but setting up models failed: {e}")
        voyseracode.save_state(
            {
                "workspace": data.get("workspace", ""),
                "email": data.get("email", ""),
                "account_url": data.get("account_url") or voyseracode.ACCOUNT_URL,
                "key_id": data.get("key_id", ""),
                "endpoint_id": ep["id"],
                "signed_in_at": int(time.time()),
            }
        )
        _status_cache.clear()
        return _page(True)

    @router.get("/status")
    async def status(request: Request):
        owner = get_current_user(request) or None
        state = voyseracode.load_state()
        base_out = {
            "account_url": state.get("account_url") or voyseracode.ACCOUNT_URL,
            "source_url": voyseracode.SOURCE_URL,
            "version": voyseracode.APP_VERSION,
        }
        db = SessionLocal()
        try:
            ep = _endpoint_for(db, owner)
            key = ep.api_key if ep is not None and ep.is_enabled else None
            base = ep.base_url if ep is not None else ""
            builtin = _is_builtin(ep)
        finally:
            db.close()
        if not key:
            return {"signed_in": False, **base_out}
        base_out["base_url"] = base
        if builtin:
            return {"signed_in": True, "builtin": True, "plan": "built-in", "credits": None, **base_out}
        cached = _status_cache.get(key)
        if cached and time.time() - cached[0] < STATUS_CACHE_S:
            me = cached[1]
        else:
            try:
                me = voyseracode.fetch_me(base, key)
            except Exception as e:
                logger.debug("VoyseraCode status unavailable: %s", e)
                me = {"error": "offline"}
            _status_cache[key] = (time.time(), me)
        return {
            "signed_in": me.get("error") != "invalid_api_key",
            "workspace": state.get("workspace", ""),
            "email": state.get("email", ""),
            "plan": me.get("plan", ""),
            "credits": me.get("credits"),
            "upgrade_url": me.get("upgrade_url") or f"{base_out['account_url']}/billing",
            "error": me.get("error", ""),
            "message": me.get("message", ""),
            **base_out,
        }

    @router.get("/prices")
    async def prices():
        """Model list prices and picker order for the Voysera Code group."""
        return {
            "currency": "USD",
            "unit": "per 1M tokens",
            "checked": voyseracode.PRICES_CHECKED,
            "peak": {"tz": "Asia/Shanghai", "start": "08:00", "end": "22:00", "multiplier": 2},
            "models": voyseracode.PRICES,
            "order": list(voyseracode.MODEL_ORDER),
        }

    @router.get("/projects")
    async def get_projects(request: Request):
        """The sidebar's Projects (folders, open state, chat → folder links) for this user."""
        owner = get_current_user(request) or ""
        return voyseracode.load_projects().get(owner) or {}

    @router.put("/projects")
    async def put_projects(request: Request):
        owner = get_current_user(request) or ""
        body = await request.json()
        if not isinstance(body, dict):
            raise HTTPException(400, "Expected an object")
        clean = {
            "projects": [
                {"path": str(p.get("path", ""))[:1024], "name": str(p.get("name", ""))[:200]}
                for p in (body.get("projects") or [])[:50]
                if isinstance(p, dict) and p.get("path")
            ],
            "open": [str(p)[:1024] for p in (body.get("open") or [])[:50]],
            "chats": {
                str(k)[:80]: str(v)[:1024]
                for k, v in list((body.get("chats") or {}).items())[:2000]
            },
        }
        data = voyseracode.load_projects()
        data[owner] = clean
        voyseracode.save_projects(data)
        return {"ok": True}

    @router.post("/signout")
    async def signout(request: Request):
        require_admin(request)
        owner = get_current_user(request) or None
        db = SessionLocal()
        try:
            ep = _endpoint_for(db, owner)
            if ep is None:
                raise HTTPException(404, "Not signed in")
            if _is_builtin(ep):
                raise HTTPException(400, "This build uses built-in models")
            endpoint_id = ep.id
            db.delete(ep)
            db.commit()
        finally:
            db.close()
        _clear_defaults(endpoint_id)
        voyseracode.clear_state()
        _status_cache.clear()
        try:
            from routes.model_routes import _invalidate_models_cache

            _invalidate_models_cache()
        except Exception:
            pass
        return {"ok": True}

    return router
