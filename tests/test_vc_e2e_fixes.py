"""Regression tests for problems found in the Voysera Code end-to-end run (docs/voyseracode/e2e-findings.md)."""
from dataclasses import replace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.agent_runtime.authority import (
    OperationGrant, RequestAuthority, active_request_authority, bind_request_authority, create_request_authority,
)
from src.turn_contract import requested_capabilities, vc_reconcile_selected


def _grants(text, workspace="C:/proj"):
    return {g.tool for g in create_request_authority(text, owner="admin", workspace=workspace).grants}


@pytest.mark.parametrize("text", [
    "Plan a Vite + React task board app in this empty folder with three columns",
    "build a todo app in react",
    "Start the Vite dev server in the background on port 5173 (npm run dev -- --port 5173)",
    "Use the Context7 MCP to look up the React docs for useSyncExternalStore",
])
def test_coding_requests_in_a_project_get_the_workspace_tools(text):
    assert requested_capabilities(text, [], workspace=True) == frozenset({"shell_files"})
    assert {"bash", "write_file", "read_file"} <= _grants(text)


@pytest.mark.parametrize("text,family", [
    ("list my scheduled tasks", "tasks"),
    ("remind me every morning to drink water", "tasks"),
    ("serve the qwen model with vllm on port 8000", "cookbook_admin"),
])
def test_personal_and_model_serving_requests_keep_their_families(text, family):
    assert family in requested_capabilities(text, [], workspace=True)


def test_without_a_project_the_original_routing_is_unchanged():
    assert requested_capabilities("build a todo app in react", [], workspace=False) != frozenset({"shell_files"})


def test_rerouted_requests_drop_personal_store_narrowing():
    shell = frozenset({"shell_files"})
    assert vc_reconcile_selected(shell, frozenset({"create_document"})) is None
    assert vc_reconcile_selected(shell, frozenset({"serve_model"})) is None
    assert vc_reconcile_selected(shell, frozenset({"bash"})) == frozenset({"bash"})
    assert vc_reconcile_selected(frozenset({"documents"}), frozenset({"create_document"})) == frozenset({"create_document"})


def test_narrowing_the_active_authority_keeps_exact_approval_admission():
    """The tool executor re-binds a policy-restricted copy of the same request; that copy must
    not count as an inherited (delegated) authority, or approved commands can never run."""
    parent = RequestAuthority.empty(owner="admin", session_id="s", workspace="")
    parent = replace(parent, grants=(OperationGrant("bash"),), inherited=False)
    with bind_request_authority(parent):
        narrowed = parent.restrict(None)
        with bind_request_authority(narrowed, narrows_active=True):
            assert active_request_authority().inherited is False
        with bind_request_authority(narrowed):
            assert active_request_authority().inherited is True


def test_workspace_browse_reports_a_missing_folder(tmp_path, monkeypatch):
    import routes.workspace_routes as wr
    monkeypatch.setattr(wr, "get_current_user", lambda request: "admin")
    monkeypatch.setattr(wr, "owner_is_admin_or_single_user", lambda owner: True)
    app = FastAPI()
    app.include_router(wr.setup_workspace_routes())
    client = TestClient(app)
    assert client.get("/api/workspace/browse", params={"path": str(tmp_path / "nope")}).json()["missing"] is True
    assert client.get("/api/workspace/browse", params={"path": str(tmp_path)}).json()["missing"] is False


def test_named_mcp_servers_are_offered(monkeypatch):
    import routes.chat_routes as cr
    import src.tool_utils as tu

    class Manager:
        _connections = {"c7": {"name": "Context7"}, "lk": {"name": "livekit-docs"}, "email": {"name": "Built-in: Email"}}

    monkeypatch.setattr(tu, "get_mcp_manager", lambda: Manager())
    schemas = [{"function": {"name": n}} for n in (
        "mcp__c7__query-docs", "mcp__lk__docs_search", "mcp__email__send_email", "bash")]
    assert cr._vc_named_mcp_tools("use Context7 for the docs", schemas) == {"mcp__c7__query-docs"}
    assert cr._vc_named_mcp_tools("check the LiveKit docs", schemas) == {"mcp__lk__docs_search"}
    assert cr._vc_named_mcp_tools("use an MCP for this", schemas) == {"mcp__c7__query-docs", "mcp__lk__docs_search"}
    assert cr._vc_named_mcp_tools("fix the bug", schemas) == frozenset()


def test_read_only_mcp_lookups_need_no_external_effect_disclosure(monkeypatch):
    import src.mcp_manager as mm
    import src.tool_utils as tu

    class Manager:
        _tools = {"lk": [{"name": "docs_search"}, {"name": "submit_docs_feedback"},
                         {"name": "query-docs", "annotations": {"readOnlyHint": False}}]}

    monkeypatch.setattr(tu, "get_mcp_manager", lambda: Manager())
    assert mm.mcp_full_tool_is_readonly("mcp__lk__docs_search") is True
    assert mm.mcp_full_tool_is_readonly("mcp__lk__submit_docs_feedback") is False
    assert mm.mcp_full_tool_is_readonly("mcp__lk__query-docs") is False
    assert mm.mcp_full_tool_is_readonly("bash") is False


def test_registration_refusals_read_as_plain_language():
    from src.mcp_manager import _friendly_http_mcp_error
    assert "only lets approved apps" in _friendly_http_mcp_error("Registration failed: 403 Forbidden")
    assert _friendly_http_mcp_error("boom") == "boom"


def test_containment_enforces_by_default():
    from src import containment
    assert containment.CONTAINMENT_MODE == containment.MODE_ENFORCING
