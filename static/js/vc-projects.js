// VoyseraCode "Projects" in the sidebar, under New Chat and Search: the folders you work in
// (the agent workspace) with the chats you started in each. Clicking a project makes it the
// workspace, switches to Agent mode and opens a new chat; clicking one of its chats opens it.
// Chats don't store their folder on the server, so the link is kept here in localStorage.

import workspaceModule from './workspace.js';
import { getCurrentSessionId } from './sessions.js';

const PROJECTS_KEY = 'vc-projects';
const CHATS_KEY = 'vc-project-chats';
const OPEN_KEY = 'vc-projects-open';
const MAX_PROJECTS = 12;

const ICON_FOLDER =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const ICON_PLUS =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const ICON_CHEVRON =
  '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>';

// Kept on disk by the server (/api/voyseracode/projects) so projects and their chats survive
// restarts and updates; this is the in-memory copy, saved back shortly after each change.
const store = { [PROJECTS_KEY]: [], [CHATS_KEY]: {}, [OPEN_KEY]: [] };
let saveTimer = null;

const read = (key, fallback) => store[key] ?? fallback;
const write = (key, value) => {
  store[key] = value;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fetch('/api/voyseracode/projects', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projects: store[PROJECTS_KEY], chats: store[CHATS_KEY], open: store[OPEN_KEY] }),
    }).catch(() => {});
  }, 400);
};

async function loadStore() {
  let data = {};
  try {
    const r = await fetch('/api/voyseracode/projects', { credentials: 'same-origin' });
    if (r.ok) data = await r.json();
  } catch { /* offline: start empty */ }
  store[PROJECTS_KEY] = Array.isArray(data.projects) ? data.projects : [];
  store[CHATS_KEY] = data.chats && typeof data.chats === 'object' ? data.chats : {};
  store[OPEN_KEY] = Array.isArray(data.open) ? data.open : [];
  // One-time move of projects saved by earlier builds in browser storage.
  if (!store[PROJECTS_KEY].length) {
    try {
      const legacy = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]');
      if (Array.isArray(legacy) && legacy.length) {
        store[CHATS_KEY] = JSON.parse(localStorage.getItem(CHATS_KEY) || '{}') || {};
        store[OPEN_KEY] = JSON.parse(localStorage.getItem(OPEN_KEY) || '[]') || [];
        write(PROJECTS_KEY, legacy);
      }
    } catch { /* nothing to migrate */ }
  }
}
const baseName = (p) => {
  const parts = String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || p;
};
const samePath = (a, b) => String(a || '').toLowerCase().replace(/[\\/]+$/, '') === String(b || '').toLowerCase().replace(/[\\/]+$/, '');

let defaultWorkspace = '';
let lastWorkspace = null;
let lastSession = null;

function projects() { return read(PROJECTS_KEY, []); }
function chats() { return read(CHATS_KEY, {}); }
function openSet() { return new Set(read(OPEN_KEY, [])); }

function addProject(path) {
  if (!path || samePath(path, defaultWorkspace)) return;
  const list = projects().filter((p) => !samePath(p.path, path));
  list.unshift({ path, name: baseName(path) });
  write(PROJECTS_KEY, list.slice(0, MAX_PROJECTS));
}

function removeProject(path) {
  write(PROJECTS_KEY, projects().filter((p) => !samePath(p.path, path)));
  const map = chats();
  for (const [sid, p] of Object.entries(map)) if (samePath(p, path)) delete map[sid];
  write(CHATS_KEY, map);
  if (samePath(workspaceModule.getWorkspace(), path)) workspaceModule.clearWorkspace();
  render();
}

function isAgentMode() {
  try { return (JSON.parse(localStorage.getItem('odysseus-toggles') || '{}').mode || 'chat') === 'agent'; } catch { return false; }
}

function openProject(path) {
  workspaceModule.setWorkspace(path);
  window.__odysseusSetChatMode?.('agent');
  addProject(path);
  const open = openSet();
  open.add(path);
  write(OPEN_KEY, [...open]);
  document.getElementById('sidebar-new-chat-btn')?.click();
  render();
}

function openChat(path, sid) {
  workspaceModule.setWorkspace(path);
  window.__odysseusSetChatMode?.('agent');
  document.querySelector(`#session-list .list-item[data-session-id="${CSS.escape(sid)}"]`)?.click();
  render();
}

function chatTitle(sid) {
  const row = document.querySelector(`#session-list .list-item[data-session-id="${CSS.escape(sid)}"]`);
  if (!row) return null;
  return (row.querySelector('.grow')?.textContent || '').trim();
}

