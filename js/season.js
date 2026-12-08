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

  // Season in progress (data/season.json). Also exposes the past seasons with
  // data (season.archive = { "2025": ["motogp", "moto2", "moto3"], ... }).
  function seasonInfo() {
    if (!seasonPromise) {
      seasonPromise = getJson('data/season.json')
        .catch(function () { return { year: new Date().getFullYear() }; })
        .then(function (s) { window.OVR_SEASON_YEAR = String(s.year); return s; });
    }
    return seasonPromise;
  }
  window.siteCurrentSeason = function () {
    return seasonInfo().then(function (s) { return String(s.year); });
  };

  // Year requested in the link (?year=2026) or the season in progress.
  window.siteSeasonYear = function () {
    var fromUrl = new URLSearchParams(window.location.search).get('year');
    if (fromUrl && /^\d{4}$/.test(fromUrl)) {
      seasonInfo();
      return Promise.resolve(fromUrl);
    }
    return window.siteCurrentSeason();
  };

  // Seasons that can be shown for a championship, newest first.
  window.siteSeasonsFor = function (cat) {
    return seasonInfo().then(function (s) {
      var years = [String(s.year)];
      Object.keys(s.archive || {}).forEach(function (y) {
        if (!cat || (s.archive[y] || []).indexOf(cat) !== -1) years.push(String(y));
      });
      return years.filter(function (y, i) { return years.indexOf(y) === i; }).sort().reverse();
    });
  };

  // Standings of a season in the shape of data/standings_latest.json
  // ({ motogp: [...], motogp_constructors: [...], motogp_teams: [...], _updated }).
  // Season in progress: data/standings_latest.json. Past seasons: the final
  // standings in data/<category>/<year>.json, for the categories asked for.
  window.loadSeasonRecord = function (year, cats) {
    return window.siteCurrentSeason().then(function (current) {
      if (!year || String(year) === current) return getJson('data/standings_latest.json?t=' + Date.now());
      var list = cats && cats.length ? cats : ['motogp', 'moto2', 'moto3'];
      return Promise.all(list.map(function (c) {
        return getJson('data/' + c + '/' + year + '.json').catch(function () { return null; });
      })).then(function (docs) {
        var record = { _season: Number(year), _updated: '' };
        docs.forEach(function (d, i) {
          if (!d) return;
          var c = list[i];
          record[c] = d.riders || [];
          record[c + '_constructors'] = d.constructors || [];
          record[c + '_teams'] = d.teams || [];
          if (!record._updated) record._updated = d.lastUpdated || '';
        });
        return record;
      });
    });
  };

  // Season selector: a <select> that reloads the page with ?year=<season>.
  // el: element that receives the selector; nothing is shown with one season only.
  window.renderSeasonPicker = function (el, cat, year) {
    if (!el) return;
    window.siteSeasonsFor(cat).then(function (years) {
      if (years.indexOf(String(year)) === -1) years.push(String(year));
      if (years.length < 2) return;
      el.innerHTML = '<select class="season-picker" aria-label="Season">' + years.map(function (y) {
        return '<option value="' + y + '"' + (y === String(year) ? ' selected' : '') + '>' + y + '</option>';
      }).join('') + '</select>';
      el.querySelector('select').addEventListener('change', function (e) {
        var q = new URLSearchParams(location.search);
        q.set('year', e.target.value);
        q.delete('round');
        location.search = q.toString();
      });
    });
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
