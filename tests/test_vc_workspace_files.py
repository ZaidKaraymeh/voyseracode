"""Project Files pane: /api/workspace/tree and /api/workspace/file stay inside the project."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

import routes.workspace_routes as wr


def _client(monkeypatch, admin=True):
    monkeypatch.setattr(wr, "get_current_user", lambda request: "admin")
    monkeypatch.setattr(wr, "owner_is_admin_or_single_user", lambda owner: admin)
    app = FastAPI()
    app.include_router(wr.setup_workspace_routes())
    return TestClient(app)


def _project(tmp_path):
    root = tmp_path / "proj"
    (root / "src").mkdir(parents=True)
    (root / ".git").mkdir()
    (root / "src" / "main.py").write_bytes(b"print('hi')\n")
    (root / "README.md").write_text("# Demo\n", encoding="utf-8")
    (root / "logo.bin").write_bytes(b"\x89PNG\x00\x00data")
    return root


def test_tree_lists_folders_first_and_hides_git(tmp_path, monkeypatch):
    root = _project(tmp_path)
    data = _client(monkeypatch).get("/api/workspace/tree", params={"root": str(root)}).json()
    assert [e["name"] for e in data["entries"]] == ["src", "logo.bin", "README.md"]
    sub = _client(monkeypatch).get("/api/workspace/tree", params={"root": str(root), "path": "src"}).json()
    assert sub["entries"] == [{"name": "main.py", "path": "src/main.py", "dir": False, "size": 12}]


def test_file_preview_and_binary_flag(tmp_path, monkeypatch):
    root = _project(tmp_path)
    client = _client(monkeypatch)
    text = client.get("/api/workspace/file", params={"root": str(root), "path": "src/main.py"}).json()
    assert text["text"] == "print('hi')\n" and text["binary"] is False
    binary = client.get("/api/workspace/file", params={"root": str(root), "path": "logo.bin"}).json()
    assert binary["binary"] is True and binary["text"] == ""


def test_paths_outside_the_project_are_refused(tmp_path, monkeypatch):
    root = _project(tmp_path)
    (tmp_path / "secret.txt").write_text("nope", encoding="utf-8")
    client = _client(monkeypatch)
    r = client.get("/api/workspace/file", params={"root": str(root), "path": "../secret.txt"})
    assert r.status_code == 400
    assert client.get("/api/workspace/tree", params={"root": str(root), "path": "../.."}).status_code == 400


def test_non_admins_cannot_read_project_files(tmp_path, monkeypatch):
    root = _project(tmp_path)
    r = _client(monkeypatch, admin=False).get("/api/workspace/tree", params={"root": str(root)})
    assert r.status_code == 403
