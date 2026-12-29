// Overrevving – F1 race weekend page (f1_event.html?year=2026&round=23[&session=Q])
(function () {
  'use strict';
  var esc = F1.esc, lap = F1.lap;
  var YEAR, ROUND, S, R = null, EV, SESSION = null, CHOSEN = {}, HIDE_SLOW = true;
  var ST = null, AI = null, FC = null; // computed numbers (data/f1/stats), AI commentary and forecast of the round
  var FORECAST = 'FORECAST', STAGE = {};  // tab of the forecast, and the moment chosen for each race
  var MODE = null, RC = 'key', DRAWN;  // chart drivers (favs | top5), race control filter, data on the page
  var COMPOUND = { SOFT: 'S', MEDIUM: 'M', HARD: 'H', INTERMEDIATE: 'I', WET: 'W' };
  var COMPOUND_COL = { S: '#e8002d', M: '#ffd12e', H: '#f0f0ec', I: '#43b02a', W: '#0067ad', U: '#777777' };
  var FLAG_COL = { YELLOW: '#f1c40f', 'DOUBLE YELLOW': '#f39c12', RED: '#e74c3c', GREEN: '#2ecc71', CHEQUERED: '#ddd', BLUE: '#3498db' };
  var PNG_SVG = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>';

  function $(id) { return document.getElementById(id); }
  function qs(name) { return new URLSearchParams(location.search).get(name); }
  function sessData(code) { return R ? (R.sessions || []).filter(function (s) { return s.code === code; })[0] : null; }
  function drv(s, num) { return (s.drivers || {})[num] || { c: '#' + num, n: 'Car ' + num, t: '', first: '', last: 'Car ' + num, col: '#888888' }; }
  function col(s, num) { return drv(s, num).col; }
  // favourites: same keys as the other pages ("f1:<first> <last>"), by Jolpica driver id or by car code
  function favId(id) { return F1.isFav(F1.favKey(S, id)); }
  function favNum(s, num) {
    var code = drv(s, num).c;
    var d = (S.drivers || []).filter(function (x) { return x.code === code; })[0];
    return d ? favId(d.id) : false;
  }
  function favCls(on) { return on ? ' favorite' : ''; }

  // ------------------------------------------------------------ header --
  function renderHeader() {
    document.title = 'F1 ' + EV.race + ' ' + YEAR + ' · Overrevving';
    if (window.SEO) {
      var days = Object.keys(EV.sessions || {}).map(function (k) { return String(EV.sessions[k]).slice(0, 10); }).sort();
      SEO.update({
        title: 'F1 ' + EV.race + ' ' + YEAR + ': results & analysis · Overrevving',
        description: 'Formula 1 ' + EV.race + ' ' + YEAR + ' at ' + EV.circuit + ': classification, lap times, sectors, tyre strategy, pit stops and race control of every session.',
        event: { name: EV.race + ' ' + YEAR, sport: 'Formula 1', circuit: EV.circuit, location: EV.locality, country: EV.country,
                 dates: { start: days[0] || EV.date, end: EV.date }, superEvent: 'FIA Formula One World Championship ' + YEAR },
        breadcrumb: [['Overrevving', ''], ['Formula 1', 'f1.html'], [EV.race, null]]
      });
    }
    $('ev-title').textContent = EV.race;
    $('ev-sub').textContent = 'Round ' + EV.round + ' of ' + S.rounds.length + ' · ' + EV.circuit + ', ' + EV.locality + ' · ' + F1.weekendRange(EV) + ' ' + YEAR;
    var prev = S.rounds[EV.round - 2], next = S.rounds[EV.round];
    $('ev-prev').href = prev ? '?year=' + YEAR + '&round=' + prev.round : '#';
    $('ev-prev').classList.toggle('disabled', !prev);
    $('ev-next').href = next ? '?year=' + YEAR + '&round=' + next.round : '#';
    $('ev-next').classList.toggle('disabled', !next);
    $('ev-select').innerHTML = S.rounds.map(function (r) {
      return '<option value="' + r.round + '"' + (r.round === EV.round ? ' selected' : '') + '>' + r.round + '. ' + esc(r.name) + '</option>';
    }).join('');
    var meta = [];
    if (S.updated) meta.push('Updated <b>' + esc(S.updated.split(' · ')[0]) + '</b>');
    meta.push('Times in ' + esc(F1.tzName()));
    $('hero-meta').innerHTML = meta.map(function (m) { return '<span>' + m + '</span>'; }).join('');
  }

  function renderSessionBar() {
    var now = Date.now();
    var codes = Object.keys(EV.sessions);
    $('session-bar').innerHTML = (FC ? '<button class="toggle-btn' + (SESSION === FORECAST ? ' active' : '') + '" data-s="' + FORECAST + '">Forecast<small>' + (FC.targets.S ? 'Sprint &amp; race' : 'Race') + '</small></button>' : '') + codes.map(function (c) {
      var running = Date.parse(EV.sessions[c]) <= now && now < Date.parse(EV.sessions[c]) + F1.SESSION_MINUTES[c] * 6e4;
      return '<button class="toggle-btn' + (c === SESSION ? ' active' : '') + '" data-s="' + c + '">' + F1.SESSION_SHORT[c] +
        (running ? ' <span class="badge" style="padding:0 4px">LIVE</span>' : '') +
        '<small>' + F1.fmtWeekday(EV.sessions[c]) + ' ' + F1.fmtTime(EV.sessions[c]) + '</small></button>';
    }).join('');
  }

  function hasJolpica(code) {
    var r = S.results[String(EV.round)] || {};
    return !!(r[code] && r[code].length);
  }

  function tabs() { return (FC ? [FORECAST] : []).concat(Object.keys(EV.sessions)); }
  function defaultSession() {
    var codes = Object.keys(EV.sessions), pick = tabs()[0];
    codes.forEach(function (c) { if (sessData(c) || hasJolpica(c)) pick = c; });
    return pick;
  }

  // ------------------------------------------------------------ helpers --
  // One name, team and colour per driver in every tab, and only the laps that count
  var TEAM_IDS = { 'red bull racing': 'red_bull', 'racing bulls': 'rb', rb: 'rb', 'kick sauber': 'sauber', 'haas f1 team': 'haas' };
  function normalise() {
    var byCode = {};
    (S.drivers || []).forEach(function (d) { byCode[d.code] = d; });
    ((R && R.sessions) || []).forEach(function (s) {
      var numOf = {}, limit = s.limit = {};
      Object.keys(s.drivers || {}).forEach(function (n) {
        var d = s.drivers[n], k = byCode[d.c], low = (d.t || '').toLowerCase(), tid = TEAM_IDS[low] || low.replace(/ /g, '_'), parts = (d.n || '').split(' ');
        numOf[d.c] = n;
        d.first = k ? k.first : parts.shift();
        d.last = k ? k.last : parts.join(' ') || d.c;
        if (S.teamById[tid]) { d.t = S.teamById[tid].name; d.col = F1.teamColour(S, tid); } else d.col = '#' + (d.col || '888888');
      });
      // Lap times faster than the official best of the driver were deleted, or are timing errors
      if (isRace(s.code)) official(s.code).forEach(function (row) {
        var n = numOf[(S.driverById[row[2]] || {}).code], t = F1.parseLap(row[10]);
        if (n && t) limit[n] = t;
      });
      else (s.result || []).forEach(function (r) {
        var t = [].concat(r.time).filter(function (x) { return typeof x === 'number' && x > 0 && x < 300; });  // a time of an hour is a timing error
        if (t.length) limit[r.d] = Math.min.apply(null, t);
      });
      Object.keys(s.laps || {}).forEach(function (n) {
        if (!isRace(s.code)) s.laps[n] = s.laps[n].filter(function (l) { return !l[1] || l[1] < 600; });
        if (limit[n]) s.laps[n] = s.laps[n].map(function (l) { return l[1] && l[1] < limit[n] - 0.0015 ? [l[0], null, null, null, null].concat(l.slice(5)) : l; });
      });
    });
  }
  function isRace(code) { return code === 'R' || code === 'S'; }
  function isQuali(code) { return code === 'Q' || code === 'SQ'; }
  function official(code) { return (S.results[String(EV.round)] || {})[code] || []; }
  function stats(code) { return (ST && ST.sessions && ST.sessions[code || SESSION]) || {}; }
  // Rows of a race: the official ones or, until they arrive, those of OpenF1
  function raceRows(s) {
    var rows = official(SESSION);
    if (rows.length || !s) return rows;
    var ids = {}, code = { DNF: 'R', DNS: 'W', DSQ: 'D' };
    S.drivers.forEach(function (d) { ids[d.code] = d; });
    return (s.result || []).map(function (r) {
      var d = ids[drv(s, r.d).c] || {};
      return [r.p || '', r.p ? String(r.p) : code[r.st] || 'R', d.id || drv(s, r.d).c, null, null, r.laps, r.st || '', '',
        r.p === 1 && r.time ? F1.lap(r.time) : typeof r.gap === 'number' && r.gap ? '+' + r.gap.toFixed(3) : r.gap || ''];
    });
  }
  function validLaps(s, num) { return ((s.laps || {})[num] || []).filter(function (l) { return l[1]; }); }
  function bestLapOf(s, num) {
    var best = null;
    validLaps(s, num).forEach(function (l) { if (!best || l[1] < best[1]) best = l; });
    return best;
  }
  function bestTime(s, num) { var l = bestLapOf(s, num); return (s.limit || {})[num] || (l && l[1]) || null; }
  function sessionBest(s) {
    var b = null;
    Object.keys(s.drivers || {}).forEach(function (n) { var t = bestTime(s, n); if (t && (!b || t < b)) b = t; });
    return b;
  }
  function compoundAt(s, num, lapNo) {
    var st = ((s.stints || {})[num] || []).filter(function (x) { return x[1] <= lapNo && lapNo <= (x[2] || 999); })[0];
    return st ? (COMPOUND[st[3]] || 'U') : null;
  }
  function tyreTag(c) { return c ? '<span class="stint tyre-tag tyre-' + c + '">' + c + '</span>' : ''; }
  function order(s) {
    // classification order (the official one for races), then drivers with laps
    var nums = [], numOf = {};
    Object.keys(s.drivers || {}).forEach(function (n) { numOf[s.drivers[n].c] = n; });
    if (isRace(s.code)) official(s.code).forEach(function (r) { var n = numOf[(S.driverById[r[2]] || {}).code]; if (n) nums.push(n); });
    (s.result || []).forEach(function (r) { if (nums.indexOf(String(r.d)) < 0) nums.push(String(r.d)); });
    Object.keys(s.drivers || {}).forEach(function (n) { if (nums.indexOf(n) < 0) nums.push(n); });
    return nums;
  }
  function numByCode(s, code) { return Object.keys((s && s.drivers) || {}).filter(function (n) { return s.drivers[n].c === code; })[0]; }
  function lastName(code) { var d = (S.drivers || []).filter(function (x) { return x.code === code; })[0]; return d ? d.last : code; }
  function codeCell(s, n) { return '<td class="name"><span class="team-bar small" style="background:' + col(s, n) + '"></span><b>' + esc(drv(s, n).c) + '</b></td>'; }
  function nameCell(first, last, team, colour) {
    return '<td class="name"><span class="team-bar" style="background:' + colour + '"></span><span><span class="fn" title="' + esc(first) + '">' + esc((first || '').charAt(0)) + '. </span><b>' + esc(last) + '</b><span class="sub">' + esc(team) + '</span></span></td>';
  }
  function table(head, rows) {
    return '<table class="data-table"><thead><tr>' + head.map(function (h) {
      var c = h.charAt(0) === '>' ? 'r' : '', o = /~$/.test(h);
      return '<th class="' + c + (o ? ' opt' : '') + '">' + h.replace(/^>|~$/g, '') + '</th>';
    }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>';
  }
  function panel(id, title, count, scroll) {
    return '<div class="panel"><div class="panel-head"><span>' + title + '</span><span class="count" id="' + id + '-note">' + (count || '') + '</span></div>' +
      '<div class="table-scroll' + (scroll ? ' rc-list' : '') + '" id="' + id + '"></div></div>';
  }
  function modeSwitch() {
    return '<div class="chart-switch"><button type="button" data-mode="favs">Favorites (★)</button><button type="button" data-mode="top5">Top 5</button></div>';
  }
  function chartBox(id, title, hint, cls) {
    return '<div class="chart-container ' + (cls || '') + '"><div class="chart-header"><div><h3 class="chart-title">' + title + '</h3>' +
      (hint ? '<div class="chart-hint">' + hint + '</div>' : '') + '</div><div class="chart-tools">' +
      '<button class="icon-btn" data-png="' + id + '" title="Download PNG">' + PNG_SVG + '<span>PNG</span></button></div></div>' +
      '<div class="chart-box"><canvas id="' + id + '"></canvas></div></div>';
  }

  // ---- Drivers in the charts: the favourites or the first five, then changed one by one with the chips
  function group(s, mode) {
    var all = order(s);
    return mode === 'favs' ? all.filter(function (n) { return favNum(s, n); }) : all.slice(0, 5);
  }
  function choose(s) {
    if (CHOSEN[SESSION]) return;
    var favs = group(s, 'favs');
    CHOSEN[SESSION] = favs.length && MODE !== 'top5' ? favs : group(s, 'top5');
  }
  function markSwitch(s) {
    var now = CHOSEN[SESSION].slice().sort().join();
    document.querySelectorAll('#session [data-mode]').forEach(function (b) {
      var g = group(s, b.dataset.mode);
      b.disabled = !g.length;
      b.title = g.length ? '' : 'Choose your favorites with the stars of the F1 season page';
      b.classList.toggle('active', !!g.length && g.slice().sort().join() === now && !(b.dataset.mode === 'favs' && MODE === 'top5' && group(s, 'top5').slice().sort().join() === now));
    });
  }

  function picker(s, race) {
    return '<div class="panel ev-picker"><div class="ev-picker-head"><span class="chart-title">Drivers in the charts</span>' + (race ? bandLegend() : '') + modeSwitch() + '</div><div class="chip-row" id="lap-chips"></div></div>';
  }
  function renderPicker(s) {
    $('lap-chips').innerHTML = order(s).map(function (n) {
      return '<button class="chip' + (CHOSEN[SESSION].indexOf(n) >= 0 ? ' on' : '') + '" data-n="' + n + '"><i style="background:' + col(s, n) + '"></i>' + esc(drv(s, n).c) + '</button>';
    }).join('') + '<span class="spacer"></span><button class="chip' + (HIDE_SLOW ? '' : ' on') + '" data-n="__slow" title="Out-laps, in-laps and laps over 107% of the best">Show slow laps</button>' +
      '<button class="chip" data-n="__clear">Clear</button>';
  }

  // ---- Laps under safety car, virtual safety car or red flag, as bands behind the lines
  var BANDS = { SC: ['Safety car', 'rgba(243,156,18,0.20)'], VSC: ['Virtual safety car', 'rgba(241,196,15,0.10)'], RED: ['Red flag', 'rgba(231,76,60,0.35)'] };
  function bands(offset) {
    var list = stats().neutral || [];
    return {
      id: 'neutral',
      beforeDatasetsDraw: function (chart) {
        var a = chart.chartArea, x = chart.scales.x, half = (x.getPixelForValue(1) - x.getPixelForValue(0)) / 2;
        chart.ctx.save();
        list.forEach(function (b) {
          var from = Math.max(a.left, x.getPixelForValue(b[1] - 1 + offset) - half), to = Math.min(a.right, x.getPixelForValue(b[2] - 1 + offset) + half);
          chart.ctx.fillStyle = BANDS[b[0]][1];
          if (to > from) chart.ctx.fillRect(from, a.top, to - from, a.bottom - a.top);
        });
        chart.ctx.restore();
      }
    };
  }
  function bandLegend() {
    var kinds = {};
    (stats().neutral || []).forEach(function (b) { kinds[b[0]] = 1; });
    var h = Object.keys(kinds).map(function (k) { return '<span><i style="background:' + BANDS[k][1].replace(/[\d.]+\)$/, '0.6)') + '"></i>' + BANDS[k][0] + '</span>'; }).join('');
    return h ? '<div class="legend bands">' + h + '</div>' : '';
  }

  // ------------------------------------------------------------- render --
  function renderSession() {
    if (SESSION === FORECAST) { renderForecast(); return; }
    var s = sessData(SESSION), race = isRace(SESSION), quali = isQuali(SESSION), st = stats();
    var start = EV.sessions[SESSION];
    if (!s && !hasJolpica(SESSION)) {
      var future = Date.parse(start) > Date.now();
      $('session').innerHTML = '<div class="panel"><div class="empty">' + F1.SESSION_LABELS[SESSION] + ' · ' + F1.fmtWeekday(start) + ' ' + F1.fmtTime(start) +
        '<br><br>' + (future ? 'Starts in ' + F1.countdown(start) + '.' : 'Data arrives a few minutes after the session ends (OpenF1). This page refreshes by itself.') + '</div></div>';
      return;
    }
    var pace = race && (st.drivers || []).some(function (d) { return d.pace; }), mates = (st.teammates || []).length;
    var pens = race ? penaltyRows(s) : [], points = weekendPoints(), stints = (st.stints || []).length;
    var runs = !race && !quali && new Set((st.stints || []).map(function (x) { return x.code; })).size >= 3;
    var matesPanel = mates ? panel('mates', 'Team-mates', race ? 'gap in average race pace' : 'gap in the last part both drove') : '';
    var pensPanel = pens.length ? panel('penalties', 'Penalties', 'given by the stewards') : '';
    var strategy = '<div class="panel"><div class="panel-head"><span>Tyre ' + (race ? 'strategy' : 'runs') + '</span><span class="count">laps per stint</span></div>' +
      '<div style="padding:14px" id="strategy"></div></div>';
    // Classification on the left, charts on the right, then the tables across the whole page: as on the motorcycle pages
    var html = '<div class="kpis" id="kpis"></div>' + commentary() + '<div class="ev-main' + (s ? '' : ' alone') + '"><div class="stack">' +
      '<div class="panel"><div class="panel-head"><span>Classification</span><span class="count" id="class-note"></span></div><div class="table-scroll" id="classification"></div></div>' +
      (points.length ? panel('points', 'Weekend points', 'Sprint + race') : race ? matesPanel : '') + '</div>';
    if (s) {
      html += '<div class="ev-charts">' + picker(s, race);
      if (race) html += chartBox('chart-pos', 'Positions lap by lap', 'The other drivers in grey') + chartBox('chart-gap', 'Gap to the leader', 'Seconds at the end of each lap (up to 60)');
      if (pace) html += chartBox('chart-parts', 'Pace in the three parts of the race', 'Average of the clean laps against the winner') +
        chartBox('chart-density', 'Lap times range &amp; density', 'Clean laps · white line = average · ± = consistency');
      var thirds = '<div class="ev-thirds wide">' + [1, 2, 3].map(function (i) { return chartBox('chart-s' + i, 'Sector ' + i, 'Lap by lap, without slow laps'); }).join('') + '</div>';
      html += chartBox('chart-laps', 'Lap times', 'Without out-laps, in-laps and laps over 107% of the best', 'wide') +
        chartBox('chart-speed', 'Top speed', 'Thicker = more laps · dot = 1 lap · white mark = average of the 5 fastest', 'wide auto') + (race ? '' : thirds) + '</div></div>';
      var sectors = panel('sectors', 'Best sectors, ideal lap &amp; top speed', 'purple = fastest');
      html += '<div class="' + (race ? 'ev-flow' : 'ev-tables') + '">' + (race
        ? (pace ? panel('pace', 'Race pace', 'average of the clean laps') : '') + sectors + strategy + (stints ? panel('tyres', 'Tyre compounds', 'clean laps of every driver') : '') +
          panel('pits', 'Pit stops', 'time and places lost', true) + ((st.duels || []).length ? panel('duels', 'Undercut &amp; overcut', 'places won with the stop') : '') + (points.length ? matesPanel : '') + pensPanel +
          (stints ? panel('stints', 'Pace of every stint', 'average and change per lap', true) : '')
        : sectors + matesPanel + strategy + (runs ? panel('stints', 'Long runs', '5 or more laps at a steady pace') : '')) + '</div>';
      if (race) html += thirds;
      html += '<div class="ev-tables">' + (s.weather && s.weather.series && s.weather.series.length ? chartBox('chart-weather', 'Weather', 'Air and track temperature during the session (°C)') : '') +
        '<div class="panel"><div class="panel-head"><span>Race control</span><div class="chart-switch"><button type="button" data-rc="key">Key messages</button><button type="button" data-rc="all">All ' + (s.rc || []).length + '</button></div></div><div class="rc-list" id="rc"></div></div></div>';
    } else html += '</div>';
    // Same height while the new content comes in: the page does not jump during a live refresh
    $('session').style.minHeight = $('session').offsetHeight + 'px';
    $('session').innerHTML = html;
    renderKpis(s, race, quali);
    renderClassification(s, race, quali);
    if (points.length) renderPoints(s, points);
    if (s) {
      choose(s);
      renderSectors(s);
      if (mates) renderMates(s, race);
      if (pace) renderPace(s);
      if (pens.length) $('penalties').innerHTML = table(['Driver', '>Lap', 'Penalty', 'Reason'], pens);
      if (race) { renderPits(s); renderDuels(s); }
      renderStrategy(s, race);
      if (race ? stints : runs) renderStints(s, race);
      renderWeather(s);
      renderRc(s);
      renderCharts(s);
    }
    $('session').style.minHeight = '';
    document.querySelectorAll('#session [data-png]').forEach(function (b) {
      b.addEventListener('click', function () {
        F1.downloadChart(b.dataset.png, EV.race + ' ' + F1.SESSION_LABELS[SESSION] + ' ' + b.closest('.chart-container').querySelector('.chart-title').textContent);
      });
    });
  }

  // Everything that follows the drivers chosen
  function renderCharts(s) {
    var race = isRace(SESSION);
    renderPicker(s);
    renderLapChart(s, race);
    if (race) { renderPositions(s); renderGaps(s); }
    if ($('chart-parts')) { renderParts(s); renderDensity(s); }
    renderSpeed(s, race);
    renderSectorCharts(s, race);
    markSwitch(s);
  }

  // ---- Forecast (data/forecast/f1, .github/scripts/build_f1_forecast.py explains the method)
  function pct(v) { return v < 0.005 ? '–' : Math.round(v * 100) + '%'; }
  function renderForecast() {
    var byCode = {};
    S.drivers.forEach(function (d) { byCode[d.code] = d; });
    function block(t) {
      var target = FC.targets[t], list = target.stages, real = target.actual;
      var st = list.filter(function (x) { return x.after === STAGE[t]; })[0] || list[list.length - 1];
      var has = function (k) { return st.drivers.some(function (d) { return d[k] != null; }); }, grid = has('grid'), runs = has('long');
      var gap = function (v) { return v == null ? '–' : (v < 0 ? '−' : '+') + Math.abs(v).toFixed(2) + '%'; };
      var rows = st.drivers.map(function (d) {
        var x = byCode[d.code] || { first: '', last: d.code }, team = S.teamById[d.team] || {}, out = '';
        if (real) out = '<td class="r">' + (real[d.code] ? '<b>P' + real[d.code] + '</b>' : '<span class="muted">' + (d.code in real ? 'Out' : '–') + '</span>') + '</td>';
        return '<tr class="pos-' + d.pos + favCls(x.id && favId(x.id)) + '"><td>' + d.pos + '</td>' + nameCell(x.first, x.last, team.name, F1.teamColour(S, d.team)) +
          '<td class="r muted opt">' + gap(d.form) + '</td>' + (runs ? '<td class="r muted opt">' + gap(d.long) + '</td>' : '') + (grid ? '<td class="r">' + (d.grid || '–') + '</td>' : '') +
          '<td class="r">' + pct(d.win) + '</td><td class="r">' + pct(d.podium) + '</td><td class="r opt">' + pct(d.top10) + '</td>' + out + '</tr>';
      });
      var e = st.error, u = st.usual, note = [];
      if (target.wet) note.push('It rained in this race: the forecast is for the dry.');
      if (e) note.push('Here: average error <b>' + e.places.toFixed(1) + ' places</b>, ' + Math.round(e.within3 * 100) + '% of the drivers who finished within 3 places.');
      if (u) note.push('Usual error at this point, in the ' + u.races + ' ' + (t === 'S' ? 'Sprints' : 'races') + ' before: <b>' + u.places.toFixed(1) + ' places</b>, ' + Math.round(u.within3 * 100) + '% within 3.');
      return '<div class="panel"><div class="panel-head"><span>' + F1.SESSION_LABELS[t] + ' forecast</span><div class="chart-switch">' + list.map(function (x) {
        return '<button type="button" data-race="' + t + '" data-stage="' + x.after + '"' + (x === st ? ' class="active"' : '') + ' title="What was known ' + (x.after ? 'after ' + F1.SESSION_LABELS[x.after] : 'before the weekend') + '">' + (x.after ? F1.SESSION_SHORT[x.after] : 'Before') + '</button>';
      }).join('') + '</div></div><div class="table-scroll">' + table(['#', 'Driver', '>Form~'].concat(runs ? ['>Long runs~'] : [], grid ? ['>Quali'] : [], ['>Win', '>Podium', '>Top 10~'], real ? ['>Result'] : []), rows) + '</div>' +
        '<div class="table-note">' + note.join('<br>') + '</div></div>';
    }
    var wet = FC.wet.map(function (c) { return F1.SESSION_LABELS[c]; });
    $('session').innerHTML = '<div class="ev-tables ev-forecast">' + ['S', 'R'].filter(function (t) { return FC.targets[t]; }).map(block).join('') +
      '<div class="panel"><div class="panel-head"><span>How it works</span></div><div class="table-note">The place comes from the race pace of driver and car in the last races (<b>Form</b>, gap to the best), the best laps and the <b>long runs</b> of practice (against the field) and, once it is done, qualifying. ' +
      'The weight of each one is learned from the races before, and the chances from the errors and the retirements there.<br><br>Every forecast only uses what was known at that moment. Grid penalties, safety cars and rain are not foreseen' +
      (wet.length ? '; wet sessions are left out (here: ' + wet.join(', ') + ')' : '') + '. Tyres and stops are not forecast: guessing them from the past did no better than always giving the same answer.<br><br><a href="f1_habits.html?year=' + YEAR + '">How drivers and teams race →</a> · <a href="forecast.html?cat=f1&year=' + YEAR + '">How good the forecasts are →</a></div></div></div>';
  }

  // ---- Points of the weekend: only when there is a Sprint too
  function weekendPoints() {
    var sum = {};
    if (SESSION !== 'R' || !official('S').length || !official('R').length) return [];
    [['S', 1], ['R', 2]].forEach(function (x) {
      official(x[0]).forEach(function (row) {
        var d = sum[row[2]] || (sum[row[2]] = [row[2], 0, 0, row[3]]);
        d[x[1]] = +row[7] || 0;
      });
    });
    return Object.keys(sum).map(function (k) { return sum[k]; }).filter(function (d) { return d[1] + d[2]; })
      .sort(function (a, b) { return b[1] + b[2] - a[1] - a[2] || b[2] - a[2]; });
  }
  function renderPoints(s, rows) {
    $('points').innerHTML = table(['#', 'Driver', '>Sprint', '>Race', '>Pts'], rows.map(function (d, i) {
      var x = S.driverById[d[0]] || { first: '', last: d[0] };
      return '<tr class="pos-' + (i + 1) + favCls(favId(d[0])) + '"><td>' + (i + 1) + '</td><td class="name"><span class="team-bar small" style="background:' + F1.teamColour(S, d[3]) + '"></span><span><span class="fn">' + esc(x.first.charAt(0)) + '. </span><b>' + esc(x.last) + '</b></span></td>' +
        '<td class="r muted">' + (d[1] || '–') + '</td><td class="r muted">' + (d[2] || '–') + '</td><td class="r"><b>' + (d[1] + d[2]) + '</b></td></tr>';
    }));
  }

  function commentary() {
    var e = AI && AI.sessions && AI.sessions[{ S: 'sprint', R: 'race' }[SESSION]];
    if (!e || !e.text) return '';
    return '<div class="ai-insight-card"><div class="ai-insight-header"><div class="ai-badge"><span>AI COMMENTARY</span></div>' +
      '<span class="ai-subtitle">' + F1.SESSION_LABELS[SESSION] + '</span></div><div class="ai-insight-body"><p>' + esc(e.text) + '</p>' +
      '<p class="ai-note">Written by an AI model (' + esc(AI.model) + ') from the results on this page.</p></div></div>';
  }

  // ---- Key numbers
  function renderKpis(s, race, quali) {
    var k = [], st = stats(), x = st.kpi, f = st.fastest;
    if (race && x) {
      k.push(['Winner', lastName(x.winner), x.margin != null ? '+' + x.margin.toFixed(3) + ' s on ' + lastName(x.second) : x.laps + ' laps']);
      if (x.pole) k.push(['Pole position', lastName(x.pole), x.polePos ? 'finished P' + x.polePos : 'did not finish']);
      if (x.recovery) k.push(['Best recovery', lastName(x.recovery.code), 'P' + x.recovery.from + ' to P' + x.recovery.to + ' (+' + (x.recovery.from - x.recovery.to) + ')']);
    }
    if (quali && s) {
      var q = segments(s), last = q.best.length - 1;
      while (last > 0 && !q.best[last]) last--;
      var rows = s.result.filter(function (r) { return r.p && Array.isArray(r.time); }), p1 = rows[0], p2 = rows[1];
      if (p1) k.push([SESSION === 'SQ' ? 'Sprint pole' : 'Pole position', lastName(drv(s, p1.d).c), lap(p1.time[last] || bestTime(s, p1.d))]);
      if (p1 && p2 && p1.time[last] && p2.time[last]) k.push(['Pole margin', F1.delta(p2.time[last] - p1.time[last]).slice(1) + ' s', 'on ' + lastName(drv(s, p2.d).c)]);
      // First driver out and last one through in the last but one part
      var out = rows.filter(function (r) { return q.of[r.d] === last - 1; })[0], cut = last && rows.filter(function (r) { return q.of[r.d] === last; }).map(function (r) { return r.time[last - 1]; }).filter(Boolean).sort().pop();
      if (out && cut && out.time[last - 1] > cut) k.push(['Missed ' + q.names[last] + ' by', (out.time[last - 1] - cut).toFixed(3) + ' s', lastName(drv(s, out.d).c)]);
    } else if (quali && official(SESSION).length) {
      var pole = official(SESSION)[0];
      k.push(['Pole position', (S.driverById[pole[1]] || {}).last || pole[1], pole[5] || pole[4] || pole[3] || '']);
    } else if (f) k.push(['Fastest lap', lap(f.time), lastName(f.code) + (f.lap ? ' · lap ' + f.lap : '')]);
    if (s) {
      if (!race && !quali) {
        var second = (s.result || []).filter(function (r) { return r.p === 2; })[0], t2 = second && bestTime(s, second.d);
        if (t2 && f) k.push(['Margin', (t2 - f.time).toFixed(3) + ' s', 'on ' + lastName(drv(s, second.d).c)]);
        var most = (s.result || []).slice().sort(function (a, b) { return (b.laps || 0) - (a.laps || 0); })[0];
        if (most && most.laps) k.push(['Most laps', most.laps, lastName(drv(s, most.d).c)]);
      }
      if (race && x) k.push(['Pit stops', x.stops, x.classified + ' of ' + x.starters + ' cars classified']);
      var top = null;
      Object.keys(s.laps || {}).forEach(function (n) { (s.laps[n] || []).forEach(function (l) { if (l[5] && (!top || l[5] > top.v)) top = { n: n, v: l[5] }; }); });
      if (top && !race) k.push(['Top speed', top.v + ' km/h', lastName(drv(s, top.n).c)]);
      var w = s.weather || {};
      if (w.air) k.push(['Air / Track', w.air[1] + '° / ' + (w.track ? w.track[1] : '–') + '°', w.rain ? 'Rain during the session' : 'Dry' + (w.hum ? ' · humidity ' + Math.round(w.hum[1]) + '%' : '')]);
      if (!s.final) k.push(['Status', 'Provisional', 'updating automatically']);
    }
    $('kpis').innerHTML = k.map(function (x) {
      return '<div class="kpi"><div class="kpi-label">' + x[0] + '</div><div class="kpi-value">' + esc(x[1]) + '</div><div class="kpi-sub">' + esc(x[2]) + '</div></div>';
    }).join('');
  }

  // ---- Qualifying: last part reached by every driver and best time of each part
  function segments(s) {
    var names = SESSION === 'SQ' ? ['SQ1', 'SQ2', 'SQ3'] : ['Q1', 'Q2', 'Q3'], best = [null, null, null], of = {}, reach = 0;
    s.result.slice().reverse().forEach(function (r) {  // from the last to the first: a driver without a time stays with those behind
      (Array.isArray(r.time) ? r.time : [r.time]).forEach(function (t, i) {
        if (!t || !r.p) return;
        reach = Math.max(reach, i);
        if (!best[i] || t < best[i]) best[i] = t;
      });
      of[r.d] = reach;
    });
    return { names: names, best: best, of: of };
  }

  function renderClassification(s, race, quali) {
    var h, note = s && s.final === false ? 'provisional' : 'OpenF1', rows = [], best;
    var jr = race ? raceRows(s) : official(SESSION);
    if (race && jr.length) {
      var st = {}, isOfficial = official(SESSION).length > 0;
      (stats().drivers || []).forEach(function (d) { st[d.code] = d; });
      jr.forEach(function (row) {
        var d = S.driverById[row[2]] || { code: row[2], first: '', last: row[2] };
        var n = numByCode(s, d.code), bl = s && n ? bestTime(s, n) : null, x = st[d.code] || {}, num = /^\d+$/.test(row[1]);
        if (!row[3] && n) row[3] = (S.teams.filter(function (t) { return t.name === drv(s, n).t; })[0] || {}).id;
        var gained = row[4] ? row[4] - row[0] : null, down = jr[0][5] - row[5];
        var timeTxt = !num ? '<span class="status-tag">' + esc(row[6]) + '</span>'
          : (row[6] === 'Lapped' || /lap/i.test(row[6])) && down > 0 ? '+' + down + ' Lap' + (down > 1 ? 's' : '') : esc(row[8] || row[6]);
        if (x.added) timeTxt += '<span class="sub" title="Penalty added after the finish' + (x.road ? ': P' + x.road + ' on the road' : '') + '">incl. ' + x.added + ' s penalty</span>';
        rows.push('<tr class="pos-' + row[0] + favCls(favId(row[2])) + '"><td>' + esc(row[1] === 'R' ? 'DNF' : row[1] === 'D' ? 'DSQ' : row[1] === 'W' ? 'DNS' : row[1] === 'N' ? 'NC' : row[1]) + '</td>' +
          nameCell(d.first, d.last, (S.teamById[row[3]] || {}).name || '', F1.teamColour(S, row[3])) +
          '<td class="r">' + (row[4] == null ? '–' : row[4] || 'PL') + (gained && num ? '<span class="sub ' + (gained > 0 ? 'pb' : '') + '">' + (gained > 0 ? '+' : '') + gained + '</span>' : '') + '</td>' +
          '<td class="r">' + timeTxt + '</td><td class="r opt' + (row[9] === 1 ? ' best' : '') + '">' + (bl ? lap(bl) : esc(row[10] || '–')) + '</td><td class="r"><b>' + (row[7] || '') + '</b></td></tr>');
      });
      h = table(['Pos', 'Driver', '>Grid', '>Time', '>Best lap~', '>Pts'], rows);
      if (isOfficial) note = 'official · ' + jr.length + ' cars';
    } else if (quali && s && s.result.length) {
      var q = segments(s), parts = q.best[2] ? 3 : 2, group = null;
      s.result.forEach(function (r) {
        var d = drv(s, r.d), times = Array.isArray(r.time) ? r.time : [r.time], seg = q.of[r.d], t = times[seg];
        if (r.p && seg !== group) {
          if (group !== null) rows.push('<tr class="cut"><td colspan="' + (parts + 3) + '">Out in ' + q.names[seg] + ' · gap to the fastest of ' + q.names[seg] + '</td></tr>');
          group = seg;
        }
        var row = '<tr class="pos-' + r.p + favCls(favNum(s, r.d)) + '"><td>' + (r.p || '–') + '</td>' + nameCell(d.first, d.last, d.t, col(s, r.d));
        var gap = (t && t !== q.best[seg] ? F1.delta(t - q.best[seg]) : '') + (r.st ? ' <span class="status-tag">' + r.st + '</span>' : '');
        for (var i = 0; i < parts; i++) {
          row += '<td class="r' + (times[i] && times[i] === q.best[i] ? ' best' : '') + '">' + (times[i] ? lap(times[i]) : '<span class="muted">–</span>') + (i === seg ? '<span class="sub phone-only">' + gap + '</span>' : '') + '</td>';
        }
        rows.push(row + '<td class="r muted opt">' + gap + '</td></tr>');
      });
      h = table(['Pos', 'Driver'].concat(q.names.slice(0, parts).map(function (n) { return '>' + n; }), '>Gap~'), rows);
    } else if (!race && s && s.result.length) {
      best = sessionBest(s);
      s.result.forEach(function (r) {
        var d = drv(s, r.d), bl = bestLapOf(s, r.d), t = bestTime(s, r.d);
        rows.push('<tr class="pos-' + r.p + favCls(favNum(s, r.d)) + '"><td>' + (r.p || '–') + '</td>' + nameCell(d.first, d.last, d.t, col(s, r.d)) +
          '<td class="r' + (t && t === best ? ' best' : '') + '">' + lap(t) + '</td><td class="r muted">' + (t && best && t !== best ? F1.delta(t - best) : '') + '</td>' +
          '<td class="r">' + (bl ? tyreTag(compoundAt(s, r.d, bl[0])) : '') + '</td><td class="r muted">' + (r.laps || '') + '</td></tr>');
      });
      h = table(['Pos', 'Driver', '>Best', '>Gap', '>Tyre', '>Laps'], rows);
    } else if (jr.length && SESSION === 'Q') {
      jr.forEach(function (row) {
        var d = S.driverById[row[1]] || { first: '', last: row[1] };
        rows.push('<tr class="pos-' + row[0] + favCls(favId(row[1])) + '"><td>' + row[0] + '</td>' + nameCell(d.first, d.last, (S.teamById[row[2]] || {}).name || '', F1.teamColour(S, row[2])) +
          [3, 4, 5].map(function (i) { return '<td class="r">' + esc(row[i] || '–') + '</td>'; }).join('') + '</tr>');
      });
      h = table(['Pos', 'Driver', '>Q1', '>Q2', '>Q3'], rows);
      note = 'official';
    } else {
      $('classification').innerHTML = '<div class="empty">Classification not available yet</div>';
      return;
    }
    $('class-note').textContent = note;
    $('classification').innerHTML = h;
  }

  function renderSectors(s) {
    var rows = [], best = [null, null, null, null], fast = null;
    order(s).forEach(function (n) {
      var b = [null, null, null], t = bestTime(s, n), v = null;
      (s.laps[n] || []).forEach(function (l) { if (l[5] && (!v || l[5] > v)) v = l[5]; });
      if (v && (!fast || v > fast)) fast = v;
      (s.laps[n] || []).forEach(function (l) { for (var i = 0; i < 3; i++) if (l[2 + i] && (!b[i] || l[2 + i] < b[i])) b[i] = l[2 + i]; });
      if (!(s.laps[n] || []).length) return;
      var ideal = b[0] && b[1] && b[2] ? +(b[0] + b[1] + b[2]).toFixed(3) : null;
      if (ideal && t && ideal > t) ideal = t;  // sector times are rounded one by one
      rows.push({ n: n, b: b, ideal: ideal, best: t, v: v });
      for (var i = 0; i < 3; i++) if (b[i] && (!best[i] || b[i] < best[i])) best[i] = b[i];
      if (ideal && (!best[3] || ideal < best[3])) best[3] = ideal;
    });
    rows.sort(function (a, b) { return (a.ideal || 9999) - (b.ideal || 9999); });
    $('sectors').innerHTML = rows.length ? table(['Driver', '>S1', '>S2', '>S3', '>Ideal', '>Lost~', '>km/h~'], rows.map(function (r) {
      return '<tr class="' + favCls(favNum(s, r.n)) + '">' + codeCell(s, r.n) + r.b.map(function (v, i) { return '<td class="r' + (v && v === best[i] ? ' best' : '') + '">' + (v ? v.toFixed(3) : '–') + '</td>'; }).join('') +
        '<td class="r' + (r.ideal && r.ideal === best[3] ? ' best' : '') + '">' + lap(r.ideal) + '</td>' +
        '<td class="r muted opt" title="Best lap − ideal lap">' + (r.ideal && r.best ? '+' + (r.best - r.ideal).toFixed(3) : '') + '</td><td class="r opt' + (r.v && r.v === fast ? ' best' : '') + '">' + (r.v || '–') + '</td></tr>';
    })) : '<div class="empty">No sector times</div>';
  }

  // ---- Race pace and team-mates (data/f1/stats, computed by build_f1_event_stats.py)
  function renderPace(s) {
    var rows = stats().drivers.filter(function (d) { return d.pace; }).sort(function (a, b) { return a.pace - b.pace; });
    var steady = Math.min.apply(null, rows.map(function (d) { return d.std; }));
    $('pace').innerHTML = table(['Driver', '>Average', '>Gap', '>± s', '>Laps', '>Stops'], rows.map(function (d, i) {
      return '<tr class="' + favCls(favNum(s, d.num)) + '">' + codeCell(s, d.num) + '<td class="r' + (i ? '' : ' best') + '">' + lap(d.pace) + '</td><td class="r muted">' + (i ? F1.delta(d.pace - rows[0].pace) : '') + '</td>' +
        '<td class="r' + (d.std === steady ? ' best' : '') + '">' + d.std.toFixed(2) + '</td><td class="r muted">' + d.cleanLaps + '</td><td class="r muted">' + d.stops + '</td></tr>';
    })) + '<div class="panel-note">Without the first lap, pit laps and laps under safety car or red flag. ± = consistency: how far the laps are from the average. For drivers with at least 40% of the distance.</div>';
  }
  function renderMates(s, race) {
    $('mates').innerHTML = table(race ? ['Team', 'Drivers', '>Finish', '>Pace'] : ['Team', 'Drivers', '>Result', '>Gap'], stats().teammates.map(function (m) {
      var g = race ? m.pace : m.gap, first = '<b>' + esc(m.a) + '</b> <span class="muted">' + esc(m.b) + '</span>';
      var p = function (v) { return v ? 'P' + v : race ? 'DNF' : '–'; };
      return '<tr><td class="name"><span class="team-bar small" style="background:' + F1.teamColour(S, m.tid) + '"></span><span>' + esc(m.team.replace(/ F1 Team$/, '')) + '</span></td><td>' + first + '</td>' +
        '<td class="r">' + p(m.posA) + ' <span class="muted">' + p(m.posB) + '</span></td><td class="r">' + (g == null ? '<span class="muted">–</span>' : '<b>' + esc(g <= 0 ? m.a : m.b) + '</b> ' + Math.abs(g).toFixed(3) + ' s') + '</td></tr>';
    })) + '<div class="panel-note">' + (race ? 'Pace' : 'Gap') + ' = who was faster, and by how much' + (race ? ' per lap' : '') + '.</div>';
  }
  function penaltyRows(s) {
    var st = stats(), given = st.penalties || [], out = [];
    var line = function (code, lapNo, what, why) {
      var n = numByCode(s, code);
      out.push('<tr>' + (n ? codeCell(s, n) : '<td>' + esc(code) + '</td>') + '<td class="r muted">' + (lapNo || '–') + '</td><td>' + what + '</td><td class="wrap">' + esc(why) + '</td></tr>');
    };
    var added = {};
    (st.drivers || []).forEach(function (d) { if (d.added) added[d.code] = d; });
    var moved = function (d) { return d.road && d.road !== d.pos ? 'P' + d.road + ' on the road, P' + d.pos + ' in the end' : 'position unchanged'; };
    given.forEach(function (p) {
      var d = !p.served && /^\d+s$/.test(p.type) && added[p.code];
      if (d) d.told = true;
      line(p.code, p.lap, esc(p.type) + (p.served || d ? '<span class="sub">' + (p.served ? 'served' : 'added to the time') + '</span>' : ''),
        (p.reason || 'Not stated') + (d ? ' (' + moved(d) + ')' : ''));
    });
    Object.keys(added).forEach(function (code) {
      if (!added[code].told) line(code, null, added[code].added + 's<span class="sub">after the finish</span>', 'Decided after the race (' + moved(added[code]) + ')');
      delete added[code].told;
    });
    return out;
  }

  // ---- Tyres
  function perLap(v) { return v == null ? '<span class="muted">–</span>' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(3); }
  function renderStints(s, race) {
    var st = stats(), names = { S: 'Soft', M: 'Medium', H: 'Hard', I: 'Inter', W: 'Wet' }, pos = {};
    order(s).forEach(function (n, i) { pos[drv(s, n).c] = i; });
    if (race) {
      $('tyres').innerHTML = table(['Tyre', '>Drivers~', '>Longest', '>Average', '>vs own', '>Per lap'], (st.tyres || []).map(function (t) {
        return '<tr><td class="name">' + tyreTag(t.tyre) + ' <span>' + names[t.tyre] + '</span></td><td class="r muted opt">' + t.drivers + '</td><td class="r muted">' + t.longest + '</td><td class="r">' + lap(t.pace) + '</td>' +
          '<td class="r' + (t.delta < 0 ? ' pb' : '') + '">' + (t.delta == null ? '–' : perLap(t.delta)) + '</td><td class="r">' + perLap(t.deg) + '</td></tr>';
      })) + '<div class="panel-note">vs own = seconds a lap against the average race pace of the same drivers (green = faster). Per lap = lap time gained (−) or lost (+) at every lap: the car also gets lighter, so the tyre loses more than this.</div>';
    }
    var rows = st.stints.slice().sort(race ? function (a, b) { return pos[a.code] - pos[b.code] || a.stint - b.stint; } : function (a, b) { return a.pace - b.pace; });
    $('stints').innerHTML = table(['Driver', 'Tyre', '>Laps', '>Average', '>Per lap'], rows.map(function (x, i) {
      var n = numByCode(s, x.code), same = race && i && rows[i - 1].code === x.code;
      return '<tr class="' + favCls(n && favNum(s, n)) + '">' + (same ? '<td></td>' : codeCell(s, n)) + '<td>' + tyreTag(x.tyre) + (x.age ? ' <span class="muted">used (' + x.age + ')</span>' : '') + '</td><td class="r muted">' + x.from + '–' + x.to + '</td><td class="r' + (!race && !i ? ' best' : '') + '">' + lap(x.pace) + '</td><td class="r">' + perLap(x.deg) + '</td></tr>';
    }));
  }

  function lapIsRepresentative(s, n, l, cutoff) {
    if (!l[1] || l[8]) return false;
    var nextPit = ((s.pits || {})[n] || []).some(function (p) { return p[0] === l[0]; });
    var stintEnd = !isRace(SESSION) && ((s.stints || {})[n] || []).some(function (st) { return st[2] === l[0]; });
    if (nextPit || stintEnd) return false;
    return !cutoff || l[1] <= cutoff;
  }
  function lapLabels(s, nums) {
    var max = 0, out = [];
    nums.forEach(function (n) { (s.laps[n] || []).forEach(function (l) { if (l[0] > max) max = l[0]; }); });
    for (var i = 1; i <= max; i++) out.push(i);
    return out;
  }

  function renderLapChart(s, race) {
    var best = sessionBest(s), cutoff = HIDE_SLOW && best ? best * 1.07 : null;
    var chosen = CHOSEN[SESSION], labels = lapLabels(s, chosen);
    var dash = F1.dashForTeammates(chosen, function (n) { return drv(s, n).t; });
    var datasets = chosen.map(function (n, k) {
      var byLap = {};
      (s.laps[n] || []).forEach(function (l) { if (HIDE_SLOW ? lapIsRepresentative(s, n, l, cutoff) : l[1]) byLap[l[0]] = l[1]; });
      return { label: drv(s, n).c, data: labels.map(function (x) { return byLap[x] || null; }), borderColor: col(s, n), backgroundColor: col(s, n),
        borderDash: dash[k], borderWidth: 1.6, pointRadius: race ? 0 : 2.5, pointHoverRadius: 4, spanGaps: race, tension: 0.1 };
    });
    F1.chart('chart-laps', {
      type: 'line', data: { labels: labels, datasets: datasets }, plugins: race ? [bands(0)] : [],
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'top' }, tooltip: { callbacks: { label: function (c) { return c.dataset.label + '  ' + lap(c.parsed.y); } },
          itemSort: function (a, b) { return a.parsed.y - b.parsed.y; } } },
        scales: { x: { title: { display: true, text: 'Lap' } }, y: { ticks: { callback: function (v) { return lap(v); } } } } }
    });
  }

  function renderPositions(s) {
    var chosen = CHOSEN[SESSION], all = order(s), labels = ['Grid'].concat(lapLabels(s, all)), grid = {};
    official(SESSION).forEach(function (row) { var d = S.driverById[row[2]]; if (d) grid[d.code] = row[4] || null; });
    // The chosen drivers in front, the others in grey
    var nums = chosen.concat(all.filter(function (n) { return chosen.indexOf(n) < 0; }));
    var dash = F1.dashForTeammates(chosen, function (n) { return drv(s, n).t; });
    F1.chart('chart-pos', {
      type: 'line', plugins: [bands(1)],
      data: { labels: labels, datasets: nums.map(function (n, k) {
        var byLap = {}, on = k < chosen.length, c = on ? col(s, n) : 'rgba(255,255,255,0.13)';
        (s.laps[n] || []).forEach(function (l) { if (l[9]) byLap[l[0]] = l[9]; });
        return { label: drv(s, n).c, data: [grid[drv(s, n).c] || null].concat(labels.slice(1).map(function (x) { return byLap[x] || null; })),
          borderColor: c, backgroundColor: c, borderDash: on ? dash[k] : [], borderWidth: on ? 2 : 1, order: on ? 0 : 1,
          pointRadius: 0, pointHoverRadius: 3, spanGaps: true, tension: 0 };
      }) },
      options: { maintainAspectRatio: false, interaction: { mode: 'nearest', intersect: false },
        plugins: { legend: { position: 'top', labels: { filter: function (it) { return it.datasetIndex < chosen.length; } } },
          tooltip: { callbacks: { label: function (c) { return c.dataset.label + '  P' + c.parsed.y; } } } },
        scales: { y: { reverse: true, min: 1, max: all.length, ticks: { stepSize: 1 } }, x: { title: { display: true, text: 'Lap' } } } }
    });
  }

  function renderGaps(s) {
    var nums = CHOSEN[SESSION], labels = lapLabels(s, nums);
    var dash = F1.dashForTeammates(nums, function (n) { return drv(s, n).t; });
    F1.chart('chart-gap', {
      type: 'line', plugins: [bands(0)],
      data: { labels: labels, datasets: nums.map(function (n, k) {
        var byLap = {}; (s.laps[n] || []).forEach(function (l) { if (l[10] != null) byLap[l[0]] = Math.min(l[10], 60); });
        return { label: drv(s, n).c, data: labels.map(function (x) { return byLap[x] == null ? null : byLap[x]; }), borderColor: col(s, n), backgroundColor: col(s, n),
          borderDash: dash[k], borderWidth: 1.6, pointRadius: 0, pointHoverRadius: 3, tension: 0.1 };
      }) },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'top' }, tooltip: { itemSort: function (a, b) { return a.parsed.y - b.parsed.y; },
          callbacks: { label: function (c) { return c.dataset.label + '  +' + c.parsed.y.toFixed(1) + ' s'; } } } },
        scales: { y: { reverse: true, beginAtZero: true, title: { display: true, text: 'Seconds' } }, x: { title: { display: true, text: 'Lap' } } } }
    });
  }

  function renderStrategy(s, isRace) {
    var nums = order(s).filter(function (n) { return (s.stints[n] || []).length; });
    var maxLap = 1;
    nums.forEach(function (n) {
      (s.stints[n] || []).forEach(function (st) { if (st[2] > maxLap) maxLap = st[2]; });
      (s.laps[n] || []).forEach(function (l) { if (l[0] > maxLap) maxLap = l[0]; });
    });
    var h = '<div class="strategy">';
    nums.forEach(function (n) {
      var d = drv(s, n), lastLap = 0;
      (s.laps[n] || []).forEach(function (l) { if (l[0] > lastLap) lastLap = l[0]; });
      h += '<div class="strategy-row"><b style="border-left:3px solid ' + d.col + ';padding-left:6px">' + esc(d.c) + '</b><div class="strategy-track">';
      (s.stints[n] || []).forEach(function (st) {
        var a = st[1] || 1, b = Math.min(st[2] || lastLap || a, maxLap);
        var c = COMPOUND[st[3]] || 'U';
        var len = b - a + 1;
        h += '<div class="stint tyre-' + c + '" style="left:' + ((a - 1) / maxLap * 100) + '%;width:' + (len / maxLap * 100) + '%" title="' +
          esc(st[3]) + ' · laps ' + a + '–' + b + (st[4] ? ' · ' + st[4] + ' laps old at start' : ' · new') + '">' + (len >= 3 ? c + (st[4] ? '' : '*') : '') + '</div>';
      });
      h += '</div></div>';
    });
    h += '</div><div class="legend">' + ['S Soft', 'M Medium', 'H Hard', 'I Intermediate', 'W Wet'].map(function (x) {
      return '<span><i style="background:' + COMPOUND_COL[x[0]] + '"></i>' + x.slice(2) + '</span>';
    }).join('') + '<span>* = new set</span><span>' + maxLap + ' laps</span></div>';
    $('strategy').innerHTML = nums.length ? h : '<div class="empty">No tyre data</div>';
  }

  function renderPits(s) {
    var st = stats(), rows = (st.pits || []).slice().sort(function (a, b) { return a.lane - b.lane; }), stopped = (st.redStops || []).length;
    var note = '<div class="panel-note">Lost = seconds given away against the driver\'s own pace around the stop (– under safety car or when the weather changed). Places = lap before the stop and lap after it.' +
      (stopped ? ' The ' + stopped + ' cars that waited in the pit lane under the red flag are not counted.' : '') + '</div>';
    var least = Math.min.apply(null, rows.map(function (p) { return p.cost == null ? 1e9 : p.cost; }));
    $('pits').innerHTML = rows.length ? table(['Driver', '>Lap', '', '>Pit lane', '>Stop~', '>Lost', '>Places'], rows.map(function (p, i) {
      var n = numByCode(s, p.code);
      return '<tr class="' + favCls(favNum(s, n)) + '">' + codeCell(s, n) + '<td class="r muted">' + p.lap + '</td><td>' + tyreTag(p.tyre) + '</td><td class="r' + (i ? '' : ' best') + '">' + p.lane.toFixed(1) + '</td>' +
        '<td class="r muted opt">' + (p.still ? p.still.toFixed(1) : '–') + '</td><td class="r' + (p.cost === least ? ' best' : '') + '">' + (p.neutral ? '<span class="muted">SC</span>' : p.cost == null ? '<span class="muted">–</span>' : p.cost.toFixed(1)) + '</td>' +
        '<td class="r muted">' + (p.before && p.after ? 'P' + p.before + ' → P' + p.after : '–') + '</td></tr>';
    })) + note : '<div class="empty">No pit stops</div>' + (stopped ? note : '');
  }
  function renderDuels(s) {
    var st = stats(), rows = st.duels || [];
    if (!rows.length) return;
    $('duels').innerHTML = table(['Driver', 'How', 'On', '>Laps', '>Gap'], rows.map(function (d) {
      return '<tr class="' + favCls(favNum(s, numByCode(s, d.a))) + '">' + codeCell(s, numByCode(s, d.a)) + '<td>' + d.type + '</td>' + codeCell(s, numByCode(s, d.b)) +
        '<td class="r muted">' + d.lapA + ' / ' + d.lapB + '</td><td class="r">−' + d.from.toFixed(1) + ' → <span class="pb">+' + d.to.toFixed(1) + '</span></td></tr>';
    })) + '<div class="panel-note">Undercut = stopped before the rival and came out ahead; overcut = stopped later. ' + rows.length + ' of ' + st.duelsTried +
      ' duels between drivers less than 3.5 s apart. Laps = own stop / rival\'s stop.</div>';
  }

  // ---- Pace in the three parts, against the winner (or the fastest, where the winner has no clean laps)
  function renderParts(s) {
    var st = stats(), by = {}, ends = [1].concat(st.parts);
    st.drivers.forEach(function (d) { by[d.num] = d.parts; });
    var base = st.parts.map(function (e, k) {
      return st.drivers[0].parts[k] || Math.min.apply(null, st.drivers.map(function (d) { return d.parts[k] || 1e9; }));
    });
    var nums = CHOSEN[SESSION].filter(function (n) { return by[n]; });
    var dash = F1.dashForTeammates(nums, function (n) { return drv(s, n).t; });
    F1.chart('chart-parts', {
      type: 'bar',
      data: { labels: st.parts.map(function (e, k) { return [(k + 1) + '/3 race', 'Laps ' + (ends[k] + 1) + '–' + e]; }), datasets: nums.map(function (n, i) {
        return { label: drv(s, n).c, data: by[n].map(function (v, k) { return v && base[k] < 1e9 ? +(v - base[k]).toFixed(3) : null; }), minBarLength: 2,
          backgroundColor: col(s, n) + (dash[i].length ? '55' : 'cc'), borderColor: col(s, n), borderWidth: 1.5, borderRadius: 3 };
      }) },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'top' },
        tooltip: { callbacks: { label: function (c) { return c.dataset.label + '  ' + F1.delta(c.parsed.y) + ' s a lap'; } } } },
        scales: { x: { grid: { display: false } }, y: { ticks: { callback: function (v) { return (v > 0 ? '+' : '') + v.toFixed(1) + ' s'; } } } } }
    });
  }

  // ---- The laps used for the pace, as in build_f1_event_stats.py: no first lap, pit laps or neutralised laps
  function cleanLaps(s, n) {
    var slow = {};
    (stats().neutral || []).forEach(function (b) { for (var i = b[1]; i <= b[2]; i++) slow[i] = 1; });
    var ls = (s.laps[n] || []).filter(function (l) { return l[0] > 1 && !slow[l[0]] && lapIsRepresentative(s, n, l); });
    var t = ls.map(function (l) { return l[1]; }).sort(function (a, b) { return a - b; }), m = t.length >> 1;
    var mid = t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
    return ls.filter(function (l) { return l[1] <= mid * 1.07; });
  }
  function renderDensity(s) {
    var st = stats(), info = {};
    st.drivers.forEach(function (d) { info[d.num] = d; });
    var dash = F1.dashForTeammates(CHOSEN[SESSION], function (n) { return drv(s, n).t; });
    var rows = CHOSEN[SESSION].map(function (n, i) {
      var ls = cleanLaps(s, n), t = ls.map(function (l) { return l[1]; });
      return { n: n, color: col(s, n), borderDash: dash[i], laps: t.map(function (v) { return { time: v }; }), fastest: Math.min.apply(null, t), slowest: Math.max.apply(null, t),
        avg: t.reduce(function (a, b) { return a + b; }, 0) / t.length, info: info[n] || {} };
    }).filter(function (r) { return r.laps.length >= 3; });
    F1.chart('chart-density', {
      type: 'bar', plugins: [{ id: 'rows', beforeInit: function (c) { c.densityRidersData = rows; c.formatLap = lap; } }, densityTicksPlugin],
      data: { labels: rows.map(function (r) { return [drv(s, r.n).c, r.info.std ? '± ' + r.info.std.toFixed(2) : '']; }),
        datasets: [{ data: rows.map(function (r) { return [r.fastest, r.slowest]; }), backgroundColor: rows.map(function (r) { return r.color + '33'; }), borderRadius: 4, barPercentage: 0.65, maxBarThickness: 130 }] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) {
        var r = rows[c.dataIndex];
        return ['Average ' + lap(r.avg), 'Fastest ' + lap(r.fastest), 'Slowest ' + lap(r.slowest), r.laps.length + ' clean laps'];
      } } } },
        scales: { x: { grid: { display: false } }, y: { reverse: true, min: Math.floor(Math.min.apply(null, rows.map(function (r) { return r.fastest; })) - 0.4), max: Math.ceil(Math.max.apply(null, rows.map(function (r) { return r.slowest; })) + 0.4), ticks: { callback: function (v) { return lap(v); } } } } }
    });
  }

  function renderSpeed(s, race) {
    var rows = CHOSEN[SESSION].map(function (n) {
      // Lap 1 of a race left out: the trap comes right after the standing start
      var v = (s.laps[n] || []).filter(function (l) { return l[5] && !(race && l[0] === 1); }).map(function (l) { return l[5]; }).sort(function (a, b) { return b - a; });
      v = v.filter(function (x) { return x >= v[0] * 0.85; });
      if (!v.length) return null;
      var top = v.slice(0, 5);
      return { n: n, color: col(s, n), speeds: v, readings: v.length, maxSpeed: v[0], minSpeed: v[v.length - 1], tow: {}, density: speedDensity(v),
        avgSpeed: top.reduce(function (a, b) { return a + b; }, 0) / top.length };
    }).filter(Boolean).sort(function (a, b) { return b.maxSpeed - a.maxSpeed || b.avgSpeed - a.avgSpeed; });
    var box = $('chart-speed').parentNode, narrow = window.innerWidth <= 768;
    box.style.height = Math.max(130, rows.length * 34 + 50) + 'px';
    F1.chart('chart-speed', {
      type: 'bar', plugins: [{ id: 'rows', beforeInit: function (c) { c.customSpeedItems = rows; c.customSpeedNarrow = narrow; } }, speedShapePlugin, speedRangeLabelsPlugin],
      data: { labels: rows.map(function (r) { return drv(s, r.n).c; }), datasets: [{ data: rows.map(function (r) { return [r.minSpeed === r.maxSpeed ? r.minSpeed - 0.3 : r.minSpeed, r.maxSpeed]; }), backgroundColor: 'transparent', barThickness: 26 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, layout: { padding: { right: narrow ? 92 : 148 } }, plugins: { legend: { display: false },
        tooltip: { callbacks: { label: function (c) { var r = rows[c.dataIndex]; return ['Top speed ' + r.maxSpeed + ' km/h', 'Average of the ' + Math.min(5, r.readings) + ' fastest ' + r.avgSpeed.toFixed(1) + ' km/h', r.readings + ' laps']; } } } },
        scales: { x: rows.length ? { min: Math.floor((Math.min.apply(null, rows.map(function (r) { return r.minSpeed; })) - 3) / 5) * 5, max: Math.ceil((rows[0].maxSpeed + 3) / 5) * 5 } : {}, y: { grid: { display: false }, ticks: { autoSkip: false } } } }
    });
  }

  function renderSectorCharts(s, race) {
    var nums = CHOSEN[SESSION], labels = lapLabels(s, nums), best = sessionBest(s), dash = F1.dashForTeammates(nums, function (n) { return drv(s, n).t; }), use = {};
    nums.forEach(function (n) {
      use[n] = {};
      (race ? cleanLaps(s, n) : (s.laps[n] || []).filter(function (l) { return lapIsRepresentative(s, n, l, best * 1.07); })).forEach(function (l) { use[n][l[0]] = l; });
    });
    [1, 2, 3].forEach(function (k) {
      F1.chart('chart-s' + k, {
        type: 'line', plugins: race ? [bands(0)] : [],
        data: { labels: labels, datasets: nums.map(function (n, i) {
          return { label: drv(s, n).c, data: labels.map(function (x) { var l = use[n][x]; return (l && l[1 + k]) || null; }), borderColor: col(s, n), backgroundColor: col(s, n),
            borderDash: dash[i], borderWidth: 1.5, pointRadius: race ? 0 : 2.5, pointHoverRadius: 4, spanGaps: race, tension: 0.1 };
        }) },
        options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'top' },
          tooltip: { itemSort: function (a, b) { return a.parsed.y - b.parsed.y; }, callbacks: { label: function (c) { return c.dataset.label + '  ' + c.parsed.y.toFixed(3); } } } },
          scales: { x: { title: { display: true, text: 'Lap' } }, y: { ticks: { callback: function (v) { return v.toFixed(1); } } } } }
      });
    });
  }

  function renderWeather(s) {
    var w = s.weather || {};
    if (!w.series || !w.series.length) return;
    // From the start of the session: the samples of the hour before say nothing about it
    var data = w.series.filter(function (p) { return p[0] >= 0; });
    if (data.length < 2) data = w.series;
    var low = Math.min.apply(null, data.map(function (p) { return Math.min(p[1] || 99, p[2] || 99); }));
    var high = Math.max.apply(null, data.map(function (p) { return Math.max(p[1] || 0, p[2] || 0); }));
    low = Math.floor(low - 2); high = Math.ceil(high + 2);
    F1.chart('chart-weather', {
      type: 'line',
      data: { labels: data.map(function (p) { return p[0] + "'"; }), datasets: [
        { label: 'Track', data: data.map(function (p) { return p[2]; }), borderColor: '#e67e22', backgroundColor: '#e67e22', pointRadius: 0, borderWidth: 2 },
        { label: 'Air', data: data.map(function (p) { return p[1]; }), borderColor: '#3498db', backgroundColor: '#3498db', pointRadius: 0, borderWidth: 2 }
      ].concat(data.some(function (p) { return p[3]; }) ? [{ label: 'Rain', type: 'bar', data: data.map(function (p) { return p[3] ? high : null; }), backgroundColor: 'rgba(52,152,219,0.25)', barPercentage: 1, categoryPercentage: 1 }] : []) },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'top' } },
        scales: { y: { min: low, max: high }, x: { title: { display: true, text: 'Minutes from session start' } } } }
    });
  }

  function renderRc(s) {
    var key = /SAFETY CAR|VSC|^RED FLAG|CHEQUERED|PENALTY|UNDER INVESTIGATION|WILL BE INVESTIGATED|DISQUALIFIED|^BLACK FLAG|SESSION (STARTED|ABORTED)|WILL (RESUME|START) AT|WILL NOT/;
    var msgs = (s.rc || []).filter(function (m) { return RC === 'all' || m[3] === 'RED' || key.test(m[4]); }).reverse();
    document.querySelectorAll('#session [data-rc]').forEach(function (b) { b.classList.toggle('active', b.dataset.rc === RC); });
    $('rc').innerHTML = msgs.length ? msgs.map(function (m) {
      var c = FLAG_COL[m[3]] || (/^RED FLAG/.test(m[4]) ? FLAG_COL.RED : null) || (m[2] === 'SafetyCar' ? '#f39c12' : null);
      return '<div class="rc-item"><span class="t">' + esc(m[0] ? F1.fmtTime(s.start.slice(0, 11) + m[0] + 'Z') : '') + '</span><span class="muted">' + (m[1] ? 'L' + m[1] : '') + '</span><span>' +
        (c ? '<span class="rc-flag" style="background:' + c + '"></span>' : '') + esc(m[4]) + '</span></div>';
    }).join('') : '<div class="empty">No messages</div>';
  }

  // ------------------------------------------------------------- events --
  function bind() {
    $('session-bar').addEventListener('click', function (e) {
      var b = e.target.closest('.toggle-btn'); if (!b) return;
      SESSION = b.dataset.s;
      history.replaceState(null, '', '?year=' + YEAR + '&round=' + ROUND + '&session=' + SESSION);
      renderSessionBar(); renderSession();
      // Bring the active button into view inside the bar only (the page itself stays where it is)
      var bar = $('session-bar'), a = bar.querySelector('.active');
      if (a && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: a.offsetLeft - (bar.clientWidth - a.offsetWidth) / 2, behavior: 'smooth' });
    });
    // Phone: swipe left / right on the session to open the next / previous one (as on the MotoGP and SBK pages)
    var touch = null;
    $('session').addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) { touch = null; return; }
      // Leave the gesture to boxes that scroll sideways themselves (wide tables, charts)
      for (var el = e.target; el && el !== this; el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(el).overflowX)) { touch = null; return; }
      }
      touch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }, { passive: true });
    $('session').addEventListener('touchend', function (e) {
      if (!touch) return;
      var dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
      touch = null;
      if (Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy)) return;
      var codes = tabs(), i = codes.indexOf(SESSION) + (dx < 0 ? 1 : -1);
      if (i < 0 || i >= codes.length) return;
      var b = $('session-bar').querySelector('[data-s="' + codes[i] + '"]');
      if (b) b.click();
    }, { passive: true });
    function redraw(s) {
      renderCharts(s);
    }
    $('session').addEventListener('click', function (e) {
      var stage = e.target.closest('[data-stage]');
      if (stage) { STAGE[stage.dataset.race] = stage.dataset.stage; renderForecast(); return; }
      var s = sessData(SESSION), b = e.target.closest('[data-mode], [data-rc], #lap-chips .chip');
      if (!b || !s) return;
      if (b.dataset.rc) { RC = b.dataset.rc; renderRc(s); return; }
      if (b.dataset.mode) {
        // One choice for all the charts, kept in the other sessions
        MODE = b.dataset.mode;
        CHOSEN = {};
        CHOSEN[SESSION] = group(s, MODE);
        redraw(s);
        return;
      }
      var n = b.dataset.n, list = CHOSEN[SESSION];
      if (n === '__slow') HIDE_SLOW = !HIDE_SLOW;
      else if (n === '__clear') CHOSEN[SESSION] = [];
      else if (list.indexOf(n) >= 0) list.splice(list.indexOf(n), 1);
      else list.push(n);
      redraw(s);
    });
    $('ev-select').addEventListener('change', function () { location.href = '?year=' + YEAR + '&round=' + this.value; });
  }

  // The text of the round: only the rounds in the list have a file
  function loadCommentary() {
    var dir = '/data/commentary/gp/' + YEAR + '/f1/', nn = String(ROUND).padStart(2, '0');
    return F1.getJson(dir + 'index.json').then(function (list) { return list.indexOf(nn) < 0 ? null : F1.getJson(dir + nn + '.json'); });
  }

  function load(first) {
    var none = function () { return null; };
    var file = String(ROUND).padStart(2, '0') + '.json';
    return Promise.all([F1.loadSeason(YEAR), F1.loadRound(YEAR, ROUND).catch(none), F1.getJson('/data/f1/stats/' + YEAR + '/' + file).catch(none), loadCommentary().catch(none), F1.getJson('/data/forecast/f1/' + YEAR + '/' + file).catch(none)]).then(function (res) {
      S = res[0];
      EV = S.rounds.filter(function (r) { return r.round === ROUND; })[0];
      if (!EV) throw new Error('Round not found');
      if (!first && !res[1] && R) return;  // the network failed: keep what is on the page
      // A refresh redraws the session only when its data changed
      var data = JSON.stringify([res[1] && res[1].sessions, S.results[String(ROUND)], res[2], res[3], res[4]], function (k, v) { return k === 'fetched' ? undefined : v; });
      var same = data === DRAWN;
      DRAWN = data;
      if (!same) { R = res[1]; ST = res[2]; AI = res[3]; FC = res[4]; normalise(); }
      if (first) {
        var want = qs('session');
        SESSION = want && tabs().indexOf(want) >= 0 ? want : defaultSession();
      }
      renderHeader();
      renderSessionBar();
      if (!same || (SESSION !== FORECAST && !sessData(SESSION) && !hasJolpica(SESSION))) renderSession();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bind();
    siteSeasonYear('f1').then(function (y) {
      YEAR = y;
      return F1.loadSeason(y);
    }).then(function (season) {
      // Default round: the one in progress, else the last raced, else the first
      var st = F1.roundStatus(season.rounds), want = parseInt(qs('round'), 10);
      var live = season.rounds.filter(function (r) { return st[r.round] === 'live'; })[0];
      var past = season.rounds.filter(function (r) { return st[r.round] === 'past'; }).pop();
      ROUND = want || (live || past || season.rounds[0]).round;
      return load(true);
    }).catch(function (e) {
      console.error(e);
      $('session').innerHTML = '<div class="panel"><div class="empty">F1 data not available</div></div>';
    });
    // Live: refresh every 60 s during the weekend, every 10 min otherwise
    setInterval(function () {
      if (!YEAR || document.hidden || !EV) return;
      var live = F1.roundStatus(S.rounds)[EV.round] === 'live';
      if (live || Date.now() % 600000 < 60000) load(false).catch(function () {});
    }, 60000);
  });
})();
