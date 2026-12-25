// practice.html: how MotoGP riders and manufacturers work in free practice.
// Data: data/practice_methods/motogp/<year>.json (.github/scripts/build_practice_methods.py).
(function () {
  'use strict';
  // Same colours as the constructors' standings (js/standings_tables.js)
  var MAKES = { Aprilia: '#a8b0bd', Ducati: '#d4001a', Honda: '#e2231a', KTM: '#ff6600', Yamaha: '#1d4ed8' };
  var SESSIONS = { fp1: 'FP1', pr: 'Practice', fp2: 'FP2', fp3: 'FP3' };
  // id, label, decimals, unit, tooltip
  var METRICS = [
    ['laps', 'Laps', 1, '', 'Laps per session'],
    ['runs', 'Runs', 1, '', 'Runs per session'],
    ['longest', 'Longest run', 1, '', 'Laps of the longest run of a session'],
    ['pace', 'On race pace', 0, '%', 'Share of the laps in race pace runs; the rest is time attack'],
    ['soft', 'Soft rear', 0, '%', 'Share of the soft rear tyre in the long runs, FP1 left out'],
    ['tested', 'Race tyres tried', 0, '%', 'GPs where the tyres of the race were used before in a long run of practice'],
    ['progress', 'FP1 → grid', 1, '', 'Places gained from FP1 to the starting grid']
  ];
  var data, styles = {}, favs = new Set(), view = 'all';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function signed(v, d) { var t = Math.abs(v).toFixed(d); return Number(t) === 0 ? '=' : (v < 0 ? '−' : '+') + t; }
  function diff(g, id) { return g.values[id] ? g.values[id][0] - g.values[id][1] : null; }

  function rows(g, scale) {
    return METRICS.map(function (m) {
      var d = diff(g, m[0]);
      if (d == null) return '';
      var w = Math.min(50, Math.abs(d) / scale[m[0]] * 50);
      return '<div class="pm-row" title="' + m[4] + (m[0] === 'progress' ? '' : ' · field ' + g.values[m[0]][1].toFixed(m[2]) + m[3]) + '"><span>' + m[1] + '</span>' +
        '<span class="pm-bar"><i style="width:' + w.toFixed(1) + '%;' + (d < 0 ? 'right' : 'left') + ':50%"></i></span>' +
        '<b>' + (m[0] === 'progress' ? signed(g.values.progress[0], 1) : g.values[m[0]][0].toFixed(m[2]) + m[3]) + '</b><span>' + (m[0] === 'progress' ? '' : signed(d, m[2])) + '</span></div>';
    }).join('');
  }
  function table(plan) {
    return '<table class="pm-table"><thead><tr><th>Session</th><th>Laps</th><th>Runs</th><th>Longest</th><th>Race pace</th></tr></thead><tbody>' +
      Object.keys(SESSIONS).filter(function (s) { return plan[s]; }).map(function (s) {
        var v = plan[s];
        return '<tr><td>' + SESSIONS[s] + '</td><td>' + v[0].toFixed(1) + '</td><td>' + v[1].toFixed(1) + '</td><td>' + v[2].toFixed(1) + '</td><td>' + (v[3] == null ? '–' : Math.round(v[3]) + '%') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }
  function card(name, g, scale, colour, sub) {
    return '<div class="pm-card' + (isFav(name) ? ' favorite' : '') + '" style="--c:' + (colour || '#666') + '"><div class="pm-name">' + esc(name) + '<small>' + esc(sub) + '</small></div>' +
      '<p class="pm-text">' + esc(g.text) + '</p>' + rows(g, scale) + '<details class="pm-plan"><summary>Session by session</summary>' + table(g.plan) + '</details></div>';
  }
  // Bars: the widest difference of the group fills its half
  function scales(groups) {
    var out = {};
    METRICS.forEach(function (m) {
      out[m[0]] = Math.max.apply(null, Object.keys(groups).map(function (k) { return Math.abs(diff(groups[k], m[0]) || 0); })) || 1;
    });
    return out;
  }
  function isFav(name) { return favs.has('motogp:' + name) || favs.has(name); }
  function habit(v) { return v == null ? 'too early' : v >= 0.6 ? 'steady' : v >= 0.4 ? 'fairly steady' : 'changes often'; }

  function draw() {
    var names = Object.keys(data.riders), hasFavs = names.some(isFav);
    if (view === 'favs' && !hasFavs) view = 'all';
    var shown = names.filter(function (n) { return view === 'all' || isFav(n); }).sort(function (a, b) {
      // Regular riders first, then replacements and wild cards
      var few = function (n) { return data.riders[n].gps * 2 < data.gps ? 1 : 0; };
      return few(a) - few(b) || a.split(' ').slice(1).join(' ').localeCompare(b.split(' ').slice(1).join(' '));
    });
    var makes = Object.keys(data.makers).sort(), ms = scales(data.makers), rs = scales(data.riders);
    document.getElementById('methods').innerHTML =
      '<div class="pm-panel"><div class="pm-head"><span>The usual weekend</span><span class="count">average of the field</span></div>' + table(data.field) +
      '<p class="pm-note">Bars and numbers below compare each one with the average of the field in the same sessions. Wet sessions are left out. ' +
      '<b>Race pace</b> is the share of laps in long, regular runs; the other laps are time attacks. ' +
      'In 2024-26 none of these habits alone brought better results at the same grid and form.</p></div>' +
      '<div class="pm-panel"><div class="pm-head"><span>Manufacturers</span><span class="count">' + makes.length + ' makes</span></div><div class="pm-grid">' +
      makes.map(function (m) { return card(m, data.makers[m], ms, MAKES[m], data.makers[m].gps + ' GPs'); }).join('') + '</div></div>' +
      '<div class="pm-panel"><div class="pm-head"><span>Riders</span><span class="chart-switch">' + [['all', 'All riders'], ['favs', 'Favorites (★)']].map(function (v) {
        return '<button type="button" data-view="' + v[0] + '" class="' + (v[0] === view ? 'active' : '') + '"' + (v[0] === 'favs' && !hasFavs ? ' disabled title="Pick your riders with ★ in the standings"' : '') + '>' + v[1] + '</button>';
      }).join('') + '</span></div><div class="pm-grid">' + shown.map(function (n) {
        var r = data.riders[n];
        return card(n, r, rs, (styles[n] || {}).color, (r.maker || '') + ' · ' + r.gps + ' GPs');
      }).join('') + '</div></div>' +
      '<div class="pm-panel"><div class="pm-head"><span>Do the habits repeat?</span><span class="count">riders, odd against even GPs</span></div><table class="pm-table"><thead><tr><th>Habit</th><th>Correlation</th><th>Reading</th></tr></thead><tbody>' +
      METRICS.map(function (m) { var v = data.repeat[m[0]]; return '<tr><td>' + m[4] + '</td><td>' + (v == null ? '–' : v.toFixed(2)) + '</td><td>' + habit(v) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-view]');
    if (b && !b.disabled) { view = b.dataset.view; draw(); }
  });

  async function init() {
    var year = await siteSeasonYear();
    var res = await fetch('data/practice_methods/motogp/' + year + '.json', { cache: 'no-cache' }).catch(function () { return null; });
    showSeasonYear(year);
    renderSeasonPicker(document.getElementById('season-picker'), 'motogp', year);
    document.getElementById('back-link').href = 'motogp.html?year=' + year;
    if (!res || !res.ok || !Object.keys((data = await res.json()).field).length) {
      document.getElementById('methods').innerHTML = '<div class="pm-panel"><p class="pm-note">No practice data for ' + esc(year) + ' yet: the page fills up after the first GP.</p></div>';
      return;
    }
    favs = siteLoadFavs(year);
    if (hasMotoGPRiderStyles(year)) styles = getMotoGPRiderStyles(year);
    else await applySeasonRiderStyles(styles, 'motogp', year);
    document.getElementById('hero-meta').innerHTML = '<span><b>' + data.gps + '</b> Grands Prix</span><span><b>' + data.wet + '</b> wet practice sessions left out</span>';
    draw();
  }
  init();
})();
