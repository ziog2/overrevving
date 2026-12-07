// Race insights for the MotoGP / Moto2 / Moto3 event pages.
// The numbers are computed by .github/scripts/build_round_files.js and stored in
// each GP file as EVENT_STATS_DATA (the same values go to the database), so this
// file only draws them: the key numbers of the Sprint / Race at the top of the page,
// the Manufacturers table in the Sprint / Race sections, the ± column of the result
// columns and the consistency σ of the density charts.
(function () {
  'use strict';
  var session = null;      // 'race' | 'sprint'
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
  function short(name) {
    var p = String(name || '').trim().split(/\s+/);
    return p.length > 1 ? p[0].charAt(0) + '. ' + p.slice(1).join(' ') : (name || '');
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



  function render(gpShort) {
    var host = document.getElementById('race-insights');
    if (!host) return;
    var all = (typeof EVENT_STATS_DATA !== 'undefined' && EVENT_STATS_DATA && EVENT_STATS_DATA[gpShort]) || null;
    var sessions = ['race', 'sprint'].filter(function (s) { return all && all[s] && all[s].riders && all[s].riders.length; });
    if (!sessions.length) { host.innerHTML = ''; return; }
    if (sessions.indexOf(session) < 0) session = sessions[0];
    var st = all[session];
    var label = session === 'sprint' ? 'Sprint' : (sessions.length > 1 ? 'Main race' : 'Race');
    var toggle = sessions.length > 1 ? '<div class="fp1-toggle-group">' + sessions.map(function (s) {
      return '<button type="button" class="fp1-toggle-btn' + (s === session ? ' active' : '') + '" data-ins-session="' + s + '">' + (s === 'race' ? 'Main race' : 'Sprint') + '</button>';
    }).join('') + '</div>' : '';
    host.innerHTML =
      '<div class="ins-kpi-bar" id="insights-section">' +
      '<div class="ins-kpi-head"><span class="ins-kpi-title">&#x1F3C1; ' + label + ' &middot; key numbers</span>' + toggle + '</div>' +
      kpiHtml(st.kpi || {}) + '</div>';
    host.querySelectorAll('[data-ins-session]').forEach(function (b) {
      b.addEventListener('click', function () { session = b.getAttribute('data-ins-session'); render(gpShort); });
    });
  }

  // +/- column of the Sprint / Race result tables: places gained or lost from the grid.
  function normName(n) { return String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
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
