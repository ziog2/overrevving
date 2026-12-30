// Overrevving – the pages of the site in Italian, German and French, each at its own address:
//   motogp.html                        -> it/motogp.html, de/motogp.html, fr/motogp.html
//   results/2026/motogp/thailand.html  -> it/results/2026/motogp/thailand.html, …
// The English pages are the only ones to edit: these are copies made from them, with the texts of the
// HTML, title, description and preview texts translated by js/i18n.js and js/lang/. What the scripts of
// the page write later is translated in the browser, as always.
// Also changed: <html lang>, canonical address, links to other pages (they stay in the same folder).
// Files are written only when different; copies of pages that no longer exist are removed.
// Run after build_results_pages.py: node .github/scripts/build_language_pages.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SITE = 'https://overrevving.it';
const LOCALES = { it: 'it_IT', de: 'de_DE', fr: 'fr_FR' };
const NOT_COPIED = ['admin.html', '404.html'];

// ---------- js/i18n.js outside the browser: only its dictionary functions are used ----------
function loadI18n(lang) {
  const nothing = () => {};
  const g = {
    location: { pathname: `/${lang}/`, search: '', hash: '' },
    navigator: { language: lang },
    localStorage: { getItem: () => null, setItem: nothing },
    document: { documentElement: {}, readyState: 'loading', addEventListener: nothing, write: nothing },
    MutationObserver: class { observe() {} },
    URLSearchParams
  };
  g.window = g;
  vm.createContext(g);
  for (const f of ['js/i18n.js', `js/lang/${lang}.js`]) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), g, { filename: f });
  return g.I18N;
}

// ---------- HTML: a small tree, enough for our own well-formed pages ----------
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
const RAW = /^(script|style|textarea|title)$/i;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = s => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, d, x, n) =>
  d ? String.fromCodePoint(+d) : x ? String.fromCodePoint(parseInt(x, 16)) : ENTITY[n] || m);
const encode = s => s.replace(/&(?![a-z]+;)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\u00a0/g, '&nbsp;');
const encodeAttr = s => encode(s).replace(/"/g, '&quot;');

function parse(html, file) {
  const root = { kids: [], open: '', close: '' }, stack = [root];
  const re = /<!--[\s\S]*?-->|<![^>]*>|<\/([a-z][\w-]*)\s*>|<([a-z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</gi;
  let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[1]) {
      if (stack.length < 2 || top.tag !== m[1].toLowerCase()) throw new Error(`${file}: </${m[1]}> closes <${top.tag || 'nothing'}>`);
      top.close = m[0];
      stack.pop();
    } else if (m[2]) {
      const el = { tag: m[2].toLowerCase(), open: m[0], close: '', kids: [] };
      top.kids.push(el);
      if (VOID.test(el.tag) || /\/>$/.test(m[0])) continue;
      if (RAW.test(el.tag)) {
        const end = html.slice(re.lastIndex).search(new RegExp(`</${el.tag}\\s*>`, 'i'));
        if (end < 0) throw new Error(`${file}: <${el.tag}> not closed`);
        if (end) el.kids.push({ text: html.slice(re.lastIndex, re.lastIndex + end) });
        re.lastIndex += end;
      }
      stack.push(el);
    } else top.kids.push(/^<./.test(m[0]) ? { raw: m[0] } : { text: m[0] });
  }
  if (stack.length > 1) throw new Error(`${file}: <${stack[stack.length - 1].tag}> not closed`);
  return root;
}
const write = n => n.text !== undefined ? n.text : n.raw !== undefined ? n.raw : n.open + n.kids.map(write).join('') + n.close;
const attr = (el, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(el.open); return m ? decode(m[1]) : null; };
const setAttr = (el, name, v) => { el.open = el.open.replace(new RegExp(`(\\s${name}=")[^"]*"`, 'i'), (m, a) => a + encodeAttr(v) + '"'); };

// ---------- One page in one language (same rules as "Page" in js/i18n.js) ----------
const SKIP = /^(script|style|textarea|code|canvas|noscript)$/;
const INLINE = /^(a|b|br|code|em|i|small|span|strong|sub|sup|tspan|u)$/;
const ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'label', 'data-label', 'data-tip'];
const TEXT_META = /^(description|og:title|og:description|og:image:alt|twitter:title|twitter:description)$/;
const LETTER = /[A-Za-z]/;

