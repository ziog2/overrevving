// Overrevving – F1 season page (f1.html)
(function () {
  'use strict';
  var S = null, YEAR = null, MODE = 'hist', HIDDEN = {};
  var esc = F1.esc;

  function teamCol(id) { return F1.teamColour(S, id); }
  function driverTeam(id) { var d = S.driverById[id]; return d ? d.team : ''; }

  // ---------------- standings ----------------
  function renderTeams() {
    var rows = (S.standings.teams || []);
    var lead = rows.length ? rows[0].pts : 0;
    document.getElementById('teams-count').textContent = rows.length ? 'after round ' + S.standings.rounds : '';
    if (!rows.length) { document.getElementById('teams-table').innerHTML = '<div class="empty">No results yet</div>'; return; }
    var h = '<table class="data-table"><thead><tr><th>Pos</th><th>Team</th><th class="r">Wins</th><th class="r">Pts</th></tr></thead><tbody>';
    rows.forEach(function (t, i) {
      var team = S.teamById[t.id] || { name: t.id };
      h += '<tr class="pos-' + (i + 1) + '"><td>' + (i + 1) + '</td><td class="name"><span class="team-bar" style="background:' + teamCol(t.id) + '"></span>' +
        esc(team.name) + '</td><td class="r muted">' + (t.wins || '') + '</td><td class="r"><b>' + t.pts + '</b>' +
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
    var h = '<table class="data-table"><thead><tr><th>Pos</th><th>Driver</th><th class="r">Wins</th><th class="r">Pts</th><th class="star-col"></th></tr></thead><tbody>';
    rows.forEach(function (x, i) {
      var d = S.driverById[x.r.id] || { first: '', last: x.r.id, team: '' };
      var team = S.teamById[d.team] || { name: '' };
      var key = F1.favKey(S, x.r.id);
      h += '<tr class="pos-' + (i + 1) + (F1.isFav(key) ? ' favorite' : '') + '"><td>' + (i + 1) + '</td><td class="name"><span class="team-bar" style="background:' + teamCol(d.team) + '"></span><span>' +
        esc(d.first) + ' <b>' + esc(d.last) + '</b><span class="sub">' + esc(team.name) + '</span></span></td>' +
        '<td class="r muted">' + (MODE === 'spr' ? '' : (x.r.wins || '')) + '</td><td class="r"><b>' + x.pts + '</b>' +
        (i ? '<span class="gap">−' + +(lead - x.pts).toFixed(1) + '</span>' : '') + '</td><td class="star-col">' + F1.favButton(key) + '</td></tr>';
    });
    document.getElementById('drivers-table').innerHTML = h + '</tbody></table>';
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

  function renderKpis() {
    var d = S.standings.drivers || [], t = S.standings.teams || [];
    var done = S.rounds.filter(function (r) { return r.done; }).length;
    var winners = {};
    Object.keys(S.results).forEach(function (k) { var r = S.results[k].R; if (r && r.length) winners[r[0][2]] = 1; });
    var poles = {};
    Object.keys(S.results).forEach(function (k) { var q = S.results[k].Q; if (q && q.length) poles[q[0][1]] = (poles[q[0][1]] || 0) + 1; });
    var topPole = Object.keys(poles).sort(function (a, b) { return poles[b] - poles[a]; })[0];
    var items = [
      ['Races', done + ' / ' + S.rounds.length, S.rounds.filter(function (r) { return r.sprint; }).length + ' sprint weekends'],
      ['Leader', d[0] ? (S.driverById[d[0].id] || {}).last : '–', d[0] ? d[0].pts + ' pts' + (d[1] ? ' · +' + +(d[0].pts - d[1].pts).toFixed(1) : '') : ''],
      ['Constructors', t[0] ? (S.teamById[t[0].id] || {}).name : '–', t[0] ? t[0].pts + ' pts' : ''],
      ['Different winners', Object.keys(winners).length, ''],
      ['Most poles', topPole ? (S.driverById[topPole] || {}).last : '–', topPole ? poles[topPole] + ' poles' : ''],
    ];
    document.getElementById('kpis').innerHTML = items.map(function (k) {
      return '<div class="kpi"><div class="kpi-label">' + k[0] + '</div><div class="kpi-value">' + esc(k[1]) + '</div><div class="kpi-sub">' + esc(k[2]) + '</div></div>';
    }).join('');
  }

  // ---------------- charts ----------------
  function cumulative(arr) { var s = 0; return arr.map(function (v) { s += v; return +s.toFixed(1); }); }
  function roundLabels() {
    var n = S.standings.rounds || 0;
    return S.rounds.slice(0, n).map(function (r) { return r.name; });
  }

  function renderDriverChart() {
    var rows = S.standings.drivers || [];
    var dash = F1.dashForTeammates(rows, function (r) { return driverTeam(r.id); });
    var datasets = rows.map(function (r, i) {
      var d = S.driverById[r.id] || {};
      var col = teamCol(d.team);
      return { label: d.code || r.id, data: cumulative(r[MODE]), borderColor: col, backgroundColor: col,
        borderDash: dash[i], borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.15, hidden: !!HIDDEN[r.id] };
    });
    F1.chart('chart-drivers', {
      type: 'line', data: { labels: roundLabels(), datasets: datasets },
      options: { maintainAspectRatio: false, interaction: { mode: 'nearest', intersect: false },
        plugins: { legend: { display: false },
          tooltip: { itemSort: function (a, b) { return b.parsed.y - a.parsed.y; } } },
        scales: { y: { beginAtZero: true, title: { display: true, text: 'Points' } } } }
    });
    var chips = rows.map(function (r) {
      var d = S.driverById[r.id] || {};
      return '<button class="chip' + (HIDDEN[r.id] ? '' : ' on') + '" data-id="' + esc(r.id) + '"><i style="background:' + teamCol(d.team) + '"></i>' + esc(d.code || r.id) + '</button>';
    }).join('');
    document.getElementById('driver-chips').innerHTML = chips +
      '<span class="spacer"></span>' + (favDrivers().length ? '<button class="chip" data-id="__fav">★ Favourites</button>' : '') +
      '<button class="chip" data-id="__top10">Top 10</button><button class="chip" data-id="__all">All</button>';
  }

  function renderTeamChart() {
    var rows = S.standings.teams || [];
    F1.chart('chart-teams', {
      type: 'line',
      data: { labels: roundLabels(), datasets: rows.map(function (t) {
        var col = teamCol(t.id);
        return { label: (S.teamById[t.id] || {}).name || t.id, data: cumulative(t.hist), borderColor: col, backgroundColor: col,
          borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, tension: 0.15 };
      }) },
      options: { maintainAspectRatio: false, interaction: { mode: 'nearest', intersect: false },
        plugins: { legend: { position: 'bottom' }, tooltip: { itemSort: function (a, b) { return b.parsed.y - a.parsed.y; } } },
        scales: { y: { beginAtZero: true, title: { display: true, text: 'Points' } } } }
    });
  }

  function classified(row) { return /^\d+$/.test(row[1]); }

  function renderTeammates() {
    // team -> pair of driver ids that raced most for it
    var byTeam = {};
    Object.keys(S.results).forEach(function (k) {
      (S.results[k].R || []).forEach(function (row) {
        var t = row[3]; byTeam[t] = byTeam[t] || {}; byTeam[t][row[2]] = (byTeam[t][row[2]] || 0) + 1;
      });
    });
    var h = '<table class="data-table"><thead><tr><th>Team</th><th class="r">Quali</th><th class="r">Race</th><th class="r">Points</th></tr></thead><tbody>';
    var order = (S.standings.teams || []).map(function (t) { return t.id; });
    order.forEach(function (tid) {
      var counts = byTeam[tid];
      if (!counts) return;
      var ids = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 2);
      if (ids.length < 2) return;
      var a = ids[0], b = ids[1], qa = 0, qb = 0, ra = 0, rb = 0;
      Object.keys(S.results).forEach(function (k) {
        var q = S.results[k].Q || [], r = S.results[k].R || [];
        var pa = q.filter(function (x) { return x[1] === a; })[0], pb = q.filter(function (x) { return x[1] === b; })[0];
        if (pa && pb) { if (pa[0] < pb[0]) qa++; else qb++; }
        var xa = r.filter(function (x) { return x[2] === a; })[0], xb = r.filter(function (x) { return x[2] === b; })[0];
        if (xa && xb && classified(xa) && classified(xb)) { if (xa[0] < xb[0]) ra++; else rb++; }
      });
      var pts = function (id) { var s = (S.standings.drivers || []).filter(function (x) { return x.id === id; })[0]; return s ? s.pts : 0; };
      var da = S.driverById[a] || {}, db = S.driverById[b] || {};
      var cell = function (x, y) {
        return '<span class="' + (x > y ? 'pb' : '') + '">' + x + '</span><span class="muted"> – </span><span class="' + (y > x ? 'pb' : '') + '">' + y + '</span>';
      };
      h += '<tr><td class="name"><span class="team-bar" style="background:' + teamCol(tid) + '"></span><span>' + esc(da.code) + ' vs ' + esc(db.code) +
        '<span class="sub">' + esc((S.teamById[tid] || {}).name) + '</span></span></td><td class="r">' + cell(qa, qb) + '</td><td class="r">' + cell(ra, rb) +
        '</td><td class="r">' + cell(pts(a), pts(b)) + '</td></tr>';
    });
    document.getElementById('teammates').innerHTML = h + '</tbody></table>';
  }

  function renderGained() {
    var acc = {};
    Object.keys(S.results).forEach(function (k) {
      (S.results[k].R || []).forEach(function (row) {
        if (!classified(row) || !row[4]) return; // pit-lane starts (grid 0) excluded
        var a = acc[row[2]] = acc[row[2]] || { s: 0, n: 0 };
        a.s += row[4] - row[0]; a.n++;
      });
    });
    var rows = Object.keys(acc).filter(function (id) { return acc[id].n >= 3; }).map(function (id) {
      return { id: id, v: +(acc[id].s / acc[id].n).toFixed(2) };
    }).sort(function (a, b) { return b.v - a.v; });
    F1.chart('chart-gained', {
      type: 'bar',
      data: { labels: rows.map(function (r) { return (S.driverById[r.id] || {}).code || r.id; }),
        datasets: [{ data: rows.map(function (r) { return r.v; }),
          backgroundColor: rows.map(function (r) { return teamCol(driverTeam(r.id)); }), borderRadius: 3 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { title: { display: true, text: 'Positions' } }, y: { ticks: { autoSkip: false } } } }
    });
  }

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
    renderResultsGrid('results-grid', { cat: 'f1', rounds: rounds, riders: riders, title: 'Driver' });
  }

  function renderAll() {
    var status = F1.roundStatus(S.rounds);
    renderHeroMeta(status);
    renderKpis();
    renderTeams();
    renderDrivers();
    renderCalendar(status);
    renderDriverChart();
    renderTeamChart();
    renderTeammates();
    renderGained();
    renderZeroCharts();
    renderInsight();
    renderGrid();
  }

  function bind() {
    document.getElementById('drivers-mode').addEventListener('click', function (e) {
      var b = e.target.closest('.toggle-btn'); if (!b) return;
      MODE = b.dataset.mode;
      this.querySelectorAll('.toggle-btn').forEach(function (x) { x.classList.toggle('active', x === b); });
      renderDrivers(); renderDriverChart();
    });
    document.getElementById('driver-chips').addEventListener('click', function (e) {
      var c = e.target.closest('.chip'); if (!c) return;
      var id = c.dataset.id, rows = S.standings.drivers || [];
      if (id === '__all') HIDDEN = {};
      else if (id === '__fav') defaultSelection();
      else if (id === '__top10') { HIDDEN = {}; rows.slice(10).forEach(function (r) { HIDDEN[r.id] = 1; }); }
      else HIDDEN[id] = !HIDDEN[id];
      renderDriverChart();
    });
    document.getElementById('ics-btn').addEventListener('click', function () { if (S) F1.downloadICS(S); });
    document.querySelectorAll('[data-png]').forEach(function (b) {
      b.addEventListener('click', function () { F1.downloadChart(b.dataset.png, b.closest('.chart-container').querySelector('.chart-title').textContent); });
    });
  }

  // Chart lines shown by default: the favourite drivers, or the top 10 when there are none
  function defaultSelection() {
    var rows = S.standings.drivers || [];
    var favs = rows.filter(function (r) { return F1.isFav(F1.favKey(S, r.id)); });
    HIDDEN = {};
    rows.forEach(function (r, i) { if (favs.length ? favs.indexOf(r) < 0 : i >= 10) HIDDEN[r.id] = 1; });
  }

  // ---------------- favourites: zero-point charts and season commentary ----------------
  function favDrivers() {
    return (S.standings.drivers || []).filter(function (r) { return F1.isFav(F1.favKey(S, r.id)); });
  }

  function renderZeroCharts() {
    var favs = favDrivers(), n = S.standings.rounds || 0;
    var sprintIdx = S.rounds.slice(0, n).map(function (r, i) { return r.sprint ? i : -1; }).filter(function (i) { return i >= 0; });
    [['gp', 'chart-zero-gp', null], ['spr', 'chart-zero-spr', sprintIdx]].forEach(function (cfg) {
      var box = document.getElementById(cfg[1]).closest('.chart-container');
      if (!favs.length || (cfg[2] && !cfg[2].length)) { box.style.display = 'none'; return; }
      box.style.display = '';
      var idx = cfg[2] || S.rounds.slice(0, n).map(function (r, i) { return i; });
      var labels = idx.map(function (i) { return S.rounds[i].name; });
      var dash = F1.dashForTeammates(favs, function (r) { return driverTeam(r.id); });
      F1.chart(cfg[1], {
        type: 'line',
        data: { labels: labels, datasets: favs.map(function (r, k) {
          var d = S.driverById[r.id] || {}, z = 0, col = teamCol(d.team);
          return { label: d.code || r.id, data: idx.map(function (i) { if (!r[cfg[0]][i]) z++; return z; }),
            borderColor: col, backgroundColor: col, borderDash: dash[k], borderWidth: 2.5, pointRadius: 3, tension: 0 };
        }) },
        options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } },
          scales: { y: { beginAtZero: true, ticks: { precision: 0 }, title: { display: true, text: 'Zero-point finishes' } } } }
      });
    });
  }

  function renderInsight() {
    var card = document.getElementById('ai-insight-card'), body = document.getElementById('ai-insight-body');
    var favs = favDrivers();
    if (!favs.length) { card.style.display = 'none'; return; }
    card.style.display = '';
    var name = function (r) { var d = S.driverById[r.id] || {}; return '<strong>' + esc(d.first + ' ' + d.last) + '</strong>'; };
    var sum = function (a) { return +a.reduce(function (x, y) { return x + y; }, 0).toFixed(1); };
    var zeros = function (r) { return r.gp.filter(function (p) { return !p; }).length; };
    var h;
    if (favs.length === 1) {
      var r = favs[0], spr = sum(r.spr);
      h = 'What a season for ' + name(r) + ': P' + r.pos + ' in the championship with <strong>' + r.pts + ' points</strong>' +
        (r.wins ? ' and <span class="ai-highlight">' + r.wins + ' Grand Prix win' + (r.wins > 1 ? 's' : '') + '</span>' : '') + '. ';
      if (spr) h += 'That is <span class="ai-highlight">' + spr + ' points in the Sprints</span> and <span class="ai-highlight">' + sum(r.gp) + ' on Sundays</span>. ';
      h += 'Reliability check: <strong>' + zeros(r) + ' Grand Prix without points</strong>.';
    } else {
      var a = favs[0], b = favs[1];
      var bestSpr = favs.slice().sort(function (x, y) { return sum(y.spr) - sum(x.spr); })[0];
      var steady = favs.slice().sort(function (x, y) { return zeros(x) - zeros(y); })[0];
      h = 'Among your <strong>' + favs.length + ' favourite drivers</strong>, ' + name(a) + ' leads with <strong>' + a.pts + ' points</strong> (P' + a.pos + '), ' +
        name(b) + ' is <span class="ai-highlight">' + +(a.pts - b.pts).toFixed(1) + ' points behind</span>.<br>';
      if (sum(bestSpr.spr)) h += 'Best in the Sprints: ' + name(bestSpr) + ' (' + sum(bestSpr.spr) + ' pts). ';
      h += 'Most consistent: ' + name(steady) + ' with only <strong>' + zeros(steady) + ' Grand Prix without points</strong>.';
    }
    body.innerHTML = h;
  }

  function load() {
    return F1.loadSeason(YEAR).then(function (s) {
      var first = !S;
      S = s;
      if (first) defaultSelection();
      renderAll();
    });
  }

  document.addEventListener('favoriteschange', function () {
    if (!S) return;
    defaultSelection();
    renderDrivers(); renderDriverChart(); renderZeroCharts(); renderInsight(); renderGrid();
  });

  document.addEventListener('DOMContentLoaded', function () {
    F1.chartDefaults();
    bind();
    siteSeasonYear().then(function (y) {
      YEAR = y; showSeasonYear(y);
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
