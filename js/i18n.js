// Overrevving – languages of the site: English (as written in the pages), Italian, German, French.
// Loaded first in <head> of every public page. In English it only adds the language menu.
// In the other languages it loads js/lang/<lang>.js and translates whatever the pages write:
// texts, tooltips, page title and the words drawn on the charts. The pages stay written in English
// only, so a new text shows up in English until it is added to the three dictionaries.
//
// Address: English at the root (/motogp.html), the others in their folder (/it/motogp.html), made by
// .github/scripts/build_language_pages.js. The folder decides the language. At an English address
// the reader goes to the folder of the language chosen in the menu, else of the browser's one.
// Old links with ?lang=it go to /it/ too. A page with data-no-folder on this script (404.html)
// has no copy in the folders: it is translated where it is.
//
// Dictionary: { 'English': 'Translation' }. In the English text
//   #     a number (12, 1.754, 1:44.962)
//   {}    any text (a name, a circuit...); translated in turn when it is in the dictionary
//   <a>…</a>  first inner tag of a sentence, whatever it is (<b>, <a>, <span>…), <b/> the second one, empty (<br>)
// In the translation # and {} are taken in the same order, or by position with {1}, {2}…
// Text in parts joined by " · " is translated part by part when the whole is not in the dictionary.
// The texts written by the AI and the news are in data/i18n/<lang>/ (translate_texts.py).
(function () {
  'use strict';
  var NAMES = { en: 'English', it: 'Italiano', de: 'Deutsch', fr: 'Français' };
  var KEY = 'overrevving_lang';

  var FOLDER = /^\/(it|de|fr)(?=\/|$)/;

  function save(l) {
    try { localStorage.setItem(KEY, l); return localStorage.getItem(KEY) === l; } catch (e) { return false; }
  }
  // This page in another language; ?lang=en stays only when the choice cannot be saved
  function address(l, saved) {
    var q = new URLSearchParams(location.search);
    if (saved || l !== 'en') q.delete('lang'); else q.set('lang', l);
    var s = q.toString();
    return (l === 'en' ? '' : '/' + l) + location.pathname.replace(FOLDER, '') + (s ? '?' + s : '') + location.hash;
  }
  function own() {
    var saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
    if (NAMES[saved]) return saved;
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'];
    for (var i = 0; i < list.length; i++) {
      var l = String(list[i]).slice(0, 2).toLowerCase();
      if (NAMES[l]) return l;
    }
    return 'en';
  }

  var folder = (FOLDER.exec(location.pathname) || [])[1];
  var asked = new URLSearchParams(location.search).get('lang');
  if (!NAMES[asked]) asked = null;
  var LANG = asked || folder || own();
  var stored = asked && save(asked);   // the next pages too
  var I18N = window.I18N = { lang: LANG, t: function (s) { return s; } };
  document.documentElement.lang = LANG;

  var here = document.currentScript && document.currentScript.hasAttribute('data-no-folder');
  if (LANG !== (folder || 'en') && !here) {
    // Where the visitor came from, for js/stats.js: after the change of address it would be this site
    try { sessionStorage.setItem('ovr_ref', document.referrer); } catch (e) { /* storage blocked */ }
    window.stop();   // this page is not needed: no scripts, no counters
    location.replace(address(LANG, stored));
    return;
  }

  function choose(l) { location.href = address(l, save(l)); }

  // ---------- Language menu, in the empty right side of the header ----------
  function addMenu() {
    var spacers = document.querySelectorAll('.nav-container > .nav-spacer');
    var box = spacers[spacers.length - 1];
    if (!box || box.querySelector('select')) return;
    var s = document.createElement('select');
    s.className = 'lang-select';
    s.setAttribute('aria-label', 'Language');
    s.translate = false;
    Object.keys(NAMES).forEach(function (l) {
      var o = new Option(l.toUpperCase(), l, l === LANG, l === LANG);
      o.title = NAMES[l];
      s.add(o);
    });
    s.onchange = function () { choose(s.value); };
    box.classList.add('nav-lang');
    if (document.querySelector('.menu-btn')) document.body.classList.add('has-menu');
    box.appendChild(s);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addMenu);
  else addMenu();

  if (LANG === 'en') return;

  // ---------- Dictionary ----------
  var exact = Object.create(null), lower = Object.create(null), patterns = [], cache = new Map();
  var NUM = /\d+(?:[.,:]\d+)*/g, LETTER = /[A-Za-z]/, SYMBOL = /^[^A-Za-z0-9À-ž<'"’‘“”(+\-−–±]/;

  var ready = new Set(['Overrevving']);   // the translations, numbers as #
  function plain(s) { return s.replace(NUM, '#'); }
  function already(s) { return ready.has(plain(s)) || s.indexOf(' · ') > 0 && s.split(' · ').every(function (p) { return ready.has(plain(p)); }); }

  function add(dict) {
    Object.keys(dict).forEach(function (k) {
      if (k.indexOf('{}') < 0 && !(/#/.test(k) && /\d/.test(k))) { exact[k] = dict[k]; lower[k.toLowerCase()] = dict[k]; return; }
      var parts = k.split(/(\{\}|#)/), longest = '';
      var re = parts.map(function (p) {
        if (p === '{}') return '(.+?)';
        if (p === '#') return '(\\d+(?:[.,:]\\d+)*)';
        if (p.length > longest.length) longest = p;
        return p.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
      }).join('');
      patterns.push({ has: longest, dots: k.indexOf(' · ') >= 0, free: k.slice(0, 2) === '{}', size: k.replace(/\{\}|#/g, '').length, re: new RegExp('^' + re + '$'), to: dict[k] });
    });
    // Pages in /it/, /de/, /fr/ arrive already translated: a translation is not to be translated again
    var keys = new Set(Object.keys(dict).map(plain));
    Object.keys(dict).forEach(function (k) {
      var v = dict[k], p = plain(v);
      if (!/\{\d*\}/.test(v) && !keys.has(p)) ready.add(p);
    });
    // The most specific first
    patterns.sort(function (a, b) { return b.size - a.size; });
    cache.clear();
  }

  function fill(to, args) {
    var n = 0;
    return to.replace(/\{(\d*)\}|#/g, function (m, i) { var a = args[i ? i - 1 : n++]; return a == null ? '' : a; });
  }

  var DAYS = 'Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?';
  var MONTHS = 'January|February|March|April|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec';
  var DATE = new RegExp('^(?:(?:' + DAYS + '|' + MONTHS + ')\\b|[\\d\\s–\\-:,.()/])+$');
  var WORD = new RegExp('(\\d{1,2} )?\\b(?:(' + DAYS + ')|(' + MONTHS + '))\\b', 'g');
  function dates(s) {
    return s.replace(WORD, function (m, day, d, month) {
      var w = d || month, to = exact['date:' + (w.length > 4 ? w : w.slice(0, 3))] || w;
      return (day ? day.trim() + (LANG === 'de' && month ? '. ' : ' ') : '') + to;
    });
  }

  // Sentences are split at their inner tags, which stay as they are
  function inner(s) { return s.split(/(<\/?[a-z]\/?>)/).map(function (p) { return p[0] === '<' ? p : t(p); }).join(''); }

  function look(s) {
    if (exact[s] !== undefined) return exact[s];
    if (DATE.test(s) && !/^(Jan|August)$/.test(s)) return dates(s);   // riders called Jan and August
    var nums = s.match(NUM);
    if (nums) {
      var k = exact[s.replace(NUM, '#')];
      if (k !== undefined) return fill(k, nums);
    }
    for (var i = 0; i < patterns.length; i++) {
      var p = patterns[i];
      if (s.indexOf(p.has) < 0) continue;
      // A pattern stays inside one part of "a · b", unless it is about a sentence with tags
      if (!p.dots && s.indexOf(' · ') > 0 && s.indexOf('<') < 0) continue;
      var m = p.re.exec(s);
      // "{} season" is not for "← F1 season": the symbol stays in front (compose)
      if (!m || (p.free && SYMBOL.test(s))) continue;
      var args = m.slice(1), done = args.map(inner);
      // Short patterns ("{} laps") are for labels: not for a long sentence that ends in the same way
      if (p.size <= 20 && args.some(function (x, n) { return /[a-z)][.!?] [A-Z]/.test(x) || done[n] === x && x.indexOf(' · ') < 0 && x.split(' ').length > 8; })) continue;
      return fill(p.to, done);
    }
    return null;
  }
  function find(s) {
    var out = exact[s];
    if (out !== undefined) return out;
    if (already(s)) return s;
    // Several sentences one by one, before a pattern that starts in the first and ends in the last
    if (/[.!?] [A-Z0-9*±<]/.test(s) && (out = exact[s.replace(NUM, '#')]) === undefined && (out = sentences(s)) !== null) return out;
    out = look(s);
    if (out !== null) return out;
    if (/^[A-Z][^A-Z]/.test(s)) {            // "Drops at the end" from "drops at the end"
      out = look(s[0].toLowerCase() + s.slice(1));
      if (out !== null) return out[0].toUpperCase() + out.slice(1);
    }
    if (/[A-Z]{4}/.test(s) && s === s.toUpperCase()) {   // "SUPERPOLE RACE" from "Superpole Race"
      out = lower[s.toLowerCase().replace(NUM, '#')];
      if (out !== undefined) return fill(out, s.match(NUM) || []).toUpperCase();
    }
    out = lower[s.toLowerCase().replace(NUM, '#')];
    return out === undefined ? null : fill(out, s.match(NUM) || []);
  }

  // Several sentences, only when every one is known
  function sentences(body) {
    var list = body.split(/([.!?]) (?=[A-Z0-9*±<])/), all = [];
    if (list.length < 2) return null;
    for (var i = 0; i < list.length; i += 2) {
      var out = find(list[i] + (list[i + 1] || ''));
      if (out === null && list[i].indexOf(' · ') < 0 && i + 1 < list.length && (out = find(list[i])) !== null) out += list[i + 1];
      if (out === null) return null;
      all.push(out);
    }
    return all.join(' ');
  }

  // Text not in the dictionary as a whole: symbols around it, sentences, parts
  function compose(body) {
    var m = /^([^A-Za-z0-9À-ž<]*)(.*?)([^A-Za-z0-9À-ž>%)]*)$/.exec(body), out;
    if (m[1] || m[3]) {
      if (m[1] && (out = find(m[2] + m[3])) !== null) return m[1] + out;
      if ((out = find(m[2])) !== null) return m[1] + out + m[3];
    }
    var seps = [' · ', ' | ', ': ', ', '];
    for (var k = 0; k < seps.length; k++) {
      if (body.indexOf(seps[k]) < 0 || (k > 1 && body.length > 160)) continue;
      var parts = body.split(seps[k]);
      // "a, b" and "a: b" only for labels, not for a sentence that is not in the dictionary
      if (k > 1 && parts.some(function (x) { return x.split(' ').length > 6 && t(x) === x; })) continue;
      var done = parts.map(function (x) { return t(x); });
      if (done.some(function (x, i) { return x !== parts[i]; })) return done.join(k === 2 && LANG === 'fr' ? ' : ' : seps[k]);
    }
    return null;
  }

  function t(text) {
    if (typeof text !== 'string' || !LETTER.test(text)) return text;
    var hit = cache.get(text);
    if (hit !== undefined) return hit;
    var body = text.replace(/\s+/g, ' ').trim(), out = find(body);
    if (out === null) out = compose(body);
    if (out === null && I18N.missing) I18N.missing(body);
    out = out === null ? text : /^\s*/.exec(text)[0] + out + /\s*$/.exec(text)[0];
    if (cache.size > 20000) cache.clear();
    cache.set(text, out);
    if (out.length > 12 && !cache.has(out)) cache.set(out, out);   // a script may read a text back and write it again
    return out;
  }
  I18N.t = t;
  I18N.find = find;   // build_language_pages.js
  I18N.add = add;

  // ---------- Page ----------
  var SKIP = /^(SCRIPT|STYLE|TEXTAREA|CODE|CANVAS|NOSCRIPT)$/;
  var INLINE = /^(A|B|BR|CODE|EM|I|SMALL|SPAN|STRONG|SUB|SUP|TSPAN|U)$/i;
  var ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'label', 'data-label', 'data-tip', 'content'];
  var done = new WeakMap();  // text node -> what was written there
  var whole = new WeakMap(); // element -> its content after the translation

  function frozen(el) { return el.closest && el.closest('[translate="no"]'); }

  // News and AI texts: translated whole or left in English
  var PROSE = '.news-title, .news-summary, .news-meta, .ai-insight-body p:not(.ai-note)';

  // A sentence with tags inside: "Won by <1>Bezzecchi</1>"
  function template(el, kids) {
    var s = '';
    for (var c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) s += c.data;
      else if (c.nodeType === 1) {
        if (!INLINE.test(c.nodeName)) return null;
        kids.push(c);
        if (kids.length > 26) return null;
        var n = String.fromCharCode(96 + kids.length);
        if (!c.firstChild) s += '<' + n + '/>';
        else { var inner = template(c, kids); if (inner === null) return null; s += '<' + n + '>' + inner + '</' + n + '>'; }
      }
    }
    return s;
  }
  function sentence(el) {
    if (!el.firstElementChild || el.childNodes.length > 60) return false;
    var text = false;
    for (var c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3 && LETTER.test(c.data)) text = true;
      if (c.nodeType === 1 && !INLINE.test(c.nodeName)) return false;
    }
    if (!text) return false;
    var kids = [], s = template(el, kids);
    if (s === null) return false;
    s = s.replace(/\s+/g, ' ').trim();
    if (whole.get(el) === s) return true;
    if (s.length > 120 && el.closest(PROSE)) return false;
    var out = find(s);
    if (!out) { if (I18N.missingSentence) I18N.missingSentence(s); return false; }
    var stack = [el];
    kids.forEach(function (k) { if (k.firstChild) k.textContent = ''; });
    el.textContent = '';
    out.split(/(<\/?[a-z]\/?>)/).forEach(function (p) {
      var m = /^<(\/?)([a-z])(\/?)>$/.exec(p), top = stack[stack.length - 1];
      if (!m) {
        if (p) { var node = document.createTextNode(p); done.set(node, p); top.appendChild(node); }
      } else if (m[1]) stack.pop();
      else { var k = kids[m[2].charCodeAt(0) - 97]; if (k) { top.appendChild(k); if (!m[3]) stack.push(k); } }
    });
    whole.set(el, template(el, []).replace(/\s+/g, ' ').trim());
    return true;
  }

  function prose(s) {
    var m = /^(\s*·?\s*)([\s\S]*?)(\s*)$/.exec(s), text = m[2].replace(/\s+/g, ' '), out = exact[text];
    return out ? m[1] + out + m[3] : s;
  }

  function textNode(n) {
    if (done.get(n) === n.data) return;
    var long = n.data.length > 25 && n.parentNode && n.parentNode.closest && n.parentNode.closest(PROSE);
    var out = long ? prose(n.data) : t(n.data);
    done.set(n, out);
    if (out !== n.data) n.data = out;
  }
  function attrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i], v = el.getAttribute(a);
      if (!v || (a === 'content' && el.getAttribute('name') !== 'description')) continue;
      var was = done.get(el) || {};
      if (was[a] === v) continue;
      was[a] = t(v);
      done.set(el, was);
      if (was[a] !== v) el.setAttribute(a, was[a]);
    }
  }
  function walk(n) {
    if (n.nodeType === 3) { textNode(n); return; }
    if (n.nodeType !== 1 || SKIP.test(n.nodeName) || n.getAttribute('translate') === 'no') return;
    attrs(n);
    if (sentence(n)) {
      n.querySelectorAll('*').forEach(attrs);
      return;
    }
    for (var c = n.firstChild; c; c = c.nextSibling) walk(c);
  }

  new MutationObserver(function (list) {
    var seen = new Set();
    list.forEach(function (m) {
      if (m.type === 'attributes') { if (!frozen(m.target)) attrs(m.target); return; }
      // The parent too: a sentence can arrive in pieces while the page loads
      var el = m.type === 'characterData' ? m.target.parentNode : m.target;
      if (el && el.nodeType === 1 && INLINE.test(el.nodeName) && el.parentNode && el.parentNode.nodeType === 1) el = el.parentNode;
      if (!el || el.nodeType !== 1 || seen.has(el) || !el.isConnected || SKIP.test(el.nodeName) || frozen(el)) return;
      if (m.type === 'childList' && !sentence(el)) {
        m.addedNodes.forEach(function (n) { if (n.isConnected && !seen.has(n)) { seen.add(n); walk(n); } });
        return;
      }
      seen.add(el);
      if (m.type === 'characterData' && !sentence(el)) textNode(m.target);
    });
  }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });

  // ---------- Words drawn on the charts ----------
  var ctx = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  if (ctx) ['fillText', 'strokeText', 'measureText'].forEach(function (f) {
    var own = ctx[f];
    ctx[f] = function (s) {
      var a = Array.prototype.slice.call(arguments);
      a[0] = t(typeof s === 'number' ? String(s) : s);
      return own.apply(this, a);
    };
  });
  ['alert', 'confirm', 'prompt'].forEach(function (f) {
    var own = window[f];
    window[f] = function (m, v) { return f === 'prompt' ? own.call(window, t(m), v) : own.call(window, t(m)); };
  });

  // ---------- News and AI texts: their translations are read together with them ----------
  var ownFetch = window.fetch;
  window.fetch = function (url) {
    var res = ownFetch.apply(window, arguments);
    var m = /(?:^|\/)data\/(news_home|commentary\/.+)\.json/.exec(typeof url === 'string' ? url : '');
    if (!m || /index$/.test(m[1])) return res;
    var tr = ownFetch('/data/i18n/' + LANG + '/' + m[1] + '.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) { Object.keys(d).forEach(function (k) { exact[k] = d[k]; }); cache.clear(); } }).catch(function () { /* not translated yet: English */ });
    return tr.then(function () { return res; });
  };

  document.write('<script src="/js/lang/' + LANG + '.js"><\/script>');
})();
