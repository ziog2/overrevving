// Overrevving – season page header (same model as f1.html): meta line with the
// last update, the time zone and the next round, plus a row of key numbers.
// Used by motogp.html and category.html. Per-round winners come from
// data/grid/<year>/<cat>.json when the championship has it (js/results_grid.js).
(function () {
  'use strict';
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function lastName(n) { var p = String(n || '').trim().split(/\s+/); return p.length > 1 ? p.slice(1).join(' ') : p[0] || '–'; }
  function num(v) { v = parseFloat(v); return isNaN(v) ? 0 : v; }
  function fmt(v) { return +num(v).toFixed(1); }
  var dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
  function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' '); } catch (e) { return 'local time'; } }

  // opts: { cat, year, record (standings_latest.json), calendar (series[cat]), roundWord }
  window.renderSeasonHeader = function (opts) {
    var record = opts.record || {}, cal = opts.calendar || [], cat = opts.cat;
    var riders = (record[cat] || []).slice().sort(function (a, b) { return num(b.pts) - num(a.pts); });
    var cons = (record[cat + '_constructors'] || []).slice().sort(function (a, b) { return num(b.pts) - num(a.pts); });
    var today = new Date().toISOString().slice(0, 10);
    var done = cal.filter(function (e) { return e.date && e.date < today; }).length;
    var next = cal.filter(function (e) { return e.date && e.date >= today; })[0];

    // meta line
    var meta = [];
    var ts = String(record._updated || '').split(' · ')[0];
    if (ts) meta.push('Updated <b>' + esc(ts) + '</b>');
    if (next) meta.push('Next: <b>' + esc(next.name) + '</b> ' + dayFmt.format(new Date(next.date + 'T12:00:00Z')));
    meta.push('Times in ' + esc(tz()));
    var metaEl = document.getElementById('hero-meta');
    if (metaEl) metaEl.innerHTML = meta.map(function (m) { return '<span>' + m + '</span>'; }).join('');

    var word = opts.roundWord || 'Races';
    var tiles = [];
    tiles.push([word, done + ' / ' + cal.length, next ? (cal.length - done) + ' to go' : (cal.length ? 'Season complete' : '')]);
    if (riders[0]) tiles.push(['Leader', lastName(riders[0].name), fmt(riders[0].pts) + ' pts' + (riders[1] ? ' · +' + fmt(num(riders[0].pts) - num(riders[1].pts)) : '')]);
    if (cons[0]) tiles.push(['Constructors', cons[0].name, fmt(cons[0].pts) + ' pts']);
    else if (riders[1]) tiles.push(['Runner-up', lastName(riders[1].name), fmt(riders[1].pts) + ' pts']);

    function draw(extra) {
      var el = document.getElementById('kpis');
      if (!el) return;
      el.innerHTML = tiles.concat(extra).map(function (k) {
        return '<div class="kpi"><div class="kpi-label">' + esc(k[0]) + '</div><div class="kpi-value" title="' + esc(k[1]) + '">' + esc(k[1]) +
          '</div><div class="kpi-sub">' + esc(k[2]) + '</div></div>';
      }).join('');
    }

    var fallback = [['Riders in points', riders.filter(function (r) { return num(r.pts) > 0; }).length, riders.length + ' classified']];
    if (riders[2]) fallback.push(['Podium gap', '+' + fmt(num(riders[0].pts) - num(riders[2].pts)), '1st to 3rd · ' + lastName(riders[2].name) + ' 3rd']);
    draw(fallback);
    if (!window.getResultsGridData) return;
    window.getResultsGridData(cat, opts.year).then(function (g) {
      var wins = {}, podiums = {};
      g.riders.forEach(function (r) {
        r.cells.forEach(function (c) {
          // "5" (MotoGP classes) or "1·4" (SBK race 1 · race 2)
          String(c[0]).split('·').forEach(function (x) {
            var n = parseInt(x, 10);
            if (n === 1) wins[r.name] = (wins[r.name] || 0) + 1;
            if (n >= 1 && n <= 3) podiums[r.name] = (podiums[r.name] || 0) + 1;
          });
        });
      });
      var w = Object.keys(wins).sort(function (a, b) { return wins[b] - wins[a]; });
      var p = Object.keys(podiums).sort(function (a, b) { return podiums[b] - podiums[a]; });
      if (!w.length) return;
      draw([['Different winners', w.length, 'Most wins: ' + lastName(w[0]) + ' (' + wins[w[0]] + ')'],
            ['Most podiums', lastName(p[0]), podiums[p[0]] + ' podiums']]);
    }).catch(function () {});
  };
})();
