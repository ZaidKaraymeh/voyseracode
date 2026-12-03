// Right pane for the open project: a Files tab (folder tree + read-only code viewer) and a Browser tab
// (preview a local dev server or a web page). Reads files through /api/workspace/tree and /file
// (routes/workspace_routes.py); the project is the active workspace (static/js/workspace.js).

import workspaceModule from './workspace.js';

const LS = 'vc-pane';
const MIN_W = 300;
const QUICK_PORTS = [3000, 5173, 8000, 8080];

const ICON_PANE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>';
const ICON_FOLDER = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const ICON_FILE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
const ICON_CHEVRON = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>';
const ICON_RELOAD = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>';
const ICON_EXTERNAL = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';
const ICON_CLOSE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';

const state = Object.assign(
  { open: false, tab: 'files', width: 460, url: 'http://localhost:3000' },
  (() => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (_) { return {}; } })(),
);
const save = () => localStorage.setItem(LS, JSON.stringify(state));

let pane = null;
let root = '';
let selected = '';
const expanded = new Set();

function el(tag, cls, html) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (html) node.innerHTML = html;
  return node;
}

function openExternal(url) {
  const tauri = globalThis.__TAURI__;
  if (tauri?.opener?.openUrl) return tauri.opener.openUrl(url);
  window.open(url, '_blank', 'noopener');
  return undefined;
}

async function getJSON(path, params) {
  const r = await fetch(`/api/workspace/${path}?${new URLSearchParams(params)}`, { credentials: 'same-origin' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || `HTTP ${r.status}`);
  return data;
}

function build() {
  pane = el('aside', 'vc-pane');
  pane.id = 'vc-pane';
  pane.innerHTML = `
    <div class="vc-pane-resize" title="Drag to resize"></div>
    <div class="vc-pane-tabs">
      <button type="button" class="vc-pane-tab" data-tab="files">Files</button>
      <button type="button" class="vc-pane-tab" data-tab="browser">Browser</button>
      <span class="vc-pane-spacer"></span>
      <button type="button" class="vc-pane-icon vc-pane-close" title="Close panel" aria-label="Close panel">${ICON_CLOSE}</button>
    </div>
    <div class="vc-pane-body" data-body="files">
      <div class="vc-files-head"><span class="vc-files-root"></span><button type="button" class="vc-pane-icon vc-files-refresh" title="Refresh" aria-label="Refresh">${ICON_RELOAD}</button></div>
      <div class="vc-tree"></div>
      <div class="vc-viewer" hidden>
        <div class="vc-viewer-head"><span class="vc-viewer-path"></span><button type="button" class="vc-viewer-add">Add to chat</button></div>
        <pre class="vc-viewer-code"><code></code></pre>
      </div>
    </div>
    <div class="vc-pane-body" data-body="browser">
      <form class="vc-urlbar">
        <button type="button" class="vc-pane-icon vc-browser-reload" title="Reload" aria-label="Reload">${ICON_RELOAD}</button>
        <input class="vc-url" type="text" spellcheck="false" autocomplete="off" aria-label="Address">
        <button type="button" class="vc-pane-icon vc-browser-external" title="Open in your browser" aria-label="Open in your browser">${ICON_EXTERNAL}</button>
      </form>
      <div class="vc-ports"></div>
      <iframe class="vc-frame" title="Preview" referrerpolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"></iframe>
      <div class="vc-frame-note">Sites that block embedding stay blank here; open them in your browser.</div>
    </div>`;
  document.body.appendChild(pane);

  pane.querySelectorAll('.vc-pane-tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  pane.querySelector('.vc-pane-close').addEventListener('click', () => setOpen(false));
  pane.querySelector('.vc-files-refresh').addEventListener('click', () => renderTree(true));
  pane.querySelector('.vc-viewer-add').addEventListener('click', addToChat);

  const form = pane.querySelector('.vc-urlbar');
  const input = pane.querySelector('.vc-url');
  form.addEventListener('submit', (e) => { e.preventDefault(); navigate(input.value); });
  pane.querySelector('.vc-browser-reload').addEventListener('click', () => navigate(state.url, true));
  pane.querySelector('.vc-browser-external').addEventListener('click', () => openExternal(state.url));
  const ports = pane.querySelector('.vc-ports');
  for (const port of QUICK_PORTS) {
    const chip = el('button', 'vc-port');
    chip.type = 'button';
    chip.textContent = `localhost:${port}`;
    chip.addEventListener('click', () => navigate(`http://localhost:${port}`));
    ports.append(chip);
  }

  const grip = pane.querySelector('.vc-pane-resize');
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add('vc-pane-resizing');
    const rtl = document.documentElement.dir === 'rtl';
    const move = (ev) => {
      const w = rtl ? ev.clientX : window.innerWidth - ev.clientX;
      state.width = Math.round(Math.min(Math.max(w, MIN_W), window.innerWidth * 0.7));
      applyWidth();
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      document.body.classList.remove('vc-pane-resizing');
      save();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up, { once: true });
  });
}

