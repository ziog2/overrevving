// Season shown by the site and its calendars.
//   data/season.json            -> season in progress: "year" (MotoGP) and "series"
//                                  (each championship changes year at its own first
//                                  race), switched by season_rollover.js and
//                                  series_rollover.py in .github/scripts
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
  // fresh: read the file again (a page left open while a season starts).
  function seasonInfo(fresh) {
    if (!seasonPromise || fresh) {
      var before = seasonPromise;
      seasonPromise = getJson('/data/season.json' + (fresh ? '?t=' + Date.now() : ''))
        .catch(function () { return before; })
        .then(function (s) {
          if (!s) throw new Error('no season');
          return s;
        })
        .catch(function () { return { year: new Date().getFullYear() }; })
        .then(function (s) {
          window.OVR_SEASON_YEAR = String(s.year);
          try { localStorage.setItem('overrevving_season_year', String(s.year)); } catch (e) { /* private mode */ }
          return s;
        });
    }
    return seasonPromise;
  }
  window.siteSeasonInfo = seasonInfo;
  function seriesSeason(info, cat) { return String((cat && info.series && info.series[cat]) || info.year); }
  window.siteSeriesSeason = seriesSeason;
  // Season in progress of a championship (without cat: MotoGP's)
  window.siteCurrentSeason = function (cat) {
    return seasonInfo().then(function (s) { return seriesSeason(s, cat); });
  };

  // Year requested in the link (?year=2026) or the season in progress.
  window.siteSeasonYear = function (cat) {
    var fromUrl = urlYear();
    if (fromUrl) {
      seasonInfo();
      window.OVR_PAGE_YEAR = fromUrl;
      return Promise.resolve(fromUrl);
    }
    return window.siteCurrentSeason(cat).then(function (y) { window.OVR_PAGE_YEAR = y; return y; });
  };

  function urlYear() {
    var y = new URLSearchParams(window.location.search).get('year');
    return y && /^\d{4}$/.test(y) ? y : null;
  }

  // Season a first-time visitor lands on (home page): the season of the past
  // year until 15 January, the new year from then on (e.g. 2026 until
  // 14 Jan 2027, 2027 from 15 Jan 2027).
  window.siteDefaultYear = function (now) {
    var d = now || new Date();
    var y = d.getFullYear();
    return String(d.getMonth() === 0 && d.getDate() < 15 ? y - 1 : y);
  };

  // Season of the MotoGP tests of test_event.html (js/motogp_tests_*.js, loaded by hand)
  window.SITE_TESTS_YEAR = '2026';

  // Words of the season pages for the off-road championships, where the short race is the
  // Qualifying Race (MXGP, MX2) or does not exist (Supercross).
  var MX = {
    shortRace: 'Qualifying Race', shortRaces: 'Qualifying Races', shortHead: 'QR', mainTab: 'Race 1 + 2',
    gained: 'Average of Qualifying Race place − finish in Race 1 and 2'
  };
  var SX = {
    poles: 'Fastest qualifier', pole: 'time',
    zero: ' · rounds entered without points, main event missed included',
    gained: 'Average of qualifying place − finish, riders of the main event only',
    makers: 'Unofficial', teams: 'Unofficial', oneDay: true, // the official manufacturers' table is one for 450 + 250 together: these are per class, computed by the site
    makersNote: 'Unofficial: calculated by Overrevving for this class only, best rider of each make in every round. The official Manufacturers Championship adds 450 and 250 together.',
    official: true, // data/sx_manufacturers/<year>.json
    teamsNote: 'Unofficial: calculated by Overrevving. Sum of the championship points of all the riders of each team.'
  };
  window.siteOffroad = function (cat) {
    return { mxgp: MX, mx2: MX, sx450: SX, sx250e: SX, sx250w: SX }[cat] || null;
  };

  // Season chosen with a season menu, remembered on this browser until the
  // default season moves on (then visitors start again from the new season).
  var CHOICE_KEY = 'overrevving_year_choice';
  window.siteRememberYear = function (year) {
    try {
      localStorage.setItem(CHOICE_KEY, JSON.stringify({ year: String(year), base: window.siteDefaultYear() }));
    } catch (e) { /* private mode */ }
  };
  window.siteChosenYear = function () {
    try {
      var c = JSON.parse(localStorage.getItem(CHOICE_KEY) || 'null');
      if (c && c.base === window.siteDefaultYear() && /^\d{4}$/.test(c.year)) return c.year;
    } catch (e) { /* ignore */ }
    return null;
  };

  // Year of the home page: link (?year=) > season chosen earlier > default season.
  window.siteHomeYear = function () {
    var y = urlYear() || window.siteChosenYear() || window.siteDefaultYear();
    seasonInfo();
    window.OVR_PAGE_YEAR = y;
    return y;
  };

  // ---- Favourite riders/drivers, saved per season ----
  // localStorage "overrevving_favorites_<year>" = ["<series>:<full name>", ...].
  // The old single list "overrevving_favorites" (before seasons had their own
  // list) becomes the list of the 2026 season the first time it is read.
  var FAV_PREFIX = 'overrevving_favorites';
  var LEGACY_FAV_YEAR = '2026';
  window.siteFavYear = function () {
    var y = urlYear() || window.OVR_PAGE_YEAR || window.OVR_SEASON_YEAR;
    if (!y) { try { y = localStorage.getItem('overrevving_season_year'); } catch (e) { /* ignore */ } }
    return String(y || new Date().getFullYear());
  };
  window.siteLoadFavs = function (year) {
    var y = String(year || window.siteFavYear());
    try {
      var raw = localStorage.getItem(FAV_PREFIX + '_' + y);
      if (raw === null && y === LEGACY_FAV_YEAR) raw = localStorage.getItem(FAV_PREFIX);
      return new Set(JSON.parse(raw || '[]'));
    } catch (e) { return new Set(); }
  };
  window.siteSaveFavs = function (favs, year) {
    var y = String(year || window.siteFavYear());
    try { localStorage.setItem(FAV_PREFIX + '_' + y, JSON.stringify(Array.from(favs))); } catch (e) { /* private mode */ }
  };

  // Seasons that can be shown for a championship, newest first.
  window.siteSeasonsFor = function (cat) {
    return seasonInfo().then(function (s) {
      var years = [seriesSeason(s, cat)];
      Object.keys(s.archive || {}).forEach(function (y) {
        if (!cat || (s.archive[y] || []).indexOf(cat) !== -1) years.push(String(y));
      });
      return years.filter(function (y, i) { return years.indexOf(y) === i; }).sort().reverse();
    });
  };

  // Standings of a season in the shape of data/standings_latest.json
  // ({ motogp: [...], motogp_constructors: [...], motogp_teams: [...], _updated }).
  // Season in progress: data/standings/<category>.json for one championship, else
  // data/standings_latest.json (all of them). Past seasons: the final standings in
  // data/<category>/<year>.json, for the categories asked for.
  window.loadSeasonRecord = function (year, cats) {
    return seasonInfo().then(function (info) {
      var list = cats && cats.length ? cats : ['motogp', 'moto2', 'moto3'];
      var isLive = function (c) { return !year || String(year) === seriesSeason(info, c); };
      var all = function () { return getJson('/data/standings_latest.json?t=' + Date.now()); };
      var latest = !list.some(isLive) ? null
        : list.length === 1 ? getJson('/data/standings/' + list[0] + '.json').catch(all) : all();
      if (list.every(isLive)) return latest;
      return Promise.all(list.map(function (c) {
        if (isLive(c)) {
          return latest.then(function (r) {
            return { riders: r[c], constructors: r[c + '_constructors'], teams: r[c + '_teams'], lastUpdated: r._updated };
          });
        }
        return getJson('/data/' + c + '/' + year + '.json').catch(function () { return null; });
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
        window.siteRememberYear(e.target.value);
        q.delete('round');
        location.search = q.toString();
      });
    });
  };

  window.loadSeasonCalendar = function (year) {
    if (!calendarPromises[year]) {
      calendarPromises[year] = getJson('/data/calendars/' + year + '.json').catch(function () { return null; });
    }
    return calendarPromises[year];
  };

  // Writes the year into every element marked data-season-year and into the tab title.
  window.showSeasonYear = function (year) {
    document.querySelectorAll('[data-season-year]').forEach(function (el) { el.textContent = year; });
    document.title = document.title.replace(/\b20\d{2}\b/, year);
  };
})();
