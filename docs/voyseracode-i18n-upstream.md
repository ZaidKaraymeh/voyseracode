# Proposal for Odysseus: interface translation and right-to-left support

Draft issue for `odysseus-dev/odysseus` (feature proposal process). Not posted yet.

---

**Title:** Feature proposal: translatable UI with right-to-left (Arabic) support

**Problem.** Every UI string is English text inside `static/index.html` and `static/js/*`. People who
work in Arabic, Persian, Urdu or Hebrew get no translated interface, and mixed-direction chat text
(an Arabic question with English code) renders in one direction only.

**What we built in a downstream fork (VoyseraCode), happy to upstream:**

1. `static/js/i18n.js` (~200 lines, no dependencies): picks the language (saved choice, else the
   browser's), sets `<html lang dir>`, and translates text nodes plus `placeholder`/`title`/
   `aria-label` from a catalog keyed by the existing English strings, so no markup changes are
   needed to start. A `MutationObserver` translates UI added later; originals are kept, so text
   the app updates is re-translated rather than lost. Chat messages (except their action buttons),
   code, editors and inputs are never touched; `[data-no-i18n]` opts anything else out.
2. Bidi for messages: every paragraph, list item, heading and table cell in `.msg` gets
   `dir="auto"`, so Arabic and English each read in their own direction; `pre` is forced `ltr`.
3. `static/js/i18n/<lang>.js` catalogs (Arabic today: ~270 strings covering navigation, chat,
   models, memory, skills, the main settings and login) plus a few regex patterns for strings
   built at runtime (`Message <brand>...`).
4. `static/css/vc-i18n.css`: an Arabic font face (IBM Plex Sans Arabic, OFL, bundled for offline
   use), `ltr` code everywhere, logical properties for lists/quotes in messages.
5. A `t('English text')` helper for new code.

**Why this shape:** it lands without touching hundreds of call sites, keeps English as the source
of truth (missing strings just stay English), and can migrate to keyed strings (`data-i18n`)
screen by screen later.

**Asks:** agreement on the approach and file locations; a `data-i18n` convention for new code;
a language picker in Settings → Appearance (we currently switch from our own menu).