function applyWidth() {
  document.documentElement.style.setProperty('--vc-pane-w', `${state.open ? state.width : 0}px`);
}

function setOpen(open) {
  state.open = open;
  save();
  if (open && !pane) build();
  document.body.classList.toggle('vc-pane-open', open);
  document.getElementById('vc-pane-toggle')?.classList.toggle('active', open);
  applyWidth();
  if (open) setTab(state.tab);
}

function setTab(tab) {
  state.tab = tab;
  save();
  pane.querySelectorAll('.vc-pane-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  pane.querySelectorAll('.vc-pane-body').forEach((b) => { b.hidden = b.dataset.body !== tab; });
  if (tab === 'files') renderTree();
  else if (!pane.querySelector('.vc-frame').src) navigate(state.url);
}

// ---- Files ----

async function renderTree(force = false) {
  const ws = workspaceModule.getWorkspace() || '';
  if (ws !== root) {
    root = ws;
    expanded.clear();
    selected = '';
    pane.querySelector('.vc-viewer').hidden = true;
  } else if (!force && pane.querySelector('.vc-tree').childElementCount) {
    return;
  }
  const tree = pane.querySelector('.vc-tree');
  pane.querySelector('.vc-files-root').textContent = root ? root.split(/[\\/]/).filter(Boolean).pop() : '';
  pane.querySelector('.vc-files-root').title = root;
  tree.replaceChildren();
  if (!root) {
    tree.append(el('div', 'vc-pane-empty', 'Open a project to see its files.'));
    return;
  }
  await renderLevel(tree, '', 0);
}

async function renderLevel(container, rel, depth) {
  let data;
  try {
    data = await getJSON('tree', { root, path: rel });
  } catch (e) {
    container.append(el('div', 'vc-pane-empty', ''));
    container.lastChild.textContent = e.message;
    return;
  }
  for (const entry of data.entries) {
    const row = el('div', `vc-node${entry.dir ? ' vc-dir' : ''}`);
    row.style.paddingInlineStart = `${8 + depth * 14}px`;
    row.title = entry.path;
    const caret = el('span', `vc-node-caret${expanded.has(entry.path) ? ' open' : ''}`, entry.dir ? ICON_CHEVRON : '');
    const name = el('span', 'vc-node-name');
    name.textContent = entry.name;
    row.append(caret, el('span', 'vc-node-icon', entry.dir ? ICON_FOLDER : ICON_FILE), name);
    row.classList.toggle('active', entry.path === selected);
    container.append(row);
    if (entry.dir) {
      const kids = el('div', 'vc-node-kids');
      container.append(kids);
      const toggle = async () => {
        if (expanded.has(entry.path)) {
          expanded.delete(entry.path);
          kids.replaceChildren();
          caret.classList.remove('open');
        } else {
          expanded.add(entry.path);
          caret.classList.add('open');
          await renderLevel(kids, entry.path, depth + 1);
        }
      };
      row.addEventListener('click', toggle);
      if (expanded.has(entry.path)) renderLevel(kids, entry.path, depth + 1);
    } else {
      row.addEventListener('click', () => {
        pane.querySelectorAll('.vc-node.active').forEach((n) => n.classList.remove('active'));
        row.classList.add('active');
        openFile(entry.path);
      });
    }
  }
  if (data.truncated) container.append(el('div', 'vc-pane-empty', 'Showing the first 500 entries.'));
}

async function openFile(rel) {
  selected = rel;
  const viewer = pane.querySelector('.vc-viewer');
  const code = viewer.querySelector('code');
  viewer.hidden = false;
  viewer.querySelector('.vc-viewer-path').textContent = rel;
  code.className = '';
  code.textContent = '…';
  try {
    const data = await getJSON('file', { root, path: rel });
    if (data.binary) {
      code.textContent = 'Binary file, not shown.';
      return;
    }
    const text = data.truncated ? `${data.text}\n\n… (first 512 KB of ${Math.round(data.size / 1024)} KB)` : data.text;
    const ext = (rel.split('.').pop() || '').toLowerCase();
    const hljs = window.hljs;
    const known = hljs?.getLanguage(ext) ? ext : null;
    if (known && text.length < 200_000) {
      code.innerHTML = hljs.highlight(text, { language: known, ignoreIllegals: true }).value;
      code.className = 'hljs';
    } else if (hljs && text.length < 50_000) {
      code.innerHTML = hljs.highlightAuto(text).value;
      code.className = 'hljs';
    } else {
      code.textContent = text;
    }
  } catch (e) {
    code.textContent = e.message;
  }
}

function addToChat() {
  const input = document.getElementById('message');
  if (!input || !selected) return;
  const ref = `\`${selected}\``;
  input.value = input.value ? `${input.value.replace(/\s*$/, '')} ${ref} ` : `${ref} `;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
}

// ---- Browser ----

function normalizeUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return state.url;
  if (/^\d{2,5}$/.test(value)) return `http://localhost:${value}`;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return value;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(value)) return `http://${value}`;
  return `https://${value}`;
}

