# src/desktop_defaults.py
"""Defaults for the VoyseraCode desktop build, applied before the app imports.

Only fills what the environment hasn't set, so a power user's .env still wins.
"""

import os

DESKTOP_DEFAULTS = {
    # No Chroma service on a desktop: keep vectors in the data directory.
    "CHROMADB_MODE": "embedded",
    # Free search from the user's own connection; no SearXNG to run.
    "ODYSSEUS_SEARCH_PROVIDER": "duckduckgo",
    # The app listens on this computer only, with sign-in on.
    "APP_BIND": "127.0.0.1",
    "AUTH_ENABLED": "true",
    "LOCALHOST_BYPASS": "false",
}


def apply() -> None:
    for key, value in DESKTOP_DEFAULTS.items():
        os.environ.setdefault(key, value)
