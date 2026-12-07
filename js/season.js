// Season shown by the site and its calendars.
//   data/season.json            -> season in progress (switched automatically by
//                                  .github/scripts/season_rollover.js)
//   data/calendars/<year>.json  -> race calendars of every series, MotoGP GP list
//                                  and tests (single source for all pages)
(function () {
  'use strict';
  var seasonPromise = null;
  var calendarPromises = {};

  function getJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(r.status + ' ' + url);
      return r.json();
    });
  }

  // Year requested in the link (?year=2026) or the season in progress.
  window.siteSeasonYear = function () {
    var fromUrl = new URLSearchParams(window.location.search).get('year');
    if (fromUrl && /^\d{4}$/.test(fromUrl)) return Promise.resolve(fromUrl);
    if (!seasonPromise) {
      seasonPromise = getJson('data/season.json')
        .then(function (s) { return String(s.year); })
        .catch(function () { return String(new Date().getFullYear()); })
        .then(function (y) { window.OVR_SEASON_YEAR = y; return y; });
    }
    return seasonPromise;
  };

  window.loadSeasonCalendar = function (year) {
    if (!calendarPromises[year]) {
      calendarPromises[year] = getJson('data/calendars/' + year + '.json').catch(function () { return null; });
    }
    return calendarPromises[year];
  };

  // Writes the year into every element marked data-season-year and into the tab title.
  window.showSeasonYear = function (year) {
    document.querySelectorAll('[data-season-year]').forEach(function (el) { el.textContent = year; });
    document.title = document.title.replace(/\b20\d{2}\b/, year);
  };
})();
