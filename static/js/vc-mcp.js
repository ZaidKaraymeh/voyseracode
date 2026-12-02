// VoyseraCode MCP gallery: add MCP servers in one or two clicks, from the chat (`/mcp add`),
// the composer's tools menu, or by pasting the "mcpServers" JSON a README gives you (the
// Claude Desktop / Cursor format). Servers are added through POST /api/mcp/servers, the same
// call Settings → MCP makes; the agent can also do it from plain language (manage_mcp).

import uiModule from './ui.js?v=20260916largetoolscroll1';
import workspaceModule from './workspace.js';

const GALLERY = [
  {
    id: 'filesystem',
    name: 'Filesystem',
    blurb: 'Read and edit files in the current project folder.',
    build: () => {
      const ws = workspaceModule.getWorkspace();
      if (!ws) throw new Error('Open a project folder first (Projects → +).');
      return { name: `Files: ${ws.split(/[\\/]/).pop()}`, command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', ws] };
    },
  },
  {
    id: 'context7',
    name: 'Context7 docs',
    blurb: 'Up-to-date library and framework documentation for coding.',
    build: () => ({ name: 'Context7', command: 'npx', args: ['-y', '@upstash/context7-mcp'] }),
  },
  {
    id: 'github',
    name: 'GitHub',
    blurb: 'Issues, pull requests and code search. Needs a personal access token.',
    fields: [{ key: 'GITHUB_PERSONAL_ACCESS_TOKEN', label: 'GitHub token', secret: true }],
    build: (v) => ({
      name: 'GitHub',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-github'],
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: v.GITHUB_PERSONAL_ACCESS_TOKEN },
    }),
  },
  {
    id: 'brave',
    name: 'Brave Search',
    blurb: 'Web search with your Brave Search API key.',
    fields: [{ key: 'BRAVE_API_KEY', label: 'Brave API key', secret: true }],
    build: (v) => ({ name: 'Brave Search', command: 'npx', args: ['-y', '@modelcontextprotocol/server-brave-search'], env: { BRAVE_API_KEY: v.BRAVE_API_KEY } }),
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    blurb: 'Ask questions about a database (read-only).',
    fields: [{ key: 'url', label: 'Connection URL (postgresql://…)', secret: true }],
    build: (v) => ({ name: 'PostgreSQL', command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres', v.url] }),
  },
  {
    id: 'thinking',
    name: 'Sequential thinking',
    blurb: 'Lets the model plan step by step on hard problems.',
    build: () => ({ name: 'Sequential thinking', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'] }),
  },
  {
    id: 'remote',
    name: 'Remote server (URL)',
    blurb: 'Any MCP server reachable over HTTP, e.g. https://…/mcp',
    fields: [{ key: 'name', label: 'Name' }, { key: 'url', label: 'URL' }],
    build: (v) => ({ name: v.name || 'Remote MCP', transport: 'http', url: v.url }),
  },
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function addServer(cfg) {
  const fd = new FormData();
  fd.append('name', cfg.name);
  fd.append('transport', cfg.transport || (cfg.url ? 'http' : 'stdio'));
  if (cfg.command) fd.append('command', cfg.command);
  fd.append('args', JSON.stringify(cfg.args || []));
  fd.append('env', JSON.stringify(cfg.env || {}));
  if (cfg.url) fd.append('url', cfg.url);
  const r = await fetch('/api/mcp/servers', { method: 'POST', body: fd, credentials: 'same-origin' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || `HTTP ${r.status}`);
  return data;
}

/** Servers from pasted JSON: {"mcpServers": {...}}, {"servers": {...}} or a single server. */
export function parseConfig(text) {
  const raw = JSON.parse(text);
  const table = raw.mcpServers || raw.servers || raw.mcp?.servers || null;
  const entries = table ? Object.entries(table) : [[raw.name || 'MCP server', raw]];
  return entries.map(([name, s]) => {
    const url = s.url || s.serverUrl || '';
    return {
      name,
      transport: url ? (s.type === 'sse' || s.transport === 'sse' ? 'sse' : 'http') : 'stdio',
      command: s.command || '',
      args: Array.isArray(s.args) ? s.args : [],
      env: s.env && typeof s.env === 'object' ? s.env : {},
      url,
    };
  }).filter((s) => s.command || s.url);
}

let modal = null;

function close() {
  if (modal) modal.style.display = 'none';
}

function toast(msg) {
  uiModule?.showToast?.(msg, 2600);
}

function renderHome() {
  const body = modal.querySelector('.vc-mcp-body');
  body.innerHTML = `
    <div class="vc-mcp-grid">
      ${GALLERY.map((g) => `<button type="button" class="vc-mcp-card" data-id="${g.id}"><strong>${esc(g.name)}</strong><span>${esc(g.blurb)}</span></button>`).join('')}
    </div>
    <details class="vc-mcp-paste">
      <summary>Paste a config from a README (Cursor / Claude Desktop format)</summary>
      <textarea spellcheck="false" placeholder='{"mcpServers": {"name": {"command": "npx", "args": ["-y", "package"]}}}'></textarea>
      <button type="button" class="confirm-btn confirm-btn-primary vc-mcp-paste-add">Add servers</button>
    </details>
    <p class="vc-mcp-tip">Tip: in Agent mode you can also just ask, e.g. “connect the GitHub MCP server”.</p>`;
  body.querySelectorAll('.vc-mcp-card').forEach((b) => b.addEventListener('click', () => pick(GALLERY.find((g) => g.id === b.dataset.id))));
  body.querySelector('.vc-mcp-paste-add').addEventListener('click', async () => {
    const text = body.querySelector('.vc-mcp-paste textarea').value.trim();
    let servers;
    try {
      servers = parseConfig(text);
    } catch {
      toast('That isn’t valid JSON.');
      return;
    }
    if (!servers.length) { toast('No servers found in that config.'); return; }
    await runAdd(servers);
  });
}

function pick(item) {
  if (!item.fields?.length) {
    try { runAdd([item.build({})]); } catch (e) { toast(e.message); }
    return;
  }
  const body = modal.querySelector('.vc-mcp-body');
  body.innerHTML = `
    <p class="vc-mcp-lead"><strong>${esc(item.name)}</strong>: ${esc(item.blurb)}</p>
    ${item.fields.map((f) => `<label class="vc-mcp-field">${esc(f.label)}<input type="${f.secret ? 'password' : 'text'}" data-key="${f.key}" autocomplete="off"></label>`).join('')}
    <div class="vc-mcp-actions">
      <button type="button" class="confirm-btn confirm-btn-secondary vc-mcp-back">Back</button>
      <button type="button" class="confirm-btn confirm-btn-primary vc-mcp-go">Add ${esc(item.name)}</button>
    </div>`;
  body.querySelector('input')?.focus();
  body.querySelector('.vc-mcp-back').addEventListener('click', renderHome);
  body.querySelector('.vc-mcp-go').addEventListener('click', () => {
    const values = {};
    body.querySelectorAll('input[data-key]').forEach((i) => { values[i.dataset.key] = i.value.trim(); });
    if (Object.values(values).some((v) => !v)) { toast('Fill in every field.'); return; }
    try { runAdd([item.build(values)]); } catch (e) { toast(e.message); }
  });
}

async function runAdd(servers) {
  const body = modal.querySelector('.vc-mcp-body');
  body.innerHTML = `<p class="vc-mcp-lead">Connecting ${servers.length === 1 ? esc(servers[0].name) : `${servers.length} servers`}… (the first start can take a minute while it downloads)</p>`;
  const results = [];
  for (const s of servers) {
    try {
      const r = await addServer(s);
      if (r.auth_url) window.open(r.auth_url, '_blank', 'noopener');
      const mark = r.connected ? '✓' : r.needs_auth || r.needs_oauth ? '…' : '✗';
      const note = r.connected ? `${r.tool_count} tools` : r.needs_auth || r.needs_oauth ? 'sign in in the browser window, then reconnect in Settings → MCP' : r.error || 'saved, not connected';
      results.push(`${mark} ${s.name} (${note})`);
    } catch (e) {
      results.push(`✗ ${s.name} — ${e.message}`);
    }
  }
  body.innerHTML = `<pre class="vc-mcp-result">${results.map(esc).join('\n')}</pre>
    <p class="vc-mcp-tip">New tools are available to the agent from your next message. Manage servers in Settings → MCP.</p>
    <div class="vc-mcp-actions"><button type="button" class="confirm-btn confirm-btn-secondary vc-mcp-more">Add another</button><button type="button" class="confirm-btn confirm-btn-primary vc-mcp-done">Done</button></div>`;
  body.querySelector('.vc-mcp-more').addEventListener('click', renderHome);
  body.querySelector('.vc-mcp-done').addEventListener('click', close);
}

export function openMcpGallery() {
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'vc-mcp-modal';
    modal.className = 'modal';
    modal.innerHTML = `
      <div class="modal-content vc-mcp-content">
        <div class="modal-header"><h4>Add an MCP server</h4><button class="close-btn" aria-label="Close">✖</button></div>
        <div class="modal-body vc-mcp-body"></div>
      </div>`;
    document.body.appendChild(modal);
    modal.querySelector('.close-btn').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modal.style.display !== 'none') close(); });
  }
  renderHome();
  modal.style.display = 'flex';
}

window.__vcOpenMcpGallery = openMcpGallery;

// "Always allow all": the auto_approve_all preference read by the agent loop.
async function setAllowAll(on, { save = true } = {}) {
  const btn = document.getElementById('overflow-allow-all-btn');
  if (btn) {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  if (!save) return;
  await fetch('/api/prefs/auto_approve_all', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: on }),
  }).catch(() => {});
  toast(on ? 'Tools run without asking' : 'Tools ask before running');
}

function wireMenu() {
  document.getElementById('overflow-mcp-btn')?.addEventListener('click', () => {
    document.getElementById('overflow-menu')?.classList.add('hidden');
    openMcpGallery();
  });
  const allowBtn = document.getElementById('overflow-allow-all-btn');
  allowBtn?.addEventListener('click', () => setAllowAll(allowBtn.getAttribute('aria-pressed') !== 'true'));
  document.addEventListener('vc:auto-approve-changed', (e) => setAllowAll(!!e.detail, { save: false }));
  fetch('/api/prefs/auto_approve_all', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => setAllowAll(!!d?.value, { save: false }))
    .catch(() => {});
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireMenu);
else wireMenu();
