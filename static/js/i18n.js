// Interface language for VoyseraCode builds: English or Arabic (right to left).
//
// Upstream markup and scripts write English text directly, so instead of editing hundreds of
// files the UI is translated where it is shown: text nodes and the placeholder/title/aria-label
// attributes are looked up in a catalog keyed by the English source (static/js/i18n/<lang>.js),
// and a MutationObserver translates whatever the app adds later. Originals are remembered, so a
// text the app itself changes is translated again rather than lost.
//
// Never translated: chat messages (except their action buttons), code, editors, inputs and
// anything under [data-no-i18n]. Every message paragraph gets dir="auto" so Arabic and English
// each read in their own direction; code stays left to right.
//
// New code can call t('English text') to get the current language's string.

import { AR, AR_PATTERNS } from './i18n/ar.js';

const STORAGE_KEY = 'odysseus.lang';
const CATALOGS = { ar: AR };
const PATTERNS = { ar: AR_PATTERNS };
const BRAND = { en: 'Voysera Code', ar: 'فويسيرا كود' };
const ATTRS = ['placeholder', 'title', 'aria-label'];
const SKIP = 'script,style,pre,code,textarea,select option,[contenteditable="true"],[data-no-i18n],.cm-editor,.CodeMirror,.monaco-editor';
const MESSAGE_CHROME = '.msg-footer,.msg-actions,.msg-edit-bar,.msg-overflow-menu';
const BIDI = 'p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,dd,dt';

export function getLang() {
  const saved = (localStorage.getItem(STORAGE_KEY) || '').toLowerCase();
  if (saved === 'ar' || saved === 'en') return saved;
  return (navigator.language || 'en').toLowerCase().startsWith('ar') ? 'ar' : 'en';
}

const lang = getLang();
const catalog = CATALOGS[lang] || {};
const patterns = PATTERNS[lang] || [];

export function t(english) {
  return catalog[english] ?? english;
}

/** Switch language; the page reloads so every screen starts from its English source. */
export function setLang(next) {
  localStorage.setItem(STORAGE_KEY, next === 'ar' ? 'ar' : 'en');
  window.location.reload();
}

function render(source) {
  const trimmed = source.trim();
  if (!trimmed) return source;
  let out = catalog[trimmed];
  if (out === undefined) {
    const hit = patterns.find(([re]) => re.test(trimmed));
    out = hit ? trimmed.replace(hit[0], hit[1]) : trimmed;
  }
  out = out.replace(/\bOdysseus\b/g, BRAND[lang] || BRAND.en);
  return out === trimmed ? source : source.replace(trimmed, out);
}

function skipped(el) {
  if (!el || el.closest(SKIP)) return true;
  const message = el.closest('.msg');
  return Boolean(message) && !el.closest(MESSAGE_CHROME);
}

const original = new WeakMap(); // text node -> English source
const written = new WeakMap(); // text node -> what we last wrote
const originalAttr = new WeakMap(); // element -> {attr: source}
const writtenAttr = new WeakMap(); // element -> {attr: written}

function translateText(node) {
  const value = node.nodeValue;
  if (!value || !value.trim() || skipped(node.parentElement)) return;
  if (!original.has(node) || written.get(node) !== value) original.set(node, value);
  const next = render(original.get(node));
  if (next !== value) {
    written.set(node, next);
    node.nodeValue = next;
  } else {
    written.set(node, value);
  }
}

function translateAttrs(el) {
  if (skipped(el) && !el.matches('textarea,input')) return;
  const sources = originalAttr.get(el) || {};
  const outs = writtenAttr.get(el) || {};
  for (const name of ATTRS) {
    const value = el.getAttribute(name);
    if (!value) continue;
    if (!(name in sources) || outs[name] !== value) sources[name] = value;
    const next = render(sources[name]);
    outs[name] = next;
    if (next !== value) el.setAttribute(name, next);
  }
  originalAttr.set(el, sources);
  writtenAttr.set(el, outs);
}

function bidi(root) {
  const scope = root.matches?.('.msg') ? [root] : [...(root.querySelectorAll?.('.msg') || [])];
  if (root.closest?.('.msg')) scope.push(root.closest('.msg'));
  for (const message of scope) {
    for (const el of message.querySelectorAll(BIDI)) {
      if (!el.hasAttribute('dir')) el.setAttribute('dir', 'auto');
    }
    for (const el of message.querySelectorAll('pre')) el.setAttribute('dir', 'ltr');
  }
}

function walk(root) {
  if (root.nodeType === Node.TEXT_NODE) {
    translateText(root);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  translateAttrs(root);
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = texts.nextNode(); n; n = texts.nextNode()) translateText(n);
  for (const el of root.querySelectorAll('[placeholder],[title],[aria-label]')) translateAttrs(el);
  bidi(root);
}

let pending = new Set();
let scheduled = false;

function flush() {
  scheduled = false;
  const batch = pending;
  pending = new Set();
  for (const node of batch) if (node.isConnected) walk(node);
}

function queue(node) {
  pending.add(node);
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(flush);
  }
}

function start() {
  const html = document.documentElement;
  html.lang = lang;
  html.dir = lang === 'ar' ? 'rtl' : 'ltr';
  html.classList.toggle('vc-ar', lang === 'ar');
  const message = document.getElementById('message');
  if (message) message.setAttribute('dir', 'auto');
  walk(document.body);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(queue);
      else if (r.type === 'characterData') {
        if (written.get(r.target) !== r.target.nodeValue) queue(r.target);
      } else if (r.type === 'attributes') {
        const outs = writtenAttr.get(r.target) || {};
        if (outs[r.attributeName] !== r.target.getAttribute(r.attributeName)) queue(r.target);
      }
    }
  }).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  });
}

const sheet = document.createElement('link');
sheet.rel = 'stylesheet';
sheet.href = '/static/css/vc-i18n.css';
document.head.appendChild(sheet);

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
