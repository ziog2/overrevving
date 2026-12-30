// Shared by every public page:
//  - installable site (service worker sw.js + manifest.webmanifest)
//  - "Share" button: shares / copies the link of the page as it is now
//    (event pages: GP and session included, e.g. event.html?round=R22&session=race)
//  - opening a link with &session=<id> scrolls to that session and highlights it
//  - "results available" notifications (bell button), from data/results_feed.json
(function () {
  'use strict';
  var NOTIFY_KEY = 'overrevving_notify';
  var SEEN_KEY = 'overrevving_last_result';

  // ---------- Service worker ----------
  var swReady = null;
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    swReady = navigator.serviceWorker.register('/sw.js').then(function () {
      return navigator.serviceWorker.ready;
    }).catch(function () { return null; });
  }

  // ---------- Floating buttons ----------
  var css = '.ov-tools{position:fixed;right:16px;bottom:16px;z-index:150;display:flex;gap:8px}' +
    '.ov-tool{width:42px;height:42px;border-radius:50%;border:1px solid var(--card-border,#3a3a42);' +
    'background:var(--card-bg,#2c2c32);color:var(--text-main,#e0e0e0);font-size:17px;cursor:pointer;' +
    'display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,.45)}' +
    '.ov-tool:hover{background:var(--hover-bg,#333340)}.ov-tool.on{border-color:#f1c40f;color:#f1c40f}' +
    '.ov-toast{position:fixed;left:50%;bottom:72px;transform:translateX(-50%);background:#2c2c32;' +
    'border:1px solid #3a3a42;color:#fff;padding:9px 16px;border-radius:10px;font:600 13px Inter,sans-serif;' +
    'z-index:160;opacity:0;transition:opacity .2s;pointer-events:none;max-width:90vw;text-align:center}' +
    '.ov-toast.show{opacity:1}' +
    '.col-card{position:relative}.ov-link{position:absolute;top:8px;right:8px;z-index:3;border:0;background:transparent;' +
    'color:var(--text-sub,#888);cursor:pointer;font-size:13px;padding:2px 4px;border-radius:6px}.ov-link:hover{color:#fff;background:rgba(255,255,255,.08)}' +
    '.ov-highlight{animation:ovflash 2.4s ease-out 1}@keyframes ovflash{0%,40%{box-shadow:0 0 0 3px #f1c40f}100%{box-shadow:0 0 0 0 transparent}}';

  function toast(msg) {
    var t = document.querySelector('.ov-toast');
    if (!t) { t = document.createElement('div'); t.className = 'ov-toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  // Shared links are the English address: whoever opens it goes to their own language (js/i18n.js)
  function sharedPath() { return location.pathname.replace(/^\/(it|de|fr)(?=\/|$)/, ''); }
  function share() {
    var url = (location.origin + sharedPath() + location.search + location.hash).replace(/([?&])(?:source=pwa|lang=[a-z]*)&?/g, '$1').replace(/[?&]$/, '');
    var data = { title: document.title, url: url };
    if (navigator.share) { navigator.share(data).catch(function () {}); return; }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function () { toast('Link copied'); }, function () { prompt('Copy this link', url); });
    } else {
      prompt('Copy this link', url);
    }
  }

  // ---------- Notifications ----------
  function notifyOn() { return localStorage.getItem(NOTIFY_KEY) === '1' && window.Notification && Notification.permission === 'granted'; }

  function checkResults() {
    if (!notifyOn()) return;
    if (swReady) {
      swReady.then(function (reg) { if (reg && reg.active) reg.active.postMessage('check-results'); });
      return;
    }
    // No service worker (e.g. local file): notify from the page
    fetch('/data/results_feed.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      var items = d.items || [];
      if (!items.length) return;
      var seen = localStorage.getItem(SEEN_KEY);
      localStorage.setItem(SEEN_KEY, items[0].id);
      if (!seen) return;
      for (var i = 0; i < items.length && items[i].id !== seen && i < 3; i++) {
        new Notification('Overrevving', { body: items[i].title, icon: '/img/icon-192.png' });
      }
    }).catch(function () {});
  }

  function toggleNotify(btn) {
    if (!window.Notification) { toast('Notifications are not supported by this browser'); return; }
    if (notifyOn()) {
      localStorage.setItem(NOTIFY_KEY, '0');
      btn.classList.remove('on');
      toast('Results notifications off');
      return;
    }
    Notification.requestPermission().then(function (p) {
      if (p !== 'granted') { toast('Notifications blocked in the browser settings'); return; }
      localStorage.setItem(NOTIFY_KEY, '1');
      btn.classList.add('on');
      toast('You will be notified when new race results are online');
      if (swReady) {
        swReady.then(function (reg) {
          if (!reg) return;
          if (reg.active) reg.active.postMessage('check-results');
          // Installed app (Chrome/Edge/Android): checks also when the site is closed
          if (reg.periodicSync) reg.periodicSync.register('results', { minInterval: 60 * 60 * 1000 }).catch(function () {});
        });
      } else {
        checkResults();
      }
    });
  }

  // ---------- Deep link to a session (?session=race) ----------
  function openSession() {
    var id = new URLSearchParams(location.search).get('session');
    if (!id) return;
    var tries = 0;
    (function look() {
      if (window.sessionTabsOpen && document.querySelector('.st-bar') && window.sessionTabsOpen(id)) return;
      var col = document.querySelector('.col-card[data-session="' + id + '"]');
      if (!col) { if (++tries < 40) setTimeout(look, 250); return; }
      if (col.style.display === 'none') col.style.display = '';
      col.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'center' });
      col.classList.add('ov-highlight');
    })();
  }

  // Small link button on every session column of the event pages
  function addSessionLinks() {
    document.querySelectorAll('.col-card[data-session]').forEach(function (col) {
      if (col.querySelector(':scope > .ov-link')) return;
      var b = document.createElement('button');
      b.className = 'ov-link'; b.type = 'button'; b.textContent = '🔗';
      b.title = 'Copy the link to this session';
      b.onclick = function (e) {
        e.stopPropagation();
        var q = new URLSearchParams(location.search);
        q.set('session', col.dataset.session);
        q.delete('lang');
        var url = location.origin + sharedPath() + '?' + q.toString();
        if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast('Session link copied'); });
        else prompt('Copy this link', url);
      };
      col.appendChild(b);
    });
  }

  function init() {
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    var box = document.createElement('div');
    box.className = 'ov-tools';
    box.innerHTML = '<button class="ov-tool" type="button" title="Results notifications" aria-label="Results notifications">🔔</button>' +
      '<button class="ov-tool" type="button" title="Share this page" aria-label="Share this page">↗</button>';
    document.body.appendChild(box);
    var bell = box.children[0];
    if (notifyOn()) bell.classList.add('on');
    bell.onclick = function () { toggleNotify(bell); };
    box.children[1].onclick = share;
    openSession();
    addSessionLinks();
    var n = 0, t = setInterval(function () { addSessionLinks(); if (++n > 20) clearInterval(t); }, 500);
    checkResults();
    setInterval(function () { if (document.visibilityState === 'visible') checkResults(); }, 3 * 60 * 1000);
  }

  // Event pages call this when the GP shown is not in the link yet,
  // so the address can be shared as it is.
  window.setShareableParams = function (params) {
    var q = new URLSearchParams(location.search);
    Object.keys(params).forEach(function (k) { if (params[k]) q.set(k, params[k]); });
    history.replaceState(null, '', location.pathname + '?' + q.toString() + location.hash);
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