function navigate(raw, reload = false) {
  const url = normalizeUrl(raw);
  if (!/^https?:/i.test(url)) return;
  state.url = url;
  save();
  pane.querySelector('.vc-url').value = url;
  const frame = pane.querySelector('.vc-frame');
  if (reload && frame.src === url) frame.src = 'about:blank';
  setTimeout(() => { frame.src = url; }, reload ? 30 : 0);
}

// ---- Toggle ----

function init() {
  if (document.getElementById('vc-pane-toggle')) return;
  const toggle = el('button', 'vc-pane-toggle', ICON_PANE);
  toggle.id = 'vc-pane-toggle';
  toggle.type = 'button';
  toggle.title = 'Files and browser (Ctrl+Alt+B)';
  toggle.setAttribute('aria-label', 'Files and browser');
  toggle.addEventListener('click', () => setOpen(!state.open));
  document.body.appendChild(toggle);
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      setOpen(!state.open);
    }
  });
  // Follow project switches made from the sidebar or the workspace pill.
  window.addEventListener('odysseus:workspace-changed', () => {
    if (state.open && state.tab === 'files') renderTree();
  });
  setInterval(() => {
    if (state.open && state.tab === 'files' && (workspaceModule.getWorkspace() || '') !== root) renderTree();
  }, 1500);
  if (state.open) setOpen(true);
}

// The approval card already asks "Allow this task to continue?"; the assistant message that
// repeats it word for word is noise, so it collapses.
const APPROVAL_QUESTION = 'Allow this task to continue?';
function hideApprovalEcho(root = document) {
  root.querySelectorAll?.('.msg-ai > .body').forEach((body) => {
    const text = body.textContent.trim();
    if (text === APPROVAL_QUESTION || text === 'هل تسمح بمتابعة هذه المهمة؟') body.closest('.msg-ai').classList.add('vc-approval-echo');
  });
}
function watchApprovalEcho() {
  const history = document.getElementById('chat-history');
  if (!history) return;
  hideApprovalEcho(history);
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; hideApprovalEcho(history); });
  }).observe(history, { childList: true, subtree: true, characterData: true });
}

function start() {
  init();
  watchApprovalEcho();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
