// Overrevving – F1 season page (f1.html): header, standings, calendar and results grid.
// Charts, team-mate battles and AI commentary: js/season_charts.js, shared with the other season pages.
(function () {
  'use strict';
  var S = null, YEAR = null, MODE = 'hist';
  var PHONE_ROWS = 15; // as in js/standings_tables.js
  var esc = F1.esc;

  function teamCol(id) { return F1.teamColour(S, id); }

  // ---------------- standings ----------------
  // Totals on the same vertical line, as in js/standings_tables.js
  function ptsWidth(rows) {
    return ' style="--pts-w:' + Math.max.apply(null, rows.map(function (x) { return String(x.pts).length; })) + 'ch"';
  }
  function renderTeams() {
    var rows = (S.standings.teams || []);
    var lead = rows.length ? rows[0].pts : 0;
    document.getElementById('teams-count').textContent = rows.length ? 'after round ' + S.standings.rounds : '';
    if (!rows.length) { document.getElementById('teams-table').innerHTML = '<div class="empty">No results yet</div>'; return; }
    var h = '<table class="data-table"' + ptsWidth(rows) + '><thead><tr><th>Pos</th><th>Team</th><th class="r">Wins</th><th class="pts-col">Pts</th></tr></thead><tbody>';
    rows.forEach(function (t, i) {
      var team = S.teamById[t.id] || { name: t.id };
      h += '<tr class="pos-' + (i + 1) + '"><td>' + (i + 1) + '</td><td class="name"><span class="team-bar" style="background:' + teamCol(t.id) + '"></span>' +
        esc(team.name) + '</td><td class="r muted">' + (t.wins || '') + '</td><td class="pts-col"><b>' + t.pts + '</b>' +
        (i ? '<span class="gap">−' + +(lead - t.pts).toFixed(1) + '</span>' : '') + '</td></tr>';
    });
    document.getElementById('teams-table').innerHTML = h + '</tbody></table>';
  }

  function renderDrivers() {
    var rows = (S.standings.drivers || []).map(function (r) {
      var pts = MODE === 'hist' ? r.pts : r[MODE].reduce(function (a, b) { return a + b; }, 0);
      return { r: r, pts: +pts.toFixed(1) };
    });
    if (MODE !== 'hist') rows.sort(function (a, b) { return b.pts - a.pts; });
    document.getElementById('drivers-count').textContent = rows.length + ' drivers';
    if (!rows.length) { document.getElementById('drivers-table').innerHTML = '<div class="empty">No results yet</div>'; return; }
    var lead = rows[0].pts;
    var h = '<table class="data-table"' + ptsWidth(rows) + '><thead><tr><th>Pos</th><th>Driver</th><th class="r">' + (MODE === 'spr' ? '' : 'Wins') + '</th><th class="pts-col">Pts</th><th class="star-col"></th></tr></thead><tbody>';
    rows.forEach(function (x, i) {
      var d = S.driverById[x.r.id] || { first: '', last: x.r.id, team: '' };
      var team = S.teamById[d.team] || { name: '' };
      var key = F1.favKey(S, x.r.id);
      h += '<tr class="pos-' + (i + 1) + (F1.isFav(key) ? ' favorite' : '') + '"><td>' + (i + 1) + '</td><td class="name"><span class="team-bar" style="background:' + teamCol(d.team) + '"></span><span>' +
        esc(d.first) + ' <b>' + esc(d.last) + '</b><span class="sub">' + esc(team.name) + '</span></span></td>' +
        '<td class="r muted">' + (MODE === 'spr' ? '' : (x.r.wins || '')) + '</td><td class="pts-col"><b>' + x.pts + '</b>' +
        (i ? '<span class="gap">−' + +(lead - x.pts).toFixed(1) + '</span>' : '') + '</td><td class="star-col">' + F1.favButton(key) + '</td></tr>';
    });
    // Phones: first 15 (and the favourites), the others behind a button (css .rows-more)
    var el = document.getElementById('drivers-table');
    var more = rows.length > PHONE_ROWS && !el.classList.contains('show-all');
    el.classList.toggle('rows-more', more);
    el.innerHTML = h + '</tbody></table>' + (more ? '<button type="button" class="show-all-btn">Show all ' + rows.length + ' drivers</button>' : '');
    if (more) el.querySelector('.show-all-btn').addEventListener('click', function () {
      el.classList.add('show-all');
      el.classList.remove('rows-more');
      this.remove();
    });
  }

  // ---------------- calendar ----------------
  function winnerOf(round) {
    var res = (S.results[String(round)] || {}).R;
    if (!res || !res.length) return null;
    return res[0][2];
  }

  function renderCalendar(status) {
    var h = '';
    S.rounds.forEach(function (r) {
      var st = status[r.round];
      var cls = st === 'past' ? ' past' : (st === 'live' || st === 'next') ? ' next' : '';
      var right = '';
      var w = winnerOf(r.round);
      if (w) {
        var d = S.driverById[w];
        right = '<span class="team-dot" style="background:' + teamCol(d ? d.team : '') + '"></span>' + esc(d ? d.code : w);
      } else if (st === 'live') right = '<span class="badge" style="background:var(--series);border-color:var(--series);color:#fff">LIVE WEEKEND</span>';
      else if (st === 'next') right = 'in ' + F1.countdown(r.sessions.R || r.date);
      h += '<a class="cal-item' + cls + '" href="f1_event.html?year=' + YEAR + '&round=' + r.round + '">' +
        '<div><div class="cal-name">' + r.round + '. ' + esc(r.name) + (r.sprint ? ' <span class="badge">SPRINT</span>' : '') + '</div>' +
        '<div class="cal-date">' + F1.weekendRange(r) + ' · ' + esc(r.circuit) + '</div></div>' +
        '<div class="cal-right">' + right + '</div></a>';
    });
    document.getElementById('cal-list').innerHTML = h || '<div class="empty">Calendar not available</div>';
  }

  function renderHeroMeta(status) {
    var parts = [];
    if (S.updated) parts.push('Updated <b>' + esc(S.updated.split(' · ')[0]) + '</b>');
    var nextRound = S.rounds.filter(function (r) { return status[r.round] === 'live' || status[r.round] === 'next'; })[0];
    if (nextRound) {
      var now = Date.now(), nextCode = null;
      Object.keys(nextRound.sessions).forEach(function (k) {
        if (!nextCode && Date.parse(nextRound.sessions[k]) + (F1.SESSION_MINUTES[k] || 60) * 6e4 > now) nextCode = k;
      });
      if (nextCode) {
        parts.push('Next: <b>' + esc(nextRound.race) + ' · ' + F1.SESSION_LABELS[nextCode] + '</b> ' +
          F1.fmtWeekday(nextRound.sessions[nextCode]) + ' ' + F1.fmtTime(nextRound.sessions[nextCode]) +
          ' (' + (Date.parse(nextRound.sessions[nextCode]) > now ? 'in ' + F1.countdown(nextRound.sessions[nextCode]) : 'running') + ')');
      }
    }
    parts.push('Times in ' + esc(F1.tzName()));
    document.getElementById('hero-meta').innerHTML = parts.map(function (p) { return '<span>' + p + '</span>'; }).join('');
  }

  function driverLast(name) {
    var d = S.drivers.filter(function (x) { return x.first + ' ' + x.last === name; })[0];
    return d ? d.last : name;
  }

  // Wins, podiums and poles come from data/season_stats/<year>/f1.json (build_f1_stats.py)
  function renderKpis() {
    var d = S.standings.drivers || [], t = S.standings.teams || [];
    var done = S.rounds.filter(function (r) { return r.done; }).length;
    var over = done > 0 && done === S.rounds.length;
    var tiles = [
      ['Races', done + ' / ' + S.rounds.length, over ? 'Season complete' : (S.rounds.length - done) + ' to go'],
      [over ? 'Champion' : 'Leader', d[0] ? (S.driverById[d[0].id] || {}).last : '–', d[0] ? d[0].pts + ' pts' + (d[1] ? ' · +' + +(d[0].pts - d[1].pts).toFixed(1) : '') : ''],
      ['Constructors', t[0] ? (S.teamById[t[0].id] || {}).name : '–', t[0] ? (over ? 'Champion · ' : '') + t[0].pts + ' pts' : '']
    ];
    function draw(extra) {
      document.getElementById('kpis').innerHTML = tiles.concat(extra).map(function (k) {
        return '<div class="kpi"><div class="kpi-label">' + k[0] + '</div><div class="kpi-value" title="' + esc(k[1]) + '">' + esc(k[1]) + '</div><div class="kpi-sub">' + esc(k[2]) + '</div></div>';
      }).join('');
    }
    // Driver with most (ties: all of them)
    function most(map) {
      var names = Object.keys(map), max = Math.max.apply(null, names.map(function (n) { return map[n]; }));
      return { n: max, who: names.filter(function (n) { return map[n] === max; }).map(driverLast).join(', ') };
    }
    if (!done) { draw([]); return; }
    window.getSeasonStats('f1', YEAR).then(function (st) {
      var w = most(st.wins), p = most(st.podiums), q = most(st.poles);
      draw([
        ['Different winners', Object.keys(st.wins).length, 'Most wins: ' + w.who + ' (' + w.n + ')'],
        ['Most podiums', p.who, p.n + ' podium' + (p.n === 1 ? '' : 's')],
        ['Most poles', q.who, q.n + ' pole' + (q.n === 1 ? '' : 's')]
      ]);
    }).catch(function () { draw([]); });
  }

  // ---------------- charts, team-mate battles, commentary (js/season_charts.js) ----------------
  function showCharts() {
    var code = {}, styles = {}, seen = {}, teamByName = {}, favorites = new Set();
    (S.teams || []).forEach(function (t) { teamByName[t.name] = t.id; });
    var riders = (S.standings.drivers || []).map(function (r) {
      var d = S.driverById[r.id] || { first: '', last: r.id }, name = (d.first + ' ' + d.last).trim();
      // Same colour for the drivers of a team: the second one is dashed
      var k = seen[d.team] = (seen[d.team] || 0) + 1;
      code[name] = d.code || d.last;
      styles[name] = { color: teamCol(d.team), borderDash: k > 1 ? (k === 2 ? [6, 4] : [2, 3]) : undefined };
      var key = F1.favKey(S, r.id);
      if (F1.isFav(key)) favorites.add(key);
      return { name: name, pts: r.pts, history: r.hist, sprint_history: r.spr, long_history: r.gp,
        sprint_pts: r.spr.reduce(function (a, b) { return a + b; }, 0) };
    });
    window.SeasonCharts.show({
      cat: 'f1', year: YEAR, stamp: S.updated, riders: riders, calendar: S.rounds, styles: styles, favorites: favorites,
      code: function (n) { return code[n] || n; }, short: driverLast,
      teamColour: function (n) { return teamCol(teamByName[n]); },
      sprintRounds: S.rounds.map(function (r, i) { return r.sprint ? i : -1; }).filter(function (i) { return i >= 0; })
    });
  }

  function classified(row) { return /^\d+$/.test(row[1]); }

  function renderGrid() {
    var n = S.standings.rounds || 0;
    var rounds = S.rounds.slice(0, n).map(function (r) {
      var fix = { 'Austria': 'AUT', 'Great Britain': 'GBR', 'United States': 'USA', 'Abu Dhabi': 'ABU', 'Saudi Arabia': 'KSA', 'Las Vegas': 'LVG', 'Netherlands': 'NED' };
      return { code: r.name, label: fix[r.name] || r.name.slice(0, 3).toUpperCase(), name: r.race, href: 'f1_event.html?year=' + YEAR + '&round=' + r.round };
    });
    var riders = (S.standings.drivers || []).map(function (s) {
      var d = S.driverById[s.id] || {};
      var cells = rounds.map(function (rd, i) {
        var res = S.results[String(i + 1)] || {};
        var row = (res.R || []).filter(function (x) { return x[2] === s.id; })[0];
        var spr = (res.S || []).filter(function (x) { return x[2] === s.id; })[0];
        if (!row) return ['', '', spr && spr[0] === 1 ? 1 : 0, ''];
        var txt, cls;
        if (classified(row)) { txt = String(row[0]); cls = row[0] <= 3 ? 'p' + row[0] : row[7] > 0 ? 'pts' : ''; }
        else { txt = row[1] === 'R' ? 'DNF' : row[1] === 'D' ? 'DSQ' : row[1] === 'W' ? 'DNS' : row[1]; cls = 'out'; }
        var tip = (S.rounds[i] || {}).name + ': ' + row[6] + ', ' + row[7] + ' pts' + (spr ? ' · sprint P' + spr[0] + ', ' + spr[7] + ' pts' : '');
        return [txt, cls, spr && spr[0] === 1 ? 1 : 0, tip];
      });
      return { name: d.first ? d.first + ' ' + d.last : s.id, label: d.code || s.id, col: teamCol(d.team), pts: s.pts, cells: cells };
    });
    renderResultsGrid('results-grid', { cat: 'f1', year: YEAR, rounds: rounds, riders: riders, title: 'Driver' });
  }

  function renderAll() {
    renderTeams();
    renderDrivers();
    showCharts();
    renderKpis();
    renderGrid();
  }

  // Countdowns move on also when there are no new results
  function renderTimes() {
    var status = F1.roundStatus(S.rounds);
    renderHeroMeta(status);
    renderCalendar(status);
  }

  function bind() {
    document.getElementById('drivers-mode').addEventListener('click', function (e) {
      var b = e.target.closest('.toggle-btn'); if (!b) return;
      MODE = b.dataset.mode;
      this.querySelectorAll('.toggle-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
      renderDrivers();
    });
    document.getElementById('ics-btn').addEventListener('click', function () { if (S) F1.downloadICS(S); });
  }

  function load() {
    return F1.loadSeason(YEAR).then(function (s) {
      var fresh = !S || S.updated !== s.updated;
      if (fresh) S = s;
      renderTimes();
      if (fresh) renderAll();
    });
  }

  document.addEventListener('favoriteschange', function () {
    if (!S) return;
    renderDrivers(); showCharts(); renderGrid();
  });

  document.addEventListener('DOMContentLoaded', function () {
    bind();
    siteSeasonYear('f1').then(function (y) {
      YEAR = y; showSeasonYear(y);
      document.getElementById('habits-link').href = 'f1_habits.html?year=' + y;
      document.getElementById('forecast-link').href = 'forecast.html?cat=f1&year=' + y;
      renderSeasonPicker(document.getElementById('season-picker'), 'f1', y);
      return load();
    }).catch(function (e) {
      console.error(e);
      ['teams-table', 'drivers-table', 'cal-list'].forEach(function (id) {
        document.getElementById(id).innerHTML = '<div class="empty">F1 data not available yet</div>';
      });
    });
    // Live: re-read the data every 2 minutes while the page is visible
    setInterval(function () { if (YEAR && !document.hidden) load().catch(function () {}); }, 120000);
  });
})();
