// Loads the data of a single Grand Prix for the event pages.
// The data comes from data/rounds/<year>/<class>/<SHORT>.json, written by
// .github/scripts/build_round_files.js, and is exposed under the same global
// names the page code already uses (STATIC_EVENT_DATA, EVENT_LAPS_DATA, ...).
(function () {
  'use strict';
  var indexCache = {};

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
      indexCache[key] = getJson('data/rounds/' + key + '/index.json').catch(function () { return null; });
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

  window.loadEventRoundData = function (cls, year, short) {
    return window.loadRoundIndex(cls, year).then(function (idx) {
      // Every global exists (empty when the GP has no data yet), so the page
      // shows "no data" instead of failing.
      ((idx && idx.globals) || []).forEach(function (name) { window[name] = {}; });
      return getJson('data/rounds/' + year + '/' + cls + '/' + short + '.json')
        .then(function (file) {
          Object.keys(file.globals || {}).forEach(function (name) { window[name] = file.globals[name]; });
          window.EVENT_ROUND_UPDATED = file.updated || '';
          return true;
        })
        .catch(function () { return false; });
    });
  };
})();

