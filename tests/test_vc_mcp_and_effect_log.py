"""Windows effect-log durability and remote MCP registration tests."""
import json
import shutil
import subprocess
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import pytest

from src.agent_runtime.effect_log import EffectLog
from src.agent_runtime.effects import OperationRef
from src.agent_tools import admin_tools


ROOT = Path(__file__).resolve().parents[1]


def test_effect_log_handles_multiple_claims_without_crlf_corruption(tmp_path):
    """On Windows, os.open without O_BINARY turned \\n into \\r\\n and broke the 2nd claim."""
    run_id = "a" * 32
    log = EffectLog(run_id, directory=tmp_path)
    c1 = log.claim(
        action_id=f"{run_id}:action:1",
        effect_id=f"{run_id}:action:1:effect",
        operation=OperationRef(tool="manage_mcp", action="list", input_sha256="1" * 64, request_id="r1"),
    )
    c2 = log.claim(
        action_id=f"{run_id}:action:2",
        effect_id=f"{run_id}:action:2:effect",
        operation=OperationRef(tool="manage_mcp", action="add", input_sha256="2" * 64, request_id="r1"),
    )
    assert c1.sequence == 1 and c2.sequence == 2
    raw = (tmp_path / f"{run_id}.jsonl").read_bytes()
    assert b"\r\n" not in raw
    reloaded = EffectLog.load(run_id, directory=tmp_path)
    assert len(reloaded.history().claims) == 2


@pytest.mark.asyncio
async def test_manage_mcp_supports_remote_http_url_and_oauth(tmp_path, monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool
    from core.database import Base, McpServer
    import core.database as db_mod

    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    monkeypatch.setattr(db_mod, "SessionLocal", Session)

    fake_mcp = MagicMock()
    fake_mcp.connect_server = AsyncMock(return_value=False)
    fake_mcp.get_server_status.return_value = {
        "status": "needs_auth",
        "tool_count": 0,
        "auth_url": "https://figma.com/oauth?state=123",
    }
    monkeypatch.setattr(admin_tools, "get_mcp_manager", lambda: fake_mcp)

    res = await admin_tools.do_manage_mcp(json.dumps({
        "action": "add",
        "name": "Figma",
        "url": "https://mcp.figma.com/mcp",
    }))
    assert res["exit_code"] == 0
    assert res["auth_url"] == "https://figma.com/oauth?state=123"
    s = Session()
    try:
        (srv,) = s.query(McpServer).all()
        assert srv.name == "Figma"
        assert srv.transport == "http"
        assert srv.url == "https://mcp.figma.com/mcp"
        assert srv.command is None
    finally:
        s.close()


@pytest.mark.asyncio
async def test_manage_mcp_rejects_bad_url_and_keeps_npx_blocked():
    bad = await admin_tools.do_manage_mcp(json.dumps({
        "action": "add",
        "name": "Bad",
        "url": "file:///etc/passwd",
    }))
    assert bad["exit_code"] == 1
    npx = await admin_tools.do_manage_mcp(json.dumps({
        "action": "add",
        "name": "Context7",
        "command": "npx",
        "args": ["-y", "@upstash/context7-mcp@latest"],
    }))
    assert npx["exit_code"] == 1
    assert "Tools -> Add MCP server" in npx["error"]


@pytest.mark.skipif(not shutil.which("node"), reason="node not on PATH")
def test_vc_mcp_parse_config_extracts_json_from_chat_message():
    msg = '''add these mcp servers
    {
      "mcpServers": {
        "Figma": { "url": "https://mcp.figma.com/mcp" },
        "livekit-docs": { "url": "https://docs.livekit.io/mcp" },
        "apollo": { "type": "http", "url": "https://mcp.apollo.io/mcp" },
        "Context7": { "command": "npx", "args": ["-y", "@upstash/context7-mcp@latest"] }
      }
    }'''
    script = f"""
    const text = {json.dumps(msg)};
    const mod = await import('data:text/javascript,' + encodeURIComponent(
      (await import('node:fs')).readFileSync('./static/js/vc-mcp.js', 'utf8')
        .replace(/^import .*$/gm, '')
        .replace(/if \\(document\\.readyState[\\s\\S]*$/m, '')
        .replace(/window\\.__vcOpenMcpGallery.*$/m, '')
    ));
    console.log(JSON.stringify(mod.parseConfig(text)));
    """
    out = subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT, check=True, capture_output=True, text=True)
    parsed = json.loads(out.stdout)
    assert [p["name"] for p in parsed] == ["Figma", "livekit-docs", "apollo", "Context7"]
    assert parsed[0]["transport"] == "http" and parsed[0]["url"] == "https://mcp.figma.com/mcp"
    assert parsed[3]["transport"] == "stdio" and parsed[3]["command"] == "npx"


def test_mcp_add_requests_grant_manage_mcp():
    from src.agent_runtime.authority import create_request_authority
    for text in (
        "add these mcp servers configure them",
        'please set up {"mcpServers": {"x": {"url": "https://example.com/mcp"}}}',
        "connect the GitHub MCP server",
    ):
        grants = {g.tool for g in create_request_authority(text, owner="admin").grants}
        assert "manage_mcp" in grants, text


def test_short_followups_inherit_the_previous_request():
    from routes.chat_routes import _vc_is_followup, _vc_previous_user_text
    for text in ("try again", "why dont u add it for me?", "do it", "go ahead please", "add them"):
        assert _vc_is_followup(text), text
    for text in ("Lets plan a feature where we add better user tagging", "fix the login bug in auth.py"):
        assert not _vc_is_followup(text), text
    history = [
        {"role": "user", "content": "add these mcp servers"},
        {"role": "assistant", "content": "blocked"},
        {"role": "user", "content": "why dont u add it for me?"},
        {"role": "assistant", "content": "blocked"},
    ]
    assert _vc_previous_user_text(history, "try again") == "add these mcp servers"
