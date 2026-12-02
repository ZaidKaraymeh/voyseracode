// VoyseraCode account chip (bottom corner away from the sidebar): "Sign in with VoyseraCode" until signed in, then the
// credits left with a menu (usage, upgrade, sign out, about + source code).
// Talks only to this server's /api/voyseracode/* routes (routes/voyseracode_routes.py).

import { getLang, setLang } from './i18n.js';

const T = {
  en: {
    signin: 'Sign in with VoyseraCode',
    waiting: 'Finish signing in in your browser…',
    credits: (n) => `${n} credits`,
    usage: 'Usage and plan',
    upgrade: 'Top up or upgrade',
    signout: 'Sign out',
    about: (v) => `VoyseraCode ${v} · based on Odysseus`,
    source: 'Source code (AGPL-3.0)',
    out: 'Out of credits',
    offline: 'VoyseraCode is offline',
    inactive: 'Plan not active',
    confirmOut: 'Sign out of VoyseraCode on this computer?',
    builtin: 'VoyseraCode quota',
    builtinHint: 'Models in the VoyseraCode group use this build’s included quota',
    language: 'العربية',
  },
  ar: {
    signin: 'تسجيل الدخول عبر فويسيرا كود',
    waiting: 'أكمل تسجيل الدخول في المتصفح…',
    credits: (n) => `${n} رصيد`,
    usage: 'الاستخدام والخطة',
    upgrade: 'اشحن أو رقِّ خطتك',
    signout: 'تسجيل الخروج',
    about: (v) => `فويسيرا كود ${v} · مبني على Odysseus`,
    source: 'الشيفرة المصدرية (AGPL-3.0)',
    out: 'نفد الرصيد',
    offline: 'فويسيرا كود غير متصل',
    inactive: 'الخطة غير مفعّلة',
    confirmOut: 'تسجيل الخروج من فويسيرا كود على هذا الجهاز؟',
    builtin: 'رصيد فويسيرا كود',
    builtinHint: 'النماذج في مجموعة فويسيرا كود تستخدم الرصيد المضمّن في هذه النسخة',
    language: 'English',
  },
};

const lang = getLang;

const t = (key, ...args) => {
  const entry = T[lang()][key] ?? T.en[key];
  return typeof entry === 'function' ? entry(...args) : entry;
};

/** Open a URL outside the app window: the system browser in the desktop shell. */
function openExternal(url) {
  const tauri = globalThis.__TAURI__;
  if (tauri?.opener?.openUrl) return tauri.opener.openUrl(url);
  if (tauri?.shell?.open) return tauri.shell.open(url);
  window.open(url, '_blank', 'noopener');
  return undefined;
}

async function api(path, method = 'GET') {
  const r = await fetch(`/api/voyseracode/${path}`, { method, credentials: 'same-origin' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const style = document.createElement('style');
style.textContent = `
#vc-chip{position:fixed;inset-inline-end:14px;bottom:14px;z-index:9000;display:flex;align-items:center;gap:6px;font:500 12.5px/1.2 "IBM Plex Sans Arabic",system-ui,"Segoe UI",sans-serif}
#vc-chip button.vc-main,#vc-chip .vc-lang{display:flex;align-items:center;gap:8px;border:1px solid var(--border);background:var(--panel);color:var(--fg);border-radius:999px;padding:8px 14px;cursor:pointer;font:inherit;box-shadow:0 8px 24px -16px rgba(11,12,16,.5)}
#vc-chip .vc-lang{padding:8px 12px}
#vc-chip button.vc-main:hover,#vc-chip .vc-lang:hover{border-color:color-mix(in srgb,var(--red) 50%,var(--border))}
#vc-chip button.vc-main.vc-warn{background:#b45309;border-color:#b45309;color:#fff}
#vc-chip button.vc-main.vc-bad{background:#b42318;border-color:#b42318;color:#fff}
#vc-chip .vc-dot{width:8px;height:8px;border-radius:50%;background:#9defff;box-shadow:0 0 0 3px rgba(157,239,255,.22)}
#vc-chip .vc-menu{position:absolute;bottom:calc(100% + 8px);inset-inline-end:0;min-width:250px;background:var(--bg);color:var(--fg);border:1px solid var(--border);border-radius:16px;padding:6px;display:none;box-shadow:0 22px 48px -24px rgba(11,12,16,.55)}
#vc-chip.vc-open .vc-menu{display:block}
#vc-chip .vc-menu a,#vc-chip .vc-menu button{display:block;width:100%;text-align:start;padding:10px 12px;border-radius:10px;border:0;background:none;color:inherit;text-decoration:none;cursor:pointer;font:inherit;box-shadow:none}
#vc-chip .vc-menu a:hover,#vc-chip .vc-menu button:hover{background:var(--panel)}
#vc-chip .vc-meta{padding:8px 12px;opacity:.65;font-size:11.5px;border-top:1px solid var(--border);margin-top:4px}
`;

/** html.vc-dark when the active theme's background is dark (picks the white logo). */
function syncDark() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(bg)?.[1];
  const rgb = hex ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) : (bg.match(/\d+/g) || []).map(Number);
  if (rgb.length < 3) return;
  const luminance = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  document.documentElement.classList.toggle('vc-dark', luminance < 0.5);
}
syncDark();
new MutationObserver(syncDark).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });

let status = null;
let polling = null;

function render() {
  let root = document.getElementById('vc-chip');
  if (!root) {
    document.head.appendChild(style);
    root = document.createElement('div');
    root.id = 'vc-chip';
    document.body.appendChild(root);
    document.addEventListener('click', (e) => {
      if (!root.contains(e.target)) root.classList.remove('vc-open');
    });
  }
  root.dir = lang() === 'ar' ? 'rtl' : 'ltr';
  root.replaceChildren();
  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'vc-main';
  const dot = document.createElement('span');
  dot.className = 'vc-dot';
  main.append(dot);
  const label = document.createElement('span');
  main.append(label);
  root.append(main);

  const switcher = document.createElement('button');
  switcher.type = 'button';
  switcher.className = 'vc-lang';
  switcher.textContent = t('language');
  switcher.addEventListener('click', () => setLang(lang() === 'ar' ? 'en' : 'ar'));

  if (!status?.signed_in) {
    label.textContent = polling ? t('waiting') : t('signin');
    main.addEventListener('click', signIn);
    root.append(switcher);
    return;
  }
  if (status.builtin) {
    label.textContent = t('builtin');
    main.title = t('builtinHint');
    root.append(switcher);
    return;
  }
  const credits = typeof status.credits === 'number' ? status.credits : null;
  if (status.error === 'offline') {
    label.textContent = t('offline');
  } else if (status.error === 'plan_inactive') {
    label.textContent = t('inactive');
    main.classList.add('vc-bad');
  } else if (credits !== null && credits <= 0) {
    label.textContent = t('out');
    main.classList.add('vc-bad');
  } else {
    label.textContent = credits === null ? 'VoyseraCode' : t('credits', Math.floor(credits).toLocaleString(lang() === 'ar' ? 'ar' : 'en'));
    if (credits !== null && credits < 50) main.classList.add('vc-warn');
  }
  main.addEventListener('click', () => root.classList.toggle('vc-open'));

  const menu = document.createElement('div');
  menu.className = 'vc-menu';
  const link = (text, url) => {
    const a = document.createElement('a');
    a.href = url;
    a.textContent = text;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      openExternal(url);
    });
    menu.append(a);
  };
  link(t('usage'), `${status.account_url}/usage`);
  link(t('upgrade'), status.upgrade_url || `${status.account_url}/billing`);
  const out = document.createElement('button');
  out.type = 'button';
  out.textContent = t('signout');
  out.addEventListener('click', signOut);
  menu.append(out);
  const meta = document.createElement('div');
  meta.className = 'vc-meta';
  meta.textContent = [status.email, status.workspace].filter(Boolean).join(' · ');
  const about = document.createElement('div');
  about.textContent = t('about', status.version || '');
  meta.append(about);
  menu.append(meta);
  link(t('source'), status.source_url);
  switcher.className = '';
  menu.append(switcher);
  root.append(menu);
}

async function refresh() {
  try {
    status = await api('status');
  } catch (_) {
    status = status || { signed_in: false };
  }
  // Lets the model picker label models from the VoyseraCode source (static/js/modelPicker.js).
  const base = status.signed_in ? status.base_url || '' : '';
  if (base !== (window.__vcQuotaBase || '')) {
    window.__vcQuotaBase = base;
    // Same specifier as sessions.js, or the browser loads a second, uninitialised copy.
    import('./modelPicker.js?v=20260909routeidentity1').then((m) => m.updateModelPicker?.()).catch(() => {});
  }
  render();
  return status;
}

async function signIn() {
  try {
    // Inside the desktop shell the approval comes back as a voyseracode:// link.
    const { url } = await api(globalThis.__TAURI__ ? 'signin?via=app' : 'signin', 'POST');
    openExternal(url);
  } catch (e) {
    console.warn('VoyseraCode sign-in failed to start', e);
    return;
  }
  const started = Date.now();
  clearInterval(polling);
  polling = setInterval(async () => {
    const s = await refresh();
    if (s?.signed_in) {
      clearInterval(polling);
      polling = null;
      // New endpoint and default models: reload so the model picker sees them.
      window.location.reload();
    } else if (Date.now() - started > 5 * 60_000) {
      clearInterval(polling);
      polling = null;
      render();
    }
  }, 2000);
  render();
}

async function signOut() {
  if (!window.confirm(t('confirmOut'))) return;
  try {
    await api('signout', 'POST');
  } finally {
    window.location.reload();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', refresh);
} else {
  refresh();
}
setInterval(refresh, 60_000);