function translate(html, file, lang, i18n) {
  const inFolder = url => {
    if (url.startsWith(SITE + '/')) return SITE + inFolder(url.slice(SITE.length));
    return /^\/(?:[?#]|$|results\/|[^?#]*\.html(?:[?#]|$))/.test(url) ? `/${lang}${url}` : url;
  };
  const link = url => /^\//.test(url) ? inFolder(url) : url;   // relative ones stay in the folder by themselves

  function template(el, kids) {
    let s = '';
    for (const c of el.kids) {
      if (c.text !== undefined) { s += decode(c.text); continue; }
      if (c.raw !== undefined) continue;
      if (!INLINE.test(c.tag)) return null;
      kids.push(c);
      if (kids.length > 26) return null;
      const n = String.fromCharCode(96 + kids.length);
      if (!c.kids.length) { s += `<${n}/>`; continue; }
      const inner = template(c, kids);
      if (inner === null) return null;
      s += `<${n}>${inner}</${n}>`;
    }
    return s;
  }
  function sentence(el) {
    if (!el.kids.some(c => c.tag) || !el.kids.some(c => c.text !== undefined && LETTER.test(c.text))) return false;
    const kids = [], s = template(el, kids), out = s && i18n.find(s.replace(/\s+/g, ' ').trim());
    if (!out) return false;
    kids.forEach(k => { k.kids = []; });
    el.kids = [];
    const stack = [el];
    for (const p of out.split(/(<\/?[a-z]\/?>)/)) {
      const m = /^<(\/?)([a-z])(\/?)>$/.exec(p), top = stack[stack.length - 1];
      if (!m) { if (p) top.kids.push({ text: encode(p) }); }
      else if (m[1]) stack.pop();
      else { const k = kids[m[2].charCodeAt(0) - 97]; if (k) { top.kids.push(k); if (!m[3]) stack.push(k); } }
    }
    return true;
  }
  function jsonLd(v, key) {
    if (Array.isArray(v)) return v.map(x => jsonLd(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, jsonLd(x, k)]));
    if (key === 'inLanguage') return lang;
    if (key === 'url' || key === 'item') return inFolder(v);
    return key === 'name' || key === 'description' ? i18n.t(v) : v;
  }
  function attrs(el) {
    for (const a of ATTRS) { const v = attr(el, a); if (v) { const t = i18n.t(v); if (t !== v) setAttr(el, a, t); } }
    if (el.tag === 'a') { const h = attr(el, 'href'); if (h) setAttr(el, 'href', link(h)); }
    if (el.tag === 'html') setAttr(el, 'lang', lang);
    if (el.tag === 'link' && attr(el, 'rel') === 'canonical') setAttr(el, 'href', inFolder(attr(el, 'href')));
    if (el.tag === 'meta') {
      const name = attr(el, 'name') || attr(el, 'property') || '', v = attr(el, 'content');
      // Preview title: when it is not in the dictionary, the title of the page, which always is
      if (TEXT_META.test(name)) setAttr(el, 'content', /:title$/.test(name) && i18n.find(v) === null ? i18n.t(title) : i18n.t(v));
      if (name === 'og:url') setAttr(el, 'content', inFolder(v));
      if (name === 'og:type') el.open += `\n<meta property="og:locale" content="${LOCALES[lang]}">`;
    }
  }
  function each(el, fn) { fn(el); el.kids.forEach(c => { if (c.kids) each(c, fn); }); }
  function walk(el) {
    if (el.tag === 'script' && attr(el, 'type') === 'application/ld+json') {
      el.kids = [{ text: JSON.stringify(jsonLd(JSON.parse(el.kids[0].text))).replace(/</g, '\\u003c') }];
      return;
    }
    if (el.tag && (SKIP.test(el.tag) || attr(el, 'translate') === 'no')) {
      each(el, x => { if (x.tag === 'a') { const h = attr(x, 'href'); if (h) setAttr(x, 'href', link(h)); } });
      return;
    }
    if (el.tag) attrs(el);
    if (el.tag && sentence(el)) { el.kids.forEach(c => { if (c.kids) each(c, attrs); }); return; }
    for (const c of el.kids) {
      if (c.kids) walk(c);
      else if (c.text !== undefined) { const s = decode(c.text), t = i18n.t(s); if (t !== s) c.text = encode(t); }
    }
  }
  const title = decode((/<title>([^<]*)/.exec(html) || ['', ''])[1]);
  const tree = parse(html, file);
  walk(tree);
  return write(tree);
}

// ---------- Every page ----------
function htmlFiles(dir) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full, { withFileTypes: true }).flatMap(e => {
    const p = dir ? `${dir}/${e.name}` : e.name;
    return e.isDirectory() ? (dir ? htmlFiles(p) : []) : e.name.endsWith('.html') ? [p] : [];
  });
}

function main() {
  const pages = [...htmlFiles('').filter(f => !NOT_COPIED.includes(f)), ...htmlFiles('results')];
  let written = 0, removed = 0;
  for (const lang of Object.keys(LOCALES)) {
    const i18n = loadI18n(lang), keep = new Set();
    for (const p of pages) {
      const out = translate(fs.readFileSync(path.join(ROOT, p), 'utf8'), p, lang, i18n);
      const to = path.join(ROOT, lang, p);
      keep.add(`${lang}/${p}`);
      if (fs.existsSync(to) && fs.readFileSync(to, 'utf8') === out) continue;
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, out);
      written++;
    }
    for (const f of htmlFiles(lang)) if (!keep.has(f)) { fs.unlinkSync(path.join(ROOT, f)); removed++; }
  }
  console.log(`✓ ${pages.length} pages in ${Object.keys(LOCALES).length} languages: ${written} written, ${removed} removed`);
}
if (require.main === module) main();
module.exports = { parse, write, translate, loadI18n };
