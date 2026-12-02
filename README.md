# VoyseraCode

**Arabic-first AI on your computer.** VoyseraCode is a desktop AI workspace (chat, agents, MCP tools,
deep research, documents, notes) with Chinese frontier models such as DeepSeek and Qwen built in, sold
on monthly credit plans. Made in Bahrain for the Middle East and the world.

- Website and download: **https://code.voysera.si**
- Account, plans and usage: https://app.code.voysera.si
- Model gateway (OpenAI- and Anthropic-compatible): `https://api.code.voysera.si/v1`

<div dir="rtl" lang="ar">

## فويسيرا كود

**ذكاء اصطناعي بالعربية أولًا على جهازك.** فويسيرا كود مساحة عمل ذكاء اصطناعي لسطح المكتب: محادثة،
وكلاء، أدوات MCP، بحث معمّق، مستندات وملاحظات، مع نماذج مثل DeepSeek وQwen جاهزة للاستخدام، وخطط شهرية
بالرصيد. صُنع في البحرين للشرق الأوسط والعالم. نزّله من **https://code.voysera.si**.

</div>

## What this fork changes

VoyseraCode is a fork of [Odysseus](https://github.com/odysseus-dev/odysseus) by its contributors,
tracking upstream `main`. The changes are kept small so upstream fixes merge cleanly every week
(`.github/workflows/voyseracode-sync.yml`):

| Change | Where |
| --- | --- |
| Sign in with VoyseraCode (authorization code + PKCE), device key stored encrypted on a model endpoint | `src/voyseracode.py`, `routes/voyseracode_routes.py`, `app.py` |
| Usage purpose header and User-Agent on gateway calls | `src/endpoint_resolver.py`, `src/llm_core.py` |
| Credit chip, sign-in button, language switch, about + source link | `static/js/voyseracode.js`, `static/index.html` |
| Arabic interface, right-to-left, per-paragraph bidi in messages | `static/js/i18n.js`, `static/js/i18n/ar.js`, `static/css/vc-i18n.css`, `static/fonts/ibm-plex-sans-arabic/` |
| Desktop auto sign-in (per-launch token) | `routes/voyseracode_routes.py` (`/launch`) |
| Desktop defaults: embedded vector store, DuckDuckGo search, loopback + auth | `src/desktop_defaults.py`, `src/chroma_client.py`, `launcher.py` |
| Desktop shell (Tauri), installers, auto-update | `desktop/` |

Everything else (local models, your own API keys, MCP, shell, files) works as in Odysseus.

## Build from source

```bash
git clone --branch voyseracode https://github.com/ZaidKaraymeh/voyseracode.git
cd voyseracode
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python setup.py
VOYSERACODE_SIDECAR= python launcher.py   # http://127.0.0.1:7011
```

## License

AGPL-3.0-or-later, like Odysseus (see [LICENSE](LICENSE) and [ACKNOWLEDGMENTS.md](ACKNOWLEDGMENTS.md)).
Every VoyseraCode release links to the exact source it was built from. "Odysseus" belongs to its
project; VoyseraCode is not affiliated with or endorsed by the Odysseus maintainers.

---

*The upstream Odysseus README follows.*

<p align="center">
  <img src="assets/branding/odysseus-wordmark.png" alt="Odysseus" width="238">
</p>

<p align="center">
  A self-hosted AI workspace for chat, agents, research, documents, email, notes, calendar, and local model workflows.
</p>

<p align="center">
  <a href="#quick-start">Quick Start</a> ·
  <a href="website/setup.md">Setup Guide</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="ROADMAP.md">Roadmap</a>
</p>

<p align="center">
  <a href="https://repology.org/project/odysseus-ai/versions"><img src="https://repology.org/badge/vertical-allrepos/odysseus-ai.svg" alt="Packaging status"></a>
</p>

<p align="center">
  <img src="assets/branding/odysseus-browser.jpg" alt="Odysseus interface">
</p>

---

## Quick Start

> `dev` is the default branch and gets the newest changes first. Use [`main`](https://github.com/odysseus-dev/odysseus/tree/main) if you want the more curated branch.

```bash
git clone https://github.com/odysseus-dev/odysseus.git
cd odysseus
cp .env.example .env
docker compose up -d --build
```

Open `http://localhost:7011` when the containers are healthy. The first admin password is printed in `docker compose logs odysseus`.

The compose files pull the official multi-arch image `ghcr.io/odysseus-dev/odysseus` (published by CI on every push to `main` and `dev`) and only build locally if the pull fails — so this also works on hosts without a build toolchain, e.g. as a [Portainer](https://www.portainer.io/) stack.

**Production deployments:** pin the immutable tag instead of `:latest`. `:latest` and bare `:X.Y.Z` tags move on every push to `main`, but `:X.Y.Z-<sha>` (e.g. `1.0.2-7c8070f`) always refers to one specific build:

```bash
ODYSSEUS_IMAGE=ghcr.io/odysseus-dev/odysseus:1.0.2-7c8070f docker compose up -d
```

Native installs, GPU notes, Windows/macOS instructions, HTTPS, and configuration live in the [setup guide](website/setup.md).

## Features

- **Chat + Agents** — local/API models, tools, MCP, files, shell, skills, and memory.
- **Cookbook** — hardware-aware model recommendations, downloads, and serving.
- **Deep Research** — multi-step web research with source reading and report generation.
- **Compare** — blind side-by-side model testing and synthesis.
- **Documents** — writing-first editor with AI edits, suggestions, Markdown, HTML, CSV, and syntax highlighting.
- **Email** — IMAP/SMTP inbox with triage, tags, summaries, reminders, and reply drafts.
- **Notes, Tasks + Calendar** — reminders, todos, scheduled agent tasks, and CalDAV sync.
- **Extras** — gallery/image editor, themes, uploads, web search, presets, sessions, and 2FA.

## Demo

A full hover-to-play tour lives on the [Odysseus landing page](https://odysseus-dev.github.io/odysseus/). Its source lives under [`website/`](website/).

## Contributing

Help is welcome. The best entry points are fresh-install testing, provider setup bugs, mobile/editor polish, docs, and small focused refactors. See [CONTRIBUTING.md](CONTRIBUTING.md) and [ROADMAP.md](ROADMAP.md).

## Security

Odysseus is a self-hosted workspace with powerful local tools. Keep auth enabled, keep private data out of Git, and do not expose raw model/service ports publicly.

- Keep `AUTH_ENABLED=true` for any network-accessible deployment.
- Keep `LOCALHOST_BYPASS=false` outside local development.

Deployment details are in the [setup guide](website/setup.md#security-notes).

## Community & Growth

<p align="center">
  <a href="https://trendshift.io/repositories/43167">
      <a href="https://trendshift.io/repositories/43167?utm_source=trendshift-badge&amp;utm_medium=badge&amp;utm_campaign=badge-trendshift-43167" target="_blank" rel="noopener noreferrer"><img src="https://trendshift.io/api/badge/trendshift/repositories/43167/monthly" alt="odysseus-dev%2Fodysseus | Trendshift" width="230"/></a>
  </a>
</p>

<p align="center">
  <a href="https://star-history.dera.page/#odysseus-dev/odysseus&type=date&legend=top-left">
    <picture>
      <source
        media="(prefers-color-scheme: dark)"
        srcset="https://star-history.dera.page/svg?repos=odysseus-dev/odysseus&type=date&theme=dark&legend=top-left"
      />
      <source
        media="(prefers-color-scheme: light)"
        srcset="https://star-history.dera.page/svg?repos=odysseus-dev/odysseus&type=date&legend=top-left"
      />
      <img
        src="https://star-history.dera.page/svg?repos=odysseus-dev/odysseus&type=date&legend=top-left"
        alt="Odysseus GitHub star history"
        width="100%"
      />
    </picture>
  </a>
</p>

## License

AGPL-3.0-or-later -- see [LICENSE](LICENSE) and [ACKNOWLEDGMENTS.md](ACKNOWLEDGMENTS.md).
