// "Update available" pill in the sidebar footer, above the account row. Desktop app only: asks the
// Tauri shell (desktop/src-tauri/src/lib.rs) for a newer signed release, and on click downloads it with
// progress, installs it and restarts. Chats and settings live in the app data folder and are kept.

const FIRST_CHECK_MS = 8_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

const tauri = () => globalThis.__TAURI__;
let info = null;
let busy = false;

function pill() {
  let node = document.getElementById('vc-update');
  if (node) return node;
  const anchor = document.getElementById('vc-chip') || document.getElementById('sidebar-user-bar');
  if (!anchor) return null;
  node = document.createElement('button');
  node.type = 'button';
  node.id = 'vc-update';
  node.className = 'vc-update';
  node.addEventListener('click', install);
  anchor.before(node);
  return node;
}

function show(text, { progress = null, error = false } = {}) {
  const node = pill();
  if (!node) return;
  node.hidden = false;
  node.classList.toggle('vc-update-error', error);
  node.classList.toggle('vc-update-busy', busy);
  node.style.setProperty('--vc-update-progress', progress === null ? '0%' : `${progress}%`);
  node.innerHTML = '<span class="vc-update-dot"></span><span class="vc-update-text"></span><span class="vc-update-version"></span>';
  node.querySelector('.vc-update-text').textContent = text;
  node.querySelector('.vc-update-version').textContent = progress === null ? (info ? `v${info.version}` : '') : `${progress}%`;
  node.title = info?.notes || '';
}

async function check() {
  if (busy || !tauri()?.core?.invoke) return;
  try {
    info = await tauri().core.invoke('vc_update_check');
  } catch (e) {
    console.info('Update check skipped:', e);
    return;
  }
  if (info) show('Update available');
  else document.getElementById('vc-update')?.setAttribute('hidden', '');
}

async function install() {
  if (busy || !info) return;
  busy = true;
  show('Downloading update…', { progress: 0 });
  const unlisten = await tauri().event?.listen?.('vc-update-progress', ({ payload }) => {
    const pct = payload.total ? Math.min(100, Math.round((payload.downloaded / payload.total) * 100)) : null;
    show(pct === 100 ? 'Installing…' : 'Downloading update…', { progress: pct ?? 0 });
  });
  try {
    await tauri().core.invoke('vc_update_install');
  } catch (e) {
    console.warn('Update failed', e);
    busy = false;
    show('Update failed. Try again', { error: true });
    // The pending update was consumed; look it up again so the retry has one.
    info = await tauri().core.invoke('vc_update_check').catch(() => info);
  } finally {
    unlisten?.();
  }
}

if (tauri()?.core?.invoke) {
  setTimeout(check, FIRST_CHECK_MS);
  setInterval(check, CHECK_EVERY_MS);
}
