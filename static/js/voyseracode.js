// VoyseraCode account row in the sidebar footer (above the user row): "Sign in with VoyseraCode" until signed in,
// then the credits left with a menu (usage, upgrade, sign out, about + source code), plus language and theme switches.
// Talks only to this server's /api/voyseracode/* routes (routes/voyseracode_routes.py).

import { getLang, setLang } from './i18n.js';

const T = {
  en: {
    signin: 'Sign in with Voysera Code',
    waiting: 'Finish signing in in your browser…',
    credits: (n) => `${n} credits`,
    usage: 'Usage and plan',
    upgrade: 'Top up or upgrade',
    signout: 'Sign out',
    about: (v) => `Voysera Code ${v} · based on Odysseus`,
    source: 'Source code (AGPL-3.0)',
    out: 'Out of credits',
    offline: 'Voysera Code is offline',
    inactive: 'Plan not active',
    confirmOut: 'Sign out of Voysera Code on this computer?',
    builtin: 'Voysera Code quota',
    builtinHint: 'Models in the Voysera Code group use this build’s included quota',
    quota: 'Quota',
    theme: 'Light or dark',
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
    quota: 'الرصيد',
    theme: 'فاتح أو داكن',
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
#vc-chip{position:relative;display:flex;align-items:center;gap:4px;padding:6px 10px 0;font:500 12px/1.2 "IBM Plex Sans Arabic",system-ui,"Segoe UI",sans-serif}
#vc-chip.vc-floating{position:fixed;inset-inline-end:14px;bottom:14px;z-index:9000;padding:0}
.sidebar.hidden #vc-chip{display:none}
#vc-chip button.vc-main,#vc-chip .vc-icon{display:flex;align-items:center;gap:7px;min-width:0;height:28px;border:1px solid var(--border);background:transparent;color:var(--fg);border-radius:8px;padding:0 9px;cursor:pointer;font:inherit}
#vc-chip button.vc-main{flex:1;justify-content:flex-start}
#vc-chip button.vc-main>span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#vc-chip .vc-icon{flex:0 0 auto;justify-content:center;padding:0 8px;opacity:.8}
#vc-chip button.vc-main:hover,#vc-chip .vc-icon:hover{border-color:color-mix(in srgb,var(--red) 50%,var(--border));opacity:1}
#vc-chip button.vc-main.vc-warn{background:#b45309;border-color:#b45309;color:#fff}
#vc-chip button.vc-main.vc-bad{background:#b42318;border-color:#b42318;color:#fff}
#vc-chip .vc-dot{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:#2bb3c9;box-shadow:0 0 0 3px rgba(43,179,201,.18)}
#vc-chip .vc-mark{height:11px}
#vc-chip .vc-menu{position:absolute;bottom:calc(100% + 6px);inset-inline:10px;min-width:220px;background:var(--bg);color:var(--fg);border:1px solid var(--border);border-radius:14px;padding:6px;display:none;z-index:9001;box-shadow:0 22px 48px -24px rgba(11,12,16,.55)}
#vc-chip.vc-open .vc-menu{display:block}
#vc-chip .vc-menu a,#vc-chip .vc-menu button{display:block;width:100%;text-align:start;padding:9px 11px;border-radius:9px;border:0;background:none;color:inherit;text-decoration:none;cursor:pointer;font:inherit;box-shadow:none}
#vc-chip .vc-menu a:hover,#vc-chip .vc-menu button:hover{background:var(--panel)}
#vc-chip .vc-meta{padding:8px 11px;opacity:.65;font-size:11.5px;border-top:1px solid var(--border);margin-top:4px}
`;

const ICON_SUN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const ICON_MOON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
const MARK = '<img class="vc-mark vc-logo-ink" src="/static/brand/code-mark.png" alt=""><img class="vc-mark vc-logo-white" src="/static/brand/code-mark-white.png" alt="">';

/** Switch between the Voysera Light and Voysera Dark presets through the theme picker. */
function toggleTheme() {
  const dark = document.documentElement.classList.contains('vc-dark');
  const swatch = document.querySelector(`.theme-swatch[data-theme="${dark ? 'voysera-light' : 'voysera'}"]`);
  if (swatch) swatch.click();
  else document.getElementById('tool-theme-btn')?.click();
}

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
    // Sidebar footer, just above the user row; floating corner chip if the sidebar is missing.
    const userBar = document.getElementById('sidebar-user-bar');
    if (userBar) userBar.before(root);
    else {
      root.classList.add('vc-floating');
      document.body.appendChild(root);
    }
    document.addEventListener('click', (e) => {
      if (!root.contains(e.target)) root.classList.remove('vc-open');
    });
  }
  root.dir = lang() === 'ar' ? 'rtl' : 'ltr';
  root.replaceChildren();
  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'vc-main';
  const label = document.createElement('span');
  root.append(main);

  const switcher = document.createElement('button');
  switcher.type = 'button';
  switcher.className = 'vc-icon vc-lang';
  switcher.textContent = lang() === 'ar' ? 'EN' : 'ع';
  switcher.title = t('language');
  switcher.addEventListener('click', () => setLang(lang() === 'ar' ? 'en' : 'ar'));
  const theme = document.createElement('button');
  theme.type = 'button';
  theme.className = 'vc-icon vc-theme';
  theme.innerHTML = document.documentElement.classList.contains('vc-dark') ? ICON_SUN : ICON_MOON;
  theme.title = t('theme');
  theme.addEventListener('click', () => {
    toggleTheme();
    setTimeout(render, 50);
  });
  const finish = () => root.append(switcher, theme);

  if (!status?.signed_in) {
    const dot = document.createElement('span');
    dot.className = 'vc-dot';
    main.append(dot, label);
    label.textContent = polling ? t('waiting') : t('signin');
    main.addEventListener('click', signIn);
    finish();
    return;
  }
  main.innerHTML = MARK;
  main.append(label);
  if (status.builtin) {
    label.textContent = t('quota');
    main.title = t('builtinHint');
    finish();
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
    label.textContent = credits === null ? 'Voysera Code' : t('credits', Math.floor(credits).toLocaleString(lang() === 'ar' ? 'ar' : 'en'));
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
  finish();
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
    console.warn('Voysera Code sign-in failed to start', e);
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
