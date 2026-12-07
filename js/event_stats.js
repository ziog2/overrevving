// Race insights for the MotoGP / Moto2 / Moto3 event pages.
// The numbers are computed by .github/scripts/build_round_files.js and stored in
// each GP file as EVENT_STATS_DATA (the same values go to the database), so this
// file only draws them: key numbers, classification with grid / best lap / pace,
// top speed chart, manufacturers and team-mates.
(function () {
  'use strict';
  var session = null;      // 'race' | 'sprint'
  var speedChart = null;
  var pending = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function lap(sec) {
    if (sec == null) return '–';
    var m = Math.floor(sec / 60), s = (sec - m * 60).toFixed(3);
    return m + "'" + (s.length < 6 ? '0' : '') + s;
  }
  function delta(v) { return v == null ? '–' : (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(3); }
  function totalSec(t) {
    var p = String(t || '').split(':');
    if (!p.length || p.some(function (x) { return x === '' || isNaN(Number(x)); })) return null;
    return p.reduce(function (a, x) { return a * 60 + Number(x); }, 0);
  }
  function short(name) {
    var p = String(name || '').trim().split(/\s+/);
    return p.length > 1 ? p[0].charAt(0) + '. ' + p.slice(1).join(' ') : (name || '');
  }
  function styleOf(name) {
    var st = (typeof RIDER_STYLES !== 'undefined' && RIDER_STYLES) || {};
    if (st[name]) return st[name];
    if (typeof getFp1RiderStyle === 'function') return getFp1RiderStyle(name);
    return { color: '#888' };
  }
  function isFav(name) { return typeof isRiderFavorite === 'function' && isRiderFavorite(name); }
  function riderCell(r) {
    var st = styleOf(r.rider);
    var bar = st.borderDash ? 'background:repeating-linear-gradient(180deg,' + st.color + ' 0 5px,transparent 5px 8px)' : 'background:' + st.color;
    return '<td class="name"><span class="team-bar" style="' + bar + '"></span><span>' +
      '<span class="ins-rider' + (isFav(r.rider) ? ' fav-name' : '') + '">' + (isFav(r.rider) ? '★ ' : '') + esc(short(r.rider)) + '</span>' +
      (r.team ? '<span class="ins-team">' + esc(r.team) + '</span>' : '') + '</span></td>';
  }
  function statusLabel(r) {
    var s = r.status || '';
    if (s === 'NOTSTARTED') return 'DNS';
    if (s === 'DISQUALIFIED') return 'DSQ';
    if (s === 'OUTSTND' || s === 'NOTFINISHFIRST' || s === 'NOTONRESTARTGRID' || s === 'OUTOFLAPS') return 'DNF';
    return s || '–';
  }

  function kpiHtml(k) {
    var items = [];
    if (k.winner) items.push(['Winner', short(k.winner), k.margin != null ? 'by ' + k.margin.toFixed(3) + 's' : '']);
    if (k.fastestLap) items.push(['Fastest lap', lap(k.fastestLap.sec), short(k.fastestLap.rider) + ' · lap ' + k.fastestLap.lap]);
    if (k.topSpeed) items.push(['Top speed', k.topSpeed.kmh.toFixed(1) + ' km/h', short(k.topSpeed.rider) + ' · lap ' + k.topSpeed.lap]);
    if (k.mostGained) items.push(['Most places gained', '+' + k.mostGained.gained, short(k.mostGained.rider) + ' · P' + k.mostGained.grid + ' → P' + k.mostGained.pos]);
    if (k.laps) items.push(['Laps', k.laps, k.finishers + ' of ' + k.starters + ' finished']);
    var w = String(k.weather || '').match(/^(\w+).*Air:\s*([\d.]+).*Track:\s*([\d.]+)/);
    if (w) items.push(['Air / Track', w[2] + '° / ' + w[3] + '°', w[1]]);
    return '<div class="kpis ins-kpis">' + items.map(function (x) {
      return '<div class="kpi"><div class="kpi-label">' + esc(x[0]) + '</div><div class="kpi-value" title="' + esc(x[1]) + '">' + esc(x[1]) +
        '</div><div class="kpi-sub">' + esc(x[2]) + '</div></div>';
    }).join('') + '</div>';
  }

  function classificationHtml(st) {
    var riders = st.riders.slice().sort(function (a, b) {
      return (a.pos == null) - (b.pos == null) || (a.pos - b.pos) || (b.laps - a.laps);
    });
    var bestLap = Math.min.apply(null, riders.map(function (r) { return r.bestLap || Infinity; }));
    var topSpeed = Math.max.apply(null, riders.map(function (r) { return r.topSpeed || 0; }));
    var bestPace = Math.min.apply(null, riders.map(function (r) { return r.avgPace || Infinity; }));
    var win = riders[0] && riders[0].pos === 1 ? riders[0] : null;
    var winT = win ? totalSec(win.time) : null;
    var rows = riders.map(function (r) {
      var gap;
      if (r.pos == null) gap = '<span class="muted">' + statusLabel(r) + '</span>';
      else if (r === win) gap = esc(r.time);
      else if (win && r.laps < win.laps) gap = '+' + (win.laps - r.laps) + ' lap' + (win.laps - r.laps > 1 ? 's' : '');
      else { var t = totalSec(r.time); gap = (t != null && winT != null && t > winT) ? '+' + (t - winT).toFixed(3) : esc(r.time); }
      var l1 = r.lap1Pos == null ? '–' : 'P' + r.lap1Pos + (r.lap1Gain ? ' <span class="' + (r.lap1Gain > 0 ? 'ins-up' : 'ins-down') + '">' + (r.lap1Gain > 0 ? '+' : '') + r.lap1Gain + '</span>' : '');
      return '<tr class="' + (r.pos && r.pos <= 3 ? 'pos-' + r.pos : '') + '">' +
        '<td class="c">' + (r.pos != null ? r.pos : '–') + '</td>' + riderCell(r) +
        '<td class="c">' + (r.grid != null ? r.grid : '–') + '</td>' +
        '<td class="c">' + l1 + '</td>' +
        '<td class="r' + (r.bestLap === bestLap ? ' best' : '') + '">' + lap(r.bestLap) + (r.bestLapNo ? ' <span class="muted">L' + r.bestLapNo + '</span>' : '') + '</td>' +
        '<td class="r' + (r.topSpeed === topSpeed ? ' best' : '') + '">' + (r.topSpeed ? r.topSpeed.toFixed(1) : '–') + '</td>' +
        '<td class="r' + (r.avgPace === bestPace ? ' best' : '') + '">' + lap(r.avgPace) + '</td>' +
        '<td class="r">' + gap + '</td><td class="r">' + (r.pts ? r.pts : '') + '</td></tr>';
    }).join('');
    return '<div class="ins-scroll"><table class="data-table ins-table"><thead><tr>' +
      '<th class="c">Pos</th><th>Rider</th><th class="c">Grid</th><th class="c">Lap 1</th>' +
      '<th class="r">Best lap</th><th class="r">Top km/h</th><th class="r" title="Average of clean laps: no lap 1, no last lap, nothing slower than 107% of the rider\'s median">Avg pace</th>' +
      '<th class="r">Time / Gap</th><th class="r">Pts</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>';
  }

  function manufacturersHtml(st) {
    var ms = st.manufacturers || [];
    if (ms.length < 2) return '';
    var bestPace = Math.min.apply(null, ms.map(function (m) { return m.avgPace || Infinity; }));
    return '<div class="ins-scroll"><table class="data-table ins-table"><thead><tr><th>Manufacturer</th><th class="c">Riders</th><th class="c">Best</th>' +
      '<th class="r">Pts</th><th class="r" title="Average of the riders\' clean-lap pace (riders with at least half the race distance)">Avg pace</th><th class="r">Gap</th><th class="r">Best lap</th><th class="r">Top km/h</th></tr></thead><tbody>' +
      ms.map(function (m) {
        return '<tr><td><b>' + esc(m.manufacturer) + '</b></td><td class="c">' + m.finishers + '/' + m.riders + '</td>' +
          '<td class="c">' + (m.bestPos != null ? 'P' + m.bestPos : '–') + '</td><td class="r">' + m.points + '</td>' +
          '<td class="r' + (m.avgPace === bestPace ? ' best' : '') + '">' + lap(m.avgPace) + '</td>' +
          '<td class="r">' + (m.avgPace != null && isFinite(bestPace) ? (m.avgPace === bestPace ? '–' : delta(m.avgPace - bestPace)) : '–') + '</td>' +
          '<td class="r">' + lap(m.bestLap) + '</td><td class="r">' + (m.topSpeed ? m.topSpeed.toFixed(1) : '–') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function teammatesHtml(st) {
    var ts = st.teammates || [];
    if (!ts.length) return '';
    function p(v) { return v != null ? 'P' + v : 'DNF'; }
    return '<div class="ins-scroll"><table class="data-table ins-table"><thead><tr><th>Team</th><th>Ahead</th><th>Behind</th>' +
      '<th class="c">Race</th><th class="c">Grid</th><th class="r" title="Average clean-lap pace of the rider behind minus the rider ahead">Pace Δ</th><th class="r">Best lap Δ</th></tr></thead><tbody>' +
      ts.map(function (t) {
        var col = function (v) { return v == null ? '–' : '<span class="' + (v > 0 ? 'ins-down' : 'ins-up') + '">' + delta(v) + '</span>'; };
        return '<tr><td class="muted ins-team-cell" title="' + esc(t.team) + '">' + esc(t.team) + '</td><td>' + (isFav(t.riderA) ? '★ ' : '') + esc(short(t.riderA)) + '</td><td>' + (isFav(t.riderB) ? '★ ' : '') + esc(short(t.riderB)) + '</td>' +
          '<td class="c">' + p(t.posA) + ' · ' + p(t.posB) + '</td><td class="c">' + (t.gridA || '–') + ' · ' + (t.gridB || '–') + '</td>' +
          '<td class="r">' + col(t.paceDelta) + '</td><td class="r">' + col(t.bestLapDelta) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function drawSpeed(st) {
    var cvs = document.getElementById('chart-ins-speed');
    if (speedChart) { speedChart.destroy(); speedChart = null; }
    if (!cvs || typeof Chart === 'undefined') return;
    var rows = st.riders.filter(function (r) { return r.topSpeed; }).sort(function (a, b) { return b.topSpeed - a.topSpeed; });
    var box = cvs.parentNode;
    if (!rows.length) { box.parentNode.style.display = 'none'; return; }
    box.parentNode.style.display = '';
    box.style.height = (rows.length * 18 + 40) + 'px';
    var min = Math.floor((rows[rows.length - 1].topSpeed - 3) / 5) * 5;
    speedChart = new Chart(cvs, {
      type: 'bar',
      data: {
        labels: rows.map(function (r) { return (isFav(r.rider) ? '★ ' : '') + short(r.rider); }),
        datasets: [{ data: rows.map(function (r) { return r.topSpeed; }), backgroundColor: rows.map(function (r) { return styleOf(r.rider).color || '#888'; }), borderRadius: 3 }]
      },
      options: {
        indexAxis: 'y', maintainAspectRatio: false, animation: false,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { var r = rows[c.dataIndex]; return c.parsed.x.toFixed(1) + ' km/h · lap ' + r.topSpeedLap; } } } },
        scales: {
          x: { min: min, ticks: { color: '#888', font: { size: 10 } }, grid: { color: 'rgba(255,255,255,0.05)' } },
          y: { ticks: { color: '#ccc', autoSkip: false, font: { size: 10 } }, grid: { display: false } }
        }
      }
    });
  }

  function render(gpShort) {
    var host = document.getElementById('race-insights');
    if (!host) return;
    var all = (typeof EVENT_STATS_DATA !== 'undefined' && EVENT_STATS_DATA && EVENT_STATS_DATA[gpShort]) || null;
    var sessions = ['race', 'sprint'].filter(function (s) { return all && all[s] && all[s].riders && all[s].riders.length; });
    if (!sessions.length) { host.innerHTML = ''; return; }
    if (sessions.indexOf(session) < 0) session = sessions[0];
    var st = all[session];
    var label = session === 'sprint' ? 'Sprint' : (sessions.length > 1 ? 'Main race' : 'Race');
    var minKey = 'overrevving_insights_minimized';
    var isMin = false; try { isMin = localStorage.getItem(minKey) === '1'; } catch (e) {}
    var toggle = sessions.length > 1 ? '<div class="fp1-toggle-group">' + sessions.map(function (s) {
      return '<button type="button" class="fp1-toggle-btn' + (s === session ? ' active' : '') + '" data-ins-session="' + s + '">' + (s === 'race' ? 'Main race' : 'Sprint') + '</button>';
    }).join('') + '</div>' : '';
    host.innerHTML =
      '<div class="sector-section' + (isMin ? ' minimized' : '') + '" id="insights-section">' +
      '<div class="sector-header"><div><div class="sector-title"><span>&#x1F3C1; ' + label.toUpperCase() + ' INSIGHTS - Key numbers, classification, top speed &amp; team-mates</span></div>' +
      '<div class="sector-subtitle">Average pace uses clean laps only (no lap 1, no last lap, nothing slower than 107% of the rider\'s median) · purple = best</div></div>' +
      '<div class="ins-head-right">' + toggle +
      '<button class="win-btn" id="insights-min-btn" title="Minimize / Expand"><svg width="12" height="12" viewBox="0 0 12 12" fill="none">' +
      (isMin ? '<rect x="2" y="2" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.6" fill="none"/>' : '<path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>') +
      '</svg></button></div></div>' +
      '<div class="ins-body">' + kpiHtml(st.kpi || {}) +
      '<div class="ins-grid">' +
      '<div class="sector-card ins-wide"><div class="sector-card-title"><span>Classification</span><span class="sector-card-badge">Grid · Lap 1 · Best lap · Pace</span></div>' + classificationHtml(st) + '</div>' +
      '<div class="sector-card"><div class="sector-card-title"><span>Top Speed</span><span class="sector-card-badge">km/h · best of the race</span></div><div style="position:relative;width:100%"><canvas id="chart-ins-speed"></canvas></div></div>' +
      '</div>' +
      '<div class="ins-grid ins-grid-2">' +
      ((st.teammates || []).length ? '<div class="sector-card"><div class="sector-card-title"><span>Team-mates</span><span class="sector-card-badge">Head to head</span></div>' + teammatesHtml(st) + '</div>' : '') +
      '</div></div></div>';
    host.querySelectorAll('[data-ins-session]').forEach(function (b) {
      b.addEventListener('click', function () { session = b.getAttribute('data-ins-session'); render(gpShort); });
    });
    var mb = document.getElementById('insights-min-btn');
    if (mb) mb.addEventListener('click', function () {
      var sec = document.getElementById('insights-section');
      var m = sec.classList.toggle('minimized');
      try { localStorage.setItem(minKey, m ? '1' : '0'); } catch (e) {}
      render(gpShort);
    });
    if (!isMin) drawSpeed(st);
  }

  // +/- column of the Sprint / Race result tables: places gained or lost from the grid.
  function normName(n) { return String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  window.buildGridPosMap = function (gridList) {
    var map = {};
    (gridList || []).forEach(function (g, i) {
      if (!g || g.synthetic) return;
      var name = g.rider ? (typeof g.rider === 'string' ? g.rider : (g.rider.full_name || g.name)) : g.name;
      var pos = Number(g.pos || g.position || (i + 1));
      if (name && pos > 0) map[normName(name)] = pos;
    });
    return map;
  };
  window.gridGainCell = function (map, rawName, posNum, isDNF) {
    var g = map && map[normName(rawName)];
    var p = Number(posNum);
    if (isDNF || !g || !(p > 0)) return '<td class="gain-cell"></td>';
    var d = g - p;
    var title = ' title="Grid P' + g + '"';
    if (d > 0) return '<td class="gain-cell ins-up"' + title + '>▲' + d + '</td>';
    if (d < 0) return '<td class="gain-cell ins-down"' + title + '>▼' + (-d) + '</td>';
    return '<td class="gain-cell muted"' + title + '>=</td>';
  };

  // Consistency (σ of the clean laps) computed by build_round_files.js, shown in the
  // "Lap times range & density" charts of the Sprint / Race. Falls back to the laps given.
  window.getRiderConsistency = function (gpShort, sessionKey, rName, laps) {
    var sess = sessionKey === 'SPR' ? 'sprint' : 'race';
    var st = (typeof EVENT_STATS_DATA !== 'undefined' && EVENT_STATS_DATA && EVENT_STATS_DATA[gpShort] && EVENT_STATS_DATA[gpShort][sess]) || null;
    if (st && st.riders) {
      var key = normName(rName);
      for (var i = 0; i < st.riders.length; i++) {
        if (normName(st.riders[i].rider) === key && st.riders[i].paceStd != null) return st.riders[i].paceStd;
      }
    }
    var t = (laps || []).map(function (l) { return l.time; }).filter(function (x) { return x > 0; });
    if (t.length < 2) return null;
    var avg = t.reduce(function (a, b) { return a + b; }, 0) / t.length;
    return Math.sqrt(t.reduce(function (a, b) { return a + (b - avg) * (b - avg); }, 0) / (t.length - 1));
  };

  // Manufacturers comparison inside the Sprint / Race sections (#spr-manufacturers, #rac-manufacturers).
  window.renderManufacturersCard = function (gpShort, sessionKey) {
    var host = document.getElementById(sessionKey === 'SPR' ? 'spr-manufacturers' : 'rac-manufacturers');
    if (!host) return;
    var sess = sessionKey === 'SPR' ? 'sprint' : 'race';
    var st = (typeof EVENT_STATS_DATA !== 'undefined' && EVENT_STATS_DATA && EVENT_STATS_DATA[gpShort] && EVENT_STATS_DATA[gpShort][sess]) || null;
    var html = st ? manufacturersHtml(st) : '';
    host.innerHTML = html ? '<div class="sector-card"><div class="sector-card-title"><span>Manufacturers</span>' +
      '<span class="sector-card-badge">Avg pace · best result · ' + (sess === 'sprint' ? 'Sprint' : 'Race') + '</span></div>' + html + '</div>' : '';
  };

  // Several page functions may ask for a redraw in the same tick: draw once.
  window.renderRaceInsights = function (gpShort) {
    gpShort = gpShort || window.CURRENT_EVENT_SHORT;
    if (!gpShort) return;
    if (pending) return;
    pending = setTimeout(function () { pending = null; render(gpShort); }, 0);
  };
})();
