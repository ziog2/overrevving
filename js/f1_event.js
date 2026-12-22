// Overrevving – F1 race weekend page (f1_event.html?year=2026&round=23[&session=Q])
(function () {
  'use strict';
  var esc = F1.esc, lap = F1.lap;
  var YEAR, ROUND, S, R = null, EV, SESSION = null, CHOSEN = {}, HIDE_SLOW = true;
  var COMPOUND = { SOFT: 'S', MEDIUM: 'M', HARD: 'H', INTERMEDIATE: 'I', WET: 'W' };
  var COMPOUND_COL = { S: '#e8002d', M: '#ffd12e', H: '#f0f0ec', I: '#43b02a', W: '#0067ad', U: '#777777' };
  var FLAG_COL = { YELLOW: '#f1c40f', 'DOUBLE YELLOW': '#f39c12', RED: '#e74c3c', GREEN: '#2ecc71', CHEQUERED: '#ddd', BLUE: '#3498db' };
  var PNG_SVG = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>';

  function $(id) { return document.getElementById(id); }
  function qs(name) { return new URLSearchParams(location.search).get(name); }
  function sessData(code) { return R ? (R.sessions || []).filter(function (s) { return s.code === code; })[0] : null; }
  function drv(s, num) { return (s.drivers || {})[num] || { c: '#' + num, n: 'Car ' + num, t: '', col: '888888' }; }
  function col(s, num) { return '#' + drv(s, num).col; }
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
    $('session-bar').innerHTML = codes.map(function (c) {
      var has = !!sessData(c) || hasJolpica(c);
      var running = Date.parse(EV.sessions[c]) <= now && now < Date.parse(EV.sessions[c]) + F1.SESSION_MINUTES[c] * 6e4;
      return '<button class="toggle-btn' + (c === SESSION ? ' active' : '') + '" data-s="' + c + '">' + F1.SESSION_SHORT[c] +
        (running ? ' <span class="badge" style="padding:0 4px">LIVE</span>' : '') +
        '<small>' + F1.fmtWeekday(EV.sessions[c]) + ' ' + F1.fmtTime(EV.sessions[c]) + (has ? '' : '') + '</small></button>';
    }).join('');
  }

  function hasJolpica(code) {
    var r = S.results[String(EV.round)] || {};
    return !!(r[code] && r[code].length);
  }

  function defaultSession() {
    var codes = Object.keys(EV.sessions), pick = codes[0];
    codes.forEach(function (c) { if (sessData(c) || hasJolpica(c)) pick = c; });
    return pick;
  }

  // ------------------------------------------------------------ helpers --
  function validLaps(s, num) { return ((s.laps || {})[num] || []).filter(function (l) { return l[1]; }); }
  function bestLapOf(s, num) {
    var best = null;
    validLaps(s, num).forEach(function (l) { if (!best || l[1] < best[1]) best = l; });
    return best;
  }
  function sessionBest(s) {
    var b = null;
    Object.keys(s.laps || {}).forEach(function (n) { var l = bestLapOf(s, n); if (l && (!b || l[1] < b)) b = l[1]; });
    return b;
  }
  function compoundAt(s, num, lapNo) {
    var st = ((s.stints || {})[num] || []).filter(function (x) { return x[1] <= lapNo && lapNo <= (x[2] || 999); })[0];
    return st ? (COMPOUND[st[3]] || 'U') : null;
  }
  function tyreTag(c) { return c ? '<span class="stint tyre-' + c + '" style="position:static;display:inline-flex;width:16px;height:16px;border-radius:50%;font-size:9px">' + c + '</span>' : ''; }
  function order(s) {
    // classification order (OpenF1 result), then drivers with laps
    var nums = (s.result || []).map(function (r) { return String(r.d); });
    Object.keys(s.drivers || {}).forEach(function (n) { if (nums.indexOf(n) < 0) nums.push(n); });
    return nums;
  }
  function chartBox(id, title, hint, extra, tall) {
    return '<div class="chart-container"><div class="chart-header"><div><h3 class="chart-title">' + title + '</h3>' +
      (hint ? '<div class="chart-hint">' + hint + '</div>' : '') + '</div>' +
      '<button class="icon-btn" data-png="' + id + '" title="Download PNG">' + PNG_SVG + '<span>PNG</span></button></div>' +
      (extra || '') + '<div class="chart-box' + (tall ? ' tall' : '') + '"><canvas id="' + id + '"></canvas></div></div>';
  }

  // ------------------------------------------------------------- render --
  function renderSession() {
    var s = sessData(SESSION);
    var start = EV.sessions[SESSION];
    var html = '';
    if (!s && !hasJolpica(SESSION)) {
      var future = Date.parse(start) > Date.now();
      $('session').innerHTML = '<div class="panel"><div class="empty">' + F1.SESSION_LABELS[SESSION] + ' · ' + F1.fmtWeekday(start) + ' ' + F1.fmtTime(start) +
        '<br><br>' + (future ? 'Starts in ' + F1.countdown(start) + '.' : 'Data arrives a few minutes after the session ends (OpenF1). This page refreshes by itself.') + '</div></div>';
      return;
    }
    var isRace = SESSION === 'R' || SESSION === 'S';
    var isQuali = SESSION === 'Q' || SESSION === 'SQ';
    html += '<div class="kpis" id="kpis"></div>';
    html += '<div class="layout two"><div class="panel"><div class="panel-head"><span>Classification</span><span class="count" id="class-note"></span></div>' +
      '<div class="table-scroll" id="classification"></div></div>' +
      '<div class="panel"><div class="panel-head"><span>Best sectors &amp; ideal lap</span><span class="count">purple = fastest of the session</span></div>' +
      '<div class="table-scroll" id="sectors"></div></div></div>';
    if (s) {
      html += '<div class="charts-section">';
      html += chartBox('chart-laps', 'Lap times', 'Pick the drivers to compare. Out-laps, in-laps and laps over 107% of the best are hidden unless you show them.',
        '<div class="chip-row" id="lap-chips"></div>', true);
      if (isRace) {
        html += chartBox('chart-pos', 'Positions lap by lap', 'Order at the end of every lap', '', true);
        html += chartBox('chart-gap', 'Gap to the leader', 'Seconds behind the race leader at the end of each lap (capped at 60 s)', '', true);
      }
      html += '<div class="panel"><div class="panel-head"><span>Tyre ' + (isRace ? 'strategy' : 'runs') + '</span><span class="count">laps per stint</span></div>' +
        '<div style="padding:14px" id="strategy"></div></div>';
      if (isRace) html += '<div class="panel"><div class="panel-head"><span>Pit stops</span><span class="count">pit-lane time</span></div><div class="table-scroll rc-list" id="pits"></div></div>';
      if (!isRace && !isQuali) html += chartBox('chart-longrun', 'Long-run pace', 'Median lap of the longest run (5+ consecutive representative laps)', '', true);
      html += chartBox('chart-speed', 'Top speed', 'Best speed-trap reading of each driver (km/h)', '', true);
      if (s.weather && s.weather.series && s.weather.series.length) html += chartBox('chart-weather', 'Weather', 'Air and track temperature during the session (°C)', '', false);
      html += '<div class="panel"><div class="panel-head"><span>Race control</span><span class="count">' + (s.rc || []).length + ' messages</span></div><div class="rc-list" id="rc"></div></div>';
      html += '</div>';
    }
    $('session').innerHTML = html;
    renderKpis(s);
    renderClassification(s, isRace, isQuali);
    if (s) {
      renderSectors(s);
      if (!CHOSEN[SESSION]) {
        var favs = order(s).filter(function (n) { return favNum(s, n); });
        CHOSEN[SESSION] = favs.length ? favs : order(s).slice(0, isRace ? 6 : 5);
      }
      renderLapChart(s, isRace);
      if (isRace) { renderPositions(s); renderGaps(s); renderPits(s); }
      renderStrategy(s, isRace);
      if (!isRace && !isQuali) renderLongRuns(s);
      renderSpeed(s);
      renderWeather(s);
      renderRc(s);
    } else {
      $('sectors').innerHTML = '<div class="empty">Lap data not available</div>';
    }
    document.querySelectorAll('#session [data-png]').forEach(function (b) {
      b.addEventListener('click', function () {
        F1.downloadChart(b.dataset.png, EV.race + ' ' + F1.SESSION_LABELS[SESSION] + ' ' + b.closest('.chart-container').querySelector('.chart-title').textContent);
      });
    });
  }

  function renderKpis(s) {
    var k = [];
    if (s) {
      var best = null;
      Object.keys(s.laps || {}).forEach(function (n) { var l = bestLapOf(s, n); if (l && (!best || l[1] < best.l[1])) best = { n: n, l: l }; });
      if (best) k.push(['Fastest lap', lap(best.l[1]), drv(s, best.n).c + ' · lap ' + best.l[0]]);
      var top = null;
      Object.keys(s.laps || {}).forEach(function (n) { (s.laps[n] || []).forEach(function (l) { if (l[5] && (!top || l[5] > top.v)) top = { n: n, v: l[5] }; }); });
      if (top) k.push(['Top speed', top.v + ' km/h', drv(s, top.n).c]);
      var total = 0; Object.keys(s.laps || {}).forEach(function (n) { total += (s.laps[n] || []).length; });
      k.push(['Laps', total, Object.keys(s.laps || {}).length + ' drivers']);
      var w = s.weather || {};
      if (w.air) k.push(['Air / Track', w.air[1] + '° / ' + (w.track ? w.track[1] : '–') + '°', w.rain ? 'Rain during the session' : 'Dry' + (w.hum ? ' · humidity ' + Math.round(w.hum[1]) + '%' : '')]);
      if (SESSION === 'R' || SESSION === 'S') {
        var stops = 0; Object.keys(s.pits || {}).forEach(function (n) { stops += s.pits[n].length; });
        k.push(['Pit stops', stops, '']);
      }
      if (!s.final) k.push(['Status', 'Provisional', 'updating automatically']);
    }
    $('kpis').innerHTML = k.map(function (x) {
      return '<div class="kpi"><div class="kpi-label">' + x[0] + '</div><div class="kpi-value">' + esc(x[1]) + '</div><div class="kpi-sub">' + esc(x[2]) + '</div></div>';
    }).join('');
  }

  function renderClassification(s, isRace, isQuali) {
    var jr = (S.results[String(EV.round)] || {})[SESSION];
    var h;
    if (isRace && jr && jr.length) {
      // Official classification (Jolpica) with best lap from OpenF1
      var byCode = {};
      if (s) Object.keys(s.drivers).forEach(function (n) { byCode[s.drivers[n].c] = n; });
      h = '<table class="data-table"><thead><tr><th>Pos</th><th>Driver</th><th class="r">Grid</th><th class="r">Time / Status</th><th class="r">Best lap</th><th class="r">Pts</th></tr></thead><tbody>';
      jr.forEach(function (row) {
        var d = S.driverById[row[2]] || { code: row[2], first: '', last: row[2], team: row[3] };
        var n = byCode[d.code], bl = s && n ? bestLapOf(s, n) : null;
        var gained = row[4] ? row[4] - row[0] : null;
        var down = jr[0][5] - row[5];
        var timeTxt = !/^\d+$/.test(row[1]) ? '<span class="status-tag">' + esc(row[6]) + '</span>'
          : (row[6] === 'Lapped' || /lap/i.test(row[6])) && down > 0 ? '+' + down + ' Lap' + (down > 1 ? 's' : '')
          : (row[8] || row[6]);
        h += '<tr class="pos-' + row[0] + favCls(favId(row[2])) + '"><td>' + esc(row[1] === 'R' ? 'DNF' : row[1] === 'D' ? 'DSQ' : row[1] === 'W' ? 'DNS' : row[1] === 'N' ? 'NC' : row[1]) + '</td>' +
          '<td class="name"><span class="team-bar" style="background:' + F1.teamColour(S, row[3]) + '"></span><span>' + esc(d.first) + ' <b>' + esc(d.last) + '</b><span class="sub">' + esc((S.teamById[row[3]] || {}).name) + '</span></span></td>' +
          '<td class="r">' + (row[4] || 'PL') + (gained && /^\d+$/.test(row[1]) ? '<span class="gap ' + (gained > 0 ? 'pb' : '') + '">' + (gained > 0 ? '+' : '') + gained + '</span>' : '') + '</td>' +
          '<td class="r">' + timeTxt + '</td><td class="r' + (row[9] === 1 ? ' best' : '') + '">' + (bl ? lap(bl[1]) : esc(row[10] || '–')) + '</td><td class="r"><b>' + (row[7] || '') + '</b></td></tr>';
      });
      $('class-note').textContent = 'official · ' + jr.length + ' cars';
    } else if (isQuali && s && s.result.length) {
      var hasQ3 = s.result.some(function (r) { return Array.isArray(r.time) && r.time.length > 2; });
      var labels = SESSION === 'SQ' ? ['SQ1', 'SQ2', 'SQ3'] : ['Q1', 'Q2', 'Q3'];
      var bestPer = [0, 1, 2].map(function (i) {
        var b = null; s.result.forEach(function (r) { var t = Array.isArray(r.time) ? r.time[i] : null; if (t && (!b || t < b)) b = t; }); return b;
      });
      h = '<table class="data-table"><thead><tr><th>Pos</th><th>Driver</th><th class="r">' + labels[0] + '</th><th class="r">' + labels[1] + '</th>' + (hasQ3 ? '<th class="r">' + labels[2] + '</th>' : '') + '<th class="r">Gap</th><th class="r">Laps</th></tr></thead><tbody>';
      s.result.forEach(function (r) {
        var d = drv(s, r.d), times = Array.isArray(r.time) ? r.time : [r.time];
        var bestT = null; times.forEach(function (t) { if (t && (!bestT || t < bestT)) bestT = t; });
        var gap = Array.isArray(r.gap) ? r.gap.filter(function (g) { return g != null; }).pop() : r.gap;
        h += '<tr class="pos-' + r.p + favCls(favNum(s, r.d)) + '"><td>' + (r.p || '–') + '</td><td class="name"><span class="team-bar" style="background:#' + d.col + '"></span><span><b>' + esc(d.c) + '</b> <span class="fn">' + esc(d.n) + '</span><span class="sub">' + esc(d.t) + '</span></span></td>';
        for (var i = 0; i < (hasQ3 ? 3 : 2); i++) {
          var t = times[i];
          h += '<td class="r' + (t && t === bestPer[i] ? ' best' : '') + '">' + (t ? lap(t) : '<span class="muted">–</span>') + '</td>';
        }
        h += '<td class="r muted">' + (r.p === 1 ? '' : (typeof gap === 'number' && gap ? '+' + gap.toFixed(3) : esc(gap || ''))) + (r.st ? ' <span class="status-tag">' + r.st + '</span>' : '') + '</td><td class="r muted">' + (r.laps || '') + '</td></tr>';
      });
      $('class-note').textContent = s.final ? 'OpenF1' : 'provisional';
    } else if (s && s.result.length) {
      var best = sessionBest(s);
      h = '<table class="data-table"><thead><tr><th>Pos</th><th>Driver</th><th class="r">Best</th><th class="r">Gap</th><th class="r">Tyre</th><th class="r">Laps</th></tr></thead><tbody>';
      s.result.forEach(function (r) {
        var d = drv(s, r.d), bl = bestLapOf(s, r.d), t = typeof r.time === 'number' ? r.time : (bl ? bl[1] : null);
        h += '<tr class="pos-' + r.p + favCls(favNum(s, r.d)) + '"><td>' + (r.p || '–') + '</td><td class="name"><span class="team-bar" style="background:#' + d.col + '"></span><span><b>' + esc(d.c) + '</b> <span class="fn">' + esc(d.n) + '</span><span class="sub">' + esc(d.t) + '</span></span></td>' +
          '<td class="r' + (t && t === best ? ' best' : '') + '">' + lap(t) + '</td><td class="r muted">' + (t && best && t !== best ? F1.delta(t - best) : '') + '</td>' +
          '<td class="r">' + (bl ? tyreTag(compoundAt(s, r.d, bl[0])) : '') + '</td><td class="r muted">' + (r.laps || '') + '</td></tr>';
      });
      $('class-note').textContent = s.final ? 'OpenF1' : 'provisional';
    } else if (jr && jr.length && SESSION === 'Q') {
      h = '<table class="data-table"><thead><tr><th>Pos</th><th>Driver</th><th class="r">Q1</th><th class="r">Q2</th><th class="r">Q3</th></tr></thead><tbody>';
      jr.forEach(function (row) {
        var d = S.driverById[row[1]] || { code: row[1], team: row[2] };
        h += '<tr class="pos-' + row[0] + favCls(favId(row[1])) + '"><td>' + row[0] + '</td><td class="name"><span class="team-bar" style="background:' + F1.teamColour(S, row[2]) + '"></span><b>' + esc(d.code) + '</b> ' + esc(d.last || '') + '</td><td class="r">' + esc(row[3] || '–') + '</td><td class="r">' + esc(row[4] || '–') + '</td><td class="r">' + esc(row[5] || '–') + '</td></tr>';
      });
      $('class-note').textContent = 'official';
    } else {
      $('classification').innerHTML = '<div class="empty">Classification not available yet</div>';
      return;
    }
    $('classification').innerHTML = h + '</tbody></table>';
  }

  function renderSectors(s) {
    var rows = [], best = [null, null, null, null, null];
    order(s).forEach(function (n) {
      var ls = validLaps(s, n).concat((s.laps[n] || []).filter(function (l) { return !l[1]; }));
      if (!ls.length) return;
      var b = [null, null, null], sp = null, bl = bestLapOf(s, n);
      ls.forEach(function (l) {
        for (var i = 0; i < 3; i++) if (l[2 + i] && (!b[i] || l[2 + i] < b[i])) b[i] = l[2 + i];
        if (l[5] && (!sp || l[5] > sp)) sp = l[5];
      });
      var ideal = b[0] && b[1] && b[2] ? +(b[0] + b[1] + b[2]).toFixed(3) : null;
      rows.push({ n: n, b: b, ideal: ideal, best: bl ? bl[1] : null, sp: sp });
      for (var i = 0; i < 3; i++) if (b[i] && (!best[i] || b[i] < best[i])) best[i] = b[i];
      if (ideal && (!best[3] || ideal < best[3])) best[3] = ideal;
      if (sp && (!best[4] || sp > best[4])) best[4] = sp;
    });
    rows.sort(function (a, b) { return (a.ideal || 9999) - (b.ideal || 9999); });
    var h = '<table class="data-table"><thead><tr><th>Driver</th><th class="r">S1</th><th class="r">S2</th><th class="r">S3</th><th class="r">Ideal</th><th class="r">Lost</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var d = drv(s, r.n);
      h += '<tr><td class="name"><span class="team-bar" style="height:18px;background:#' + d.col + '"></span><b>' + esc(d.c) + '</b></td>';
      for (var i = 0; i < 3; i++) h += '<td class="r' + (r.b[i] && r.b[i] === best[i] ? ' best' : '') + '">' + (r.b[i] ? r.b[i].toFixed(3) : '–') + '</td>';
      h += '<td class="r' + (r.ideal && r.ideal === best[3] ? ' best' : '') + '">' + lap(r.ideal) + '</td>' +
        '<td class="r muted" title="Best lap − ideal lap">' + (r.ideal && r.best ? '+' + (r.best - r.ideal).toFixed(3) : '') + '</td></tr>';
    });
    $('sectors').innerHTML = rows.length ? h + '</tbody></table>' : '<div class="empty">No sector times</div>';
  }

  function lapIsRepresentative(s, n, l, cutoff) {
    if (!l[1] || l[8]) return false;
    var nextPit = ((s.pits || {})[n] || []).some(function (p) { return p[0] === l[0]; });
    var stintEnd = ((s.stints || {})[n] || []).some(function (st) { return st[2] === l[0] && SESSION !== 'R' && SESSION !== 'S'; });
    if (nextPit || stintEnd) return false;
    return !cutoff || l[1] <= cutoff;
  }

  function renderLapChart(s, isRace) {
    var best = sessionBest(s), cutoff = HIDE_SLOW && best ? best * 1.07 : null;
    var chosen = CHOSEN[SESSION];
    var dash = F1.dashForTeammates(chosen, function (n) { return drv(s, n).t; });
    var maxLap = 0;
    chosen.forEach(function (n) { (s.laps[n] || []).forEach(function (l) { if (l[0] > maxLap) maxLap = l[0]; }); });
    var labels = []; for (var i = 1; i <= maxLap; i++) labels.push(i);
    var datasets = chosen.map(function (n, k) {
      var byLap = {};
      (s.laps[n] || []).forEach(function (l) { if (HIDE_SLOW ? lapIsRepresentative(s, n, l, cutoff) : l[1]) byLap[l[0]] = l[1]; });
      return { label: drv(s, n).c, data: labels.map(function (x) { return byLap[x] || null; }), borderColor: col(s, n), backgroundColor: col(s, n),
        borderDash: dash[k], borderWidth: 1.6, pointRadius: isRace ? 0 : 2.5, pointHoverRadius: 4, spanGaps: isRace, tension: 0.1 };
    });
    F1.chart('chart-laps', {
      type: 'line', data: { labels: labels, datasets: datasets },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'top' }, tooltip: { callbacks: { label: function (c) { return c.dataset.label + '  ' + lap(c.parsed.y); } },
          itemSort: function (a, b) { return a.parsed.y - b.parsed.y; } } },
        scales: { x: { title: { display: true, text: 'Lap' } }, y: { ticks: { callback: function (v) { return lap(v); } } } } }
    });
    var chips = order(s).map(function (n) {
      return '<button class="chip' + (chosen.indexOf(n) >= 0 ? ' on' : '') + '" data-n="' + n + '"><i style="background:' + col(s, n) + '"></i>' + esc(drv(s, n).c) + '</button>';
    }).join('');
    $('lap-chips').innerHTML = chips + '<span class="spacer"></span><button class="chip' + (HIDE_SLOW ? '' : ' on') + '" data-n="__slow">Show slow laps</button>' +
      '<button class="chip" data-n="__clear">Clear</button>';
  }

  function renderPositions(s) {
    var nums = order(s), maxLap = 0;
    nums.forEach(function (n) { (s.laps[n] || []).forEach(function (l) { if (l[0] > maxLap) maxLap = l[0]; }); });
    var labels = ['Grid']; for (var i = 1; i <= maxLap; i++) labels.push(i);
    var grid = {};
    var jr = (S.results[String(EV.round)] || {})[SESSION] || [];
    jr.forEach(function (row) { var d = S.driverById[row[2]]; if (d) grid[d.code] = row[4] || null; });
    var dash = F1.dashForTeammates(nums, function (n) { return drv(s, n).t; });
    F1.chart('chart-pos', {
      type: 'line',
      data: { labels: labels, datasets: nums.map(function (n, k) {
        var byLap = {}; (s.laps[n] || []).forEach(function (l) { if (l[9]) byLap[l[0]] = l[9]; });
        var data = [grid[drv(s, n).c] || null].concat(labels.slice(1).map(function (x) { return byLap[x] || null; }));
        return { label: drv(s, n).c, data: data, borderColor: col(s, n), backgroundColor: col(s, n), borderDash: dash[k],
          borderWidth: 1.6, pointRadius: 0, pointHoverRadius: 3, spanGaps: true, tension: 0 };
      }) },
      options: { maintainAspectRatio: false, interaction: { mode: 'nearest', intersect: false },
        plugins: { legend: { position: 'top' } },
        scales: { y: { reverse: true, min: 1, max: nums.length, ticks: { stepSize: 1 } }, x: { title: { display: true, text: 'Lap' } } } }
    });
  }

  function renderGaps(s) {
    var nums = CHOSEN[SESSION].length ? CHOSEN[SESSION] : order(s).slice(0, 6), maxLap = 0;
    nums.forEach(function (n) { (s.laps[n] || []).forEach(function (l) { if (l[0] > maxLap) maxLap = l[0]; }); });
    var labels = []; for (var i = 1; i <= maxLap; i++) labels.push(i);
    var dash = F1.dashForTeammates(nums, function (n) { return drv(s, n).t; });
    F1.chart('chart-gap', {
      type: 'line',
      data: { labels: labels, datasets: nums.map(function (n, k) {
        var byLap = {}; (s.laps[n] || []).forEach(function (l) { if (l[10] != null) byLap[l[0]] = Math.min(l[10], 60); });
        return { label: drv(s, n).c, data: labels.map(function (x) { return byLap[x] == null ? null : byLap[x]; }), borderColor: col(s, n), backgroundColor: col(s, n),
          borderDash: dash[k], borderWidth: 1.6, pointRadius: 0, pointHoverRadius: 3, tension: 0.1 };
      }) },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { position: 'top' }, tooltip: { itemSort: function (a, b) { return a.parsed.y - b.parsed.y; },
          callbacks: { label: function (c) { return c.dataset.label + '  +' + c.parsed.y.toFixed(1) + ' s'; } } } },
        scales: { y: { reverse: true, beginAtZero: true, title: { display: true, text: 'Seconds' } }, x: { title: { display: true, text: 'Lap (same drivers as the lap-time chart)' } } } }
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
      h += '<div class="strategy-row"><b style="border-left:3px solid #' + d.col + ';padding-left:6px">' + esc(d.c) + '</b><div class="strategy-track">';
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
    var rows = [];
    Object.keys(s.pits || {}).forEach(function (n) { (s.pits[n] || []).forEach(function (p) { if (p[1]) rows.push({ n: n, p: p }); }); });
    rows.sort(function (a, b) { return a.p[1] - b.p[1]; });
    if (!rows.length) { $('pits').innerHTML = '<div class="empty">No pit stops</div>'; return; }
    var h = '<table class="data-table"><thead><tr><th>#</th><th>Driver</th><th class="r">Lap</th><th class="r">Pit lane</th><th class="r">Stationary</th><th>Tyres fitted</th></tr></thead><tbody>';
    rows.forEach(function (r, i) {
      var d = drv(s, r.n), c = compoundAt(s, r.n, r.p[0] + 1);
      h += '<tr><td>' + (i + 1) + '</td><td class="name"><span class="team-bar" style="height:18px;background:#' + d.col + '"></span><b>' + esc(d.c) + '</b><span class="muted">' + esc(d.t) + '</span></td>' +
        '<td class="r">' + r.p[0] + '</td><td class="r' + (i === 0 ? ' best' : '') + '">' + r.p[1].toFixed(1) + ' s</td><td class="r muted">' + (r.p[2] ? r.p[2].toFixed(1) + ' s' : '–') + '</td><td>' + tyreTag(c) + '</td></tr>';
    });
    $('pits').innerHTML = h + '</tbody></table>';
  }

  function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }

  function renderLongRuns(s) {
    var best = sessionBest(s), out = [];
    order(s).forEach(function (n) {
      var top = null;
      (s.stints[n] || []).forEach(function (st) {
        var laps = (s.laps[n] || []).filter(function (l) { return l[0] > st[1] && l[0] < st[2] && lapIsRepresentative(s, n, l, best * 1.12); });
        if (laps.length < 5) return;
        var times = laps.map(function (l) { return l[1]; }), med = median(times);
        times = times.filter(function (t) { return t < med * 1.025; });
        if (times.length < 5) return;
        if (!top || times.length > top.laps) top = { med: median(times), laps: times.length, c: COMPOUND[st[3]] || 'U' };
      });
      if (top) out.push({ n: n, v: top });
    });
    out.sort(function (a, b) { return a.v.med - b.v.med; });
    if (!out.length) { $('chart-longrun').parentNode.innerHTML = '<div class="empty">No long runs in this session</div>'; return; }
    F1.chart('chart-longrun', {
      type: 'bar',
      data: { labels: out.map(function (o) { return drv(s, o.n).c + ' (' + o.v.c + ', ' + o.v.laps + ' laps)'; }),
        datasets: [{ data: out.map(function (o) { return +o.v.med.toFixed(3); }), backgroundColor: out.map(function (o) { return col(s, o.n); }),
          borderColor: out.map(function (o) { return COMPOUND_COL[o.v.c]; }), borderWidth: { right: 4 }, borderSkipped: false, borderRadius: 3 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false },
        tooltip: { callbacks: { label: function (c) { return lap(c.parsed.x) + '  (' + F1.delta(c.parsed.x - out[0].v.med) + ')'; } } } },
        scales: { x: { min: Math.floor(out[0].v.med - 0.5), ticks: { callback: function (v) { return lap(v); } } }, y: { ticks: { autoSkip: false } } } }
    });
  }

  function renderSpeed(s) {
    var rows = order(s).map(function (n) {
      var v = null; (s.laps[n] || []).forEach(function (l) { if (l[5] && (!v || l[5] > v)) v = l[5]; });
      return { n: n, v: v };
    }).filter(function (r) { return r.v; }).sort(function (a, b) { return b.v - a.v; });
    if (!rows.length) return;
    F1.chart('chart-speed', {
      type: 'bar',
      data: { labels: rows.map(function (r) { return drv(s, r.n).c; }),
        datasets: [{ data: rows.map(function (r) { return r.v; }), backgroundColor: rows.map(function (r) { return col(s, r.n); }), borderRadius: 3 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { x: { min: Math.floor((rows[rows.length - 1].v - 5) / 5) * 5 }, y: { ticks: { autoSkip: false } } } }
    });
  }

  function renderWeather(s) {
    var w = s.weather || {};
    if (!w.series || !w.series.length) return;
    F1.chart('chart-weather', {
      type: 'line',
      data: { labels: w.series.map(function (p) { return p[0] + "'"; }), datasets: [
        { label: 'Track', data: w.series.map(function (p) { return p[2]; }), borderColor: '#e67e22', backgroundColor: '#e67e22', pointRadius: 0, borderWidth: 2 },
        { label: 'Air', data: w.series.map(function (p) { return p[1]; }), borderColor: '#3498db', backgroundColor: '#3498db', pointRadius: 0, borderWidth: 2 },
        { label: 'Rain', type: 'bar', data: w.series.map(function (p) { return p[3] ? Math.max.apply(null, w.track || [40]) : null; }), backgroundColor: 'rgba(52,152,219,0.25)', yAxisID: 'y' }
      ] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'top' } },
        scales: { x: { title: { display: true, text: 'Minutes from session start' } } } }
    });
  }

  function renderRc(s) {
    var msgs = (s.rc || []).slice().reverse();
    $('rc').innerHTML = msgs.length ? msgs.map(function (m) {
      var c = FLAG_COL[m[3]] || (m[2] === 'SafetyCar' ? '#f39c12' : null);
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
      var codes = Object.keys(EV.sessions), i = codes.indexOf(SESSION) + (dx < 0 ? 1 : -1);
      if (i < 0 || i >= codes.length) return;
      var b = $('session-bar').querySelector('[data-s="' + codes[i] + '"]');
      if (b) b.click();
    }, { passive: true });
    $('session').addEventListener('click', function (e) {
      var c = e.target.closest('#lap-chips .chip'); if (!c) return;
      var s = sessData(SESSION), n = c.dataset.n, list = CHOSEN[SESSION];
      if (n === '__slow') HIDE_SLOW = !HIDE_SLOW;
      else if (n === '__clear') CHOSEN[SESSION] = [];
      else if (list.indexOf(n) >= 0) list.splice(list.indexOf(n), 1);
      else list.push(n);
      renderLapChart(s, SESSION === 'R' || SESSION === 'S');
      if (SESSION === 'R' || SESSION === 'S') renderGaps(s);
    });
    $('ev-select').addEventListener('change', function () { location.href = '?year=' + YEAR + '&round=' + this.value; });
  }

  function load(first) {
    return Promise.all([F1.loadSeason(YEAR), F1.loadRound(YEAR, ROUND).catch(function () { return null; })]).then(function (res) {
      S = res[0]; R = res[1];
      EV = S.rounds.filter(function (r) { return r.round === ROUND; })[0];
      if (!EV) throw new Error('Round not found');
      if (first) {
        renderHeader();
        var want = qs('session');
        SESSION = want && EV.sessions[want] ? want : defaultSession();
      }
      renderSessionBar();
      renderSession();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    F1.chartDefaults();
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