function section() {
  let el = document.getElementById('vc-projects-section');
  if (el) return el;
  const anchor = document.getElementById('sidebar-search-btn');
  if (!anchor) return null;
  el = document.createElement('div');
  el.id = 'vc-projects-section';
  el.className = 'section vc-projects';
  el.innerHTML = `
    <div class="section-header-flex vc-projects-head">
      <span class="section-title">${ICON_FOLDER}<span class="section-title-label">Projects</span></span>
      <button type="button" class="section-header-btn vc-projects-add" title="Open a project folder" aria-label="Open a project folder">${ICON_PLUS}</button>
    </div>
    <div class="vc-projects-list"></div>`;
  anchor.after(el);
  el.querySelector('.vc-projects-add').addEventListener('click', (e) => {
    e.stopPropagation();
    window.__odysseusSetChatMode?.('agent');
    workspaceModule.openWorkspaceBrowser();
  });
  return el;
}

function render() {
  const el = section();
  if (!el) return;
  const list = el.querySelector('.vc-projects-list');
  const current = workspaceModule.getWorkspace();
  const map = chats();
  const open = openSet();
  const activeSid = String(getCurrentSessionId() || '');
  list.replaceChildren();
  const items = projects();
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'vc-projects-empty';
    empty.textContent = 'Open a folder to work on it with the agent.';
    list.append(empty);
    return;
  }
  for (const p of items) {
    const row = document.createElement('div');
    row.className = 'list-item vc-project';
    row.classList.toggle('active', samePath(p.path, current));
    row.title = p.path;
    const ids = Object.keys(map).filter((sid) => samePath(map[sid], p.path)).reverse();
    const isOpen = open.has(p.path) || samePath(p.path, current);
    row.innerHTML = `<button type="button" class="vc-project-caret${isOpen ? ' open' : ''}" aria-label="Show chats">${ICON_CHEVRON}</button>${ICON_FOLDER}<span class="grow vc-project-name"></span><button type="button" class="vc-project-remove" aria-label="Remove project" title="Remove from Projects">×</button>`;
    row.querySelector('.vc-project-name').textContent = p.name;
    row.addEventListener('click', () => openProject(p.path));
    row.querySelector('.vc-project-caret').addEventListener('click', (e) => {
      e.stopPropagation();
      const s = openSet();
      if (s.has(p.path)) s.delete(p.path); else s.add(p.path);
      write(OPEN_KEY, [...s]);
      render();
    });
    row.querySelector('.vc-project-remove').addEventListener('click', (e) => {
      e.stopPropagation();
      removeProject(p.path);
    });
    list.append(row);
    if (!isOpen) continue;
    let shown = 0;
    for (const sid of ids) {
      const title = chatTitle(sid);
      if (title === null) continue;
      const c = document.createElement('div');
      c.className = 'list-item vc-project-chat';
      c.classList.toggle('active', sid === activeSid);
      c.textContent = title || 'New chat';
      c.dir = 'auto';
      c.title = title;
      c.addEventListener('click', () => openChat(p.path, sid));
      list.append(c);
      if (++shown >= 8) break;
    }
    if (!shown) {
      const hint = document.createElement('div');
      hint.className = 'vc-project-chat vc-project-hint';
      hint.textContent = 'No chats yet';
      list.append(hint);
    }
  }
}

// Picks up workspace changes from anywhere (pill, /workspace, this list) and links the open
// chat to the active project once it has an id.
function tick() {
  const ws = workspaceModule.getWorkspace();
  const sid = String(getCurrentSessionId() || '');
  let changed = false;
  if (ws !== lastWorkspace) {
    lastWorkspace = ws;
    if (ws && isAgentMode()) addProject(ws);
    changed = true;
  }
  if (sid && ws && isAgentMode() && !samePath(ws, defaultWorkspace)) {
    const map = chats();
    if (!map[sid]) {
      map[sid] = ws;
      write(CHATS_KEY, map);
      changed = true;
    }
  }
  if (sid !== lastSession) {
    lastSession = sid;
    changed = true;
  }
  if (changed) render();
}

async function init() {
  await loadStore();
  try {
    const r = await fetch('/api/workspace/default', { credentials: 'same-origin' });
    if (r.ok) defaultWorkspace = (await r.json()).path || '';
  } catch { /* not admin */ }
  render();
  setInterval(tick, 1500);
  window.addEventListener('odysseus:workspace-changed', () => tick());
  // Chat titles arrive after the list renders; refresh when it changes.
  const listEl = document.getElementById('session-list');
  if (listEl) new MutationObserver(() => render()).observe(listEl, { childList: true, subtree: true, characterData: true });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
