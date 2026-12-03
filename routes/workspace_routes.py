"""Workspace API - browse server directories to pick a tool workspace folder."""
import os
from fastapi import APIRouter, Request, HTTPException, Query

from src.auth_helpers import get_current_user
from src.tool_security import owner_is_admin_or_single_user

# Cap entries returned per directory (mirrors filesystem_tools._CODENAV_MAX_HITS).
# A huge directory shouldn't dump thousands of rows into the picker; the user can
# type/paste a path to jump straight in instead.
_MAX_BROWSE_DIRS = 500
# Tool caches left out of the project Files pane.
_TREE_HIDDEN = {
    ".git", ".DS_Store", "__pycache__", ".mypy_cache", ".pytest_cache", ".ruff_cache", ".hypothesis",
}


def setup_workspace_routes():
    router = APIRouter(prefix="/api/workspace", tags=["workspace"])

    @router.get("/browse")
    def browse(request: Request, path: str = Query(default="")):
        """List subdirectories of `path` (default: home) so the UI can navigate
        the server filesystem and pick a workspace folder. Directories only.

        ADMIN-ONLY: this enumerates the server filesystem, so it is gated the
        same way the file/shell tools are (read_file/write_file/bash are in
        NON_ADMIN_BLOCKED_TOOLS). A non-admin who can't use those tools must not
        be able to map the host's directory tree either.
        """
        owner = get_current_user(request)
        if not owner_is_admin_or_single_user(owner):
            raise HTTPException(status_code=403, detail="Workspace browsing is admin-only")

        # Resolve symlinks so the reported path is canonical and the UI navigates
        # real directories (defends against symlink games in displayed paths).
        target = os.path.realpath(os.path.expanduser(path.strip() or "~"))
        missing = not os.path.isdir(target)
        if missing:
            target = os.path.realpath(os.path.expanduser("~"))

        dirs = []
        try:
            with os.scandir(target) as it:
                for entry in it:
                    try:
                        # Don't follow symlinks when classifying - a symlinked
                        # dir is skipped rather than letting the browser wander
                        # off via a link. Hidden entries are omitted.
                        if entry.is_dir(follow_symlinks=False) and not entry.name.startswith("."):
                            # Build the child path server-side with os.path.join
                            # so it's correct on Windows (backslashes) and Linux.
                            dirs.append({"name": entry.name, "path": os.path.join(target, entry.name)})
                    except OSError:
                        continue
        except (PermissionError, OSError):
            dirs = []

        dirs_sorted = sorted(dirs, key=lambda d: d["name"].lower())
        truncated = len(dirs_sorted) > _MAX_BROWSE_DIRS
        parent = os.path.dirname(target)
        from src.tool_execution import vet_workspace
        return {
            "path": target,
            "parent": parent if parent and parent != target else None,
            "dirs": dirs_sorted[:_MAX_BROWSE_DIRS],
            "truncated": truncated,
            # The requested path didn't exist; this listing is the home-folder fallback.
            "missing": bool(missing and path.strip()),
            # Whether this directory may be bound as a workspace (filesystem
            # roots and sensitive dirs may be browsed through but not chosen).
            "selectable": vet_workspace(target) is not None,
        }

    @router.get("/vet")
    def vet(request: Request, path: str = Query(default="")):
        """Validate a workspace path without binding it.

        The UI calls this before persisting a manually typed path (/workspace
        set) so a typo, file path, deleted folder, sensitive dir, or filesystem
        root is rejected up front with the canonical path returned on success,
        instead of being stored client-side and silently dropped at chat time.
        Admin-gated like /browse: it confirms path existence on the host.
        """
        owner = get_current_user(request)
        if not owner_is_admin_or_single_user(owner):
            raise HTTPException(status_code=403, detail="Workspace selection is admin-only")
        from src.tool_execution import vet_workspace
        resolved = vet_workspace(path)
        return {"ok": resolved is not None, "path": resolved}

    def _project_path(owner: str, root: str, rel: str):
        """Resolve `rel` inside the vetted project `root`; refuses escapes and sensitive paths."""
        if not owner_is_admin_or_single_user(owner):
            raise HTTPException(status_code=403, detail="Project files are admin-only")
        from src.tool_execution import _is_denied_tool_path, _is_sensitive_path, vet_workspace
        base = vet_workspace(root)
        if not base:
            raise HTTPException(status_code=400, detail="Not a usable project folder")
        target = os.path.realpath(os.path.join(base, (rel or "").lstrip("/\\")))
        if os.path.commonpath([os.path.normcase(base), os.path.normcase(target)]) != os.path.normcase(base):
            raise HTTPException(status_code=400, detail="Path is outside the project")
        if target != base and (_is_sensitive_path(target) or _is_denied_tool_path(target)):
            raise HTTPException(status_code=403, detail="This path is protected")
        return base, target

    @router.get("/tree")
    def tree(request: Request, root: str = Query(default=""), path: str = Query(default="")):
        """One directory level of a project for the Files pane (folders first, .git hidden)."""
        base, target = _project_path(get_current_user(request), root, path)
        if not os.path.isdir(target):
            raise HTTPException(status_code=404, detail="Folder not found")
        from src.tool_execution import _is_sensitive_path
        entries = []
        try:
            with os.scandir(target) as it:
                for entry in it:
                    if entry.name in _TREE_HIDDEN or _is_sensitive_path(entry.path):
                        continue
                    try:
                        is_dir = entry.is_dir(follow_symlinks=False)
                        size = 0 if is_dir else entry.stat(follow_symlinks=False).st_size
                    except OSError:
                        continue
                    entries.append({
                        "name": entry.name,
                        "path": os.path.relpath(entry.path, base).replace("\\", "/"),
                        "dir": is_dir,
                        "size": size,
                    })
        except (PermissionError, OSError):
            entries = []
        entries.sort(key=lambda e: (not e["dir"], e["name"].lower()))
        return {
            "root": base,
            "path": os.path.relpath(target, base).replace("\\", "/") if target != base else "",
            "entries": entries[:_MAX_BROWSE_DIRS],
            "truncated": len(entries) > _MAX_BROWSE_DIRS,
        }

    @router.get("/file")
    def file(request: Request, root: str = Query(default=""), path: str = Query(default="")):
        """Text preview of a project file for the Files pane (first 512 KB; binaries are flagged)."""
        base, target = _project_path(get_current_user(request), root, path)
        if not os.path.isfile(target):
            raise HTTPException(status_code=404, detail="File not found")
        limit = 512 * 1024
        size = os.path.getsize(target)
        with open(target, "rb") as fh:
            data = fh.read(limit)
        rel = os.path.relpath(target, base).replace("\\", "/")
        if b"\x00" in data[:8192]:
            return {"path": rel, "size": size, "binary": True, "text": "", "truncated": False}
        return {
            "path": rel,
            "size": size,
            "binary": False,
            "text": data.decode("utf-8", errors="replace"),
            "truncated": size > limit,
        }

    @router.get("/default")
    def default_workspace(request: Request):
        """Return the explicitly configured backend workspace, if usable.

        WebUI has no local launch directory: it runs against this backend's
        filesystem. An explicit default gives it the same zero-setup behavior
        as TUI while keeping workspace access opt-in and server-vetted.
        """
        owner = get_current_user(request)
        if not owner_is_admin_or_single_user(owner):
            raise HTTPException(status_code=403, detail="Workspace default is admin-only")

        configured = os.environ.get("ODYSSEUS_WORKSPACE_DEFAULT", "").strip()
        if not configured:
            return {"ok": False, "path": None}

        from src.tool_execution import vet_workspace
        from src.workspace_paths import backend_workspace_path

        resolved = vet_workspace(backend_workspace_path(configured))
        return {"ok": resolved is not None, "path": resolved}

    return router
