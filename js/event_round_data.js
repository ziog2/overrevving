// Loads the data of a single Grand Prix for the event pages.
// The data comes from data/rounds/<year>/<class>/<SHORT>.json, written by
// .github/scripts/build_round_files.js, and is exposed under the same global
// names the page code already uses (STATIC_EVENT_DATA, EVENT_LAPS_DATA, ...).
(function () {
  'use strict';
  var indexCache = {}, loaded = '', watching = 0;

  function getJson(url) {
    // no-cache: the browser revalidates with the server (cheap 304 when
    // unchanged), so new session data shows up without a hard refresh.
    return fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error(res.status + ' ' + url);
      return res.json();
    });
  }

  window.loadRoundIndex = function (cls, year) {
    var key = year + '/' + cls;
    if (!indexCache[key]) {
      indexCache[key] = getJson('/data/rounds/' + key + '/index.json').catch(function () { return null; });
    }
    return indexCache[key];
  };

  // Latest round (in calendar order) that already has results; null if none.
  window.latestRoundWithData = function (cls, year, rounds) {
    return window.loadRoundIndex(cls, year).then(function (idx) {
      if (!idx || !Array.isArray(idx.withResults)) return null;
      var withData = new Set(idx.withResults);
      var latest = null;
      rounds.forEach(function (r) { if (withData.has(r.short)) latest = r; });
      return latest;
    });
  };

  // Is the GP under way? Text dates "29 May - 31 May 2026" or the ISO date of the last day (WorldSBK),
  // with a day of margin on both sides for the time zones and the late corrections of the results.
  function underWay(text) {
    var iso = /^\d{4}-\d{2}-\d{2}$/.test(text), parts = String(text || '').split(' - ');
    var end = Date.parse(iso ? text : parts[parts.length - 1] + ' UTC');
    var start = iso ? end - 2 * 864e5 : Date.parse(parts[0] + ' ' + String(text).slice(-4) + ' UTC');
    if (isNaN(start) || isNaN(end)) return false;
    if (start > end) start -= 365 * 864e5;
    return Date.now() > start - 864e5 && Date.now() < end + 2 * 864e5;
  }

  // On race weekends an open page looks for new data every minute and redraws itself when there is
  // some, on the same tab and at the same scroll position. Nothing is asked while the page is hidden.
  window.watchEventRound = function (cls, year, short, date, redraw) {
    clearInterval(watching);
    if (!underWay(date)) return;
    var busy = false;
    watching = setInterval(function () {
      if (busy || document.hidden) return;
      busy = true;
      var live = window.EVENT_LIVE;  // sessions of the official live API (event.html)
      Promise.all([
        getJson('/data/rounds/' + year + '/' + cls + '/' + short + '.json').then(function (f) { return JSON.stringify(f) !== loaded; }, function () { return false; }),
        live ? getJson(live.url).then(function (list) {
          return list.filter(function (s) { return s.status === 'FINISHED'; }).map(function (s) { return s.id; }).sort().join() !== live.signature;
        }).catch(function () { return false; }) : false,
        window.eventForecastChanged ? eventForecastChanged() : false  // js/event_forecast.js
      ]).then(function (changed) {
        if (!changed.some(Boolean)) return null;
        var y = window.scrollY, tab = window.sessionTabsCurrent && window.sessionTabsCurrent();
        if (tab) {
          var q = new URLSearchParams(location.search);
          q.set('session', tab);
          history.replaceState(null, '', location.pathname + '?' + q.toString() + location.hash);
        }
        indexCache = {};
        document.body.style.minHeight = document.body.scrollHeight + 'px';  // the page keeps its height while it is drawn again
        return Promise.resolve(redraw()).then(function () {
          requestAnimationFrame(function () { window.scrollTo(0, y); document.body.style.minHeight = ''; });
        });
      }).catch(function () { /* next minute */ }).then(function () { busy = false; });
    }, 60000);
  };

  window.loadEventRoundData = function (cls, year, short) {
    return window.loadRoundIndex(cls, year).then(function (idx) {
      // Every global exists (empty when the GP has no data yet), so the page
      // shows "no data" instead of failing.
      ((idx && idx.globals) || []).forEach(function (name) { window[name] = {}; });
      return getJson('/data/rounds/' + year + '/' + cls + '/' + short + '.json')
        .then(function (file) {
          Object.keys(file.globals || {}).forEach(function (name) { window[name] = file.globals[name]; });
          window.EVENT_ROUND_UPDATED = file.updated || '';
          loaded = JSON.stringify(file);
          return true;
        })
        .catch(function () { return false; });
    });
  };
})();

