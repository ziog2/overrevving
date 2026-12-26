// Overrevving – season page header (same model as f1.html): meta line with the
// last update, the time zone and the next round, plus a row of key numbers.
// Used by motogp.html and category.html. Wins, podiums, sprint wins and poles come from
// data/season_stats/<year>/<cat>.json when the championship has it (js/season_charts.js).
(function () {
  'use strict';
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function lastName(n) { var p = String(n || '').trim().split(/\s+/); return p.length > 1 ? p.slice(1).join(' ') : p[0] || '–'; }
  // Same surname twice in the championship (Marquez, Fernandez): "M. Marquez"
  function shortName(n, riders) {
    var last = lastName(n);
    var twins = riders.filter(function (r) { return lastName(r.name) === last; }).length > 1;
    return twins ? String(n).trim().charAt(0) + '. ' + last : last;
  }
  function num(v) { v = parseFloat(v); return isNaN(v) ? 0 : v; }
  function fmt(v) { return +num(v).toFixed(1); }
  var dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
  function tz() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' '); } catch (e) { return 'local time'; } }

  // "APRILIA" -> "Aprilia"; short makes (KTM, BMW) stay in capitals
  function makeName(n) { return n === n.toUpperCase() && n.length > 3 ? n.charAt(0) + n.slice(1).toLowerCase() : n; }

  // opts: { cat, year, record (standings_latest.json), calendar (series[cat]), roundWord }
  window.renderSeasonHeader = function (opts) {
    var record = opts.record || {}, cal = opts.calendar || [], cat = opts.cat;
    var riders = (record[cat] || []).slice().sort(function (a, b) { return num(b.pts) - num(a.pts); });
    var cons = (record[cat + '_constructors'] || []).slice().sort(function (a, b) { return num(b.pts) - num(a.pts); });
    // Supercross races in the American evening, already the day after in UTC
    var oneDay = ((window.siteOffroad && window.siteOffroad(cat)) || {}).oneDay;
    var today = new Date(Date.now() - (oneDay ? 432e5 : 0)).toISOString().slice(0, 10);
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
    var words = (window.siteOffroad && window.siteOffroad(cat)) || {};
    var over = cal.length > 0 && done === cal.length;
    var gap = riders[1] ? ' · +' + fmt(num(riders[0].pts) - num(riders[1].pts)) : '';
    var tiles = [];
    tiles.push([word, done + ' / ' + cal.length, next ? (cal.length - done) + ' to go' : (cal.length ? 'Season complete' : '')]);
    if (riders[0]) tiles.push([over ? 'Champion' : 'Leader', shortName(riders[0].name, riders), fmt(riders[0].pts) + ' pts' + gap]);
    if (cons[0]) tiles.push(['Constructors', makeName(cons[0].name), (words.makers ? words.makers + ' · ' : over ? 'Champion · ' : '') + fmt(cons[0].pts) + ' pts']);
    else if (riders[1]) tiles.push(['Runner-up', shortName(riders[1].name, riders), fmt(riders[1].pts) + ' pts']);

    function draw(extra) {
      var el = document.getElementById('kpis');
      if (!el) return;
      el.innerHTML = tiles.concat(extra).map(function (k) {
        return '<div class="kpi"><div class="kpi-label">' + esc(k[0]) + '</div><div class="kpi-value" title="' + esc(k[1]) + '">' + esc(k[1]) +
          '</div><div class="kpi-sub">' + esc(k[2]) + '</div></div>';
      }).join('');
    }
    // Rider with most (ties: every name that fits, "Acosta, Martin")
    function most(map) {
      var names = Object.keys(map), max = Math.max.apply(null, names.map(function (n) { return map[n]; }));
      return { n: max, who: names.filter(function (n) { return map[n] === max; }).map(function (n) { return shortName(n, riders); }).join(', ') };
    }

    var fallback = [['Riders in points', riders.filter(function (r) { return num(r.pts) > 0; }).length, riders.length + ' classified']];
    if (riders[2]) fallback.push(['Podium gap', '+' + fmt(num(riders[0].pts) - num(riders[2].pts)), '1st to 3rd · ' + lastName(riders[2].name) + ' 3rd']);
    draw(fallback);
    if (!window.getSeasonStats) return;
    window.getSeasonStats(cat, opts.year).then(function (st) {
      if (!Object.keys(st.wins).length) return;
      var w = most(st.wins), p = most(st.podiums);
      var extra = [['Different winners', Object.keys(st.wins).length, 'Most wins: ' + w.who + ' (' + w.n + ')'],
        ['Most podiums', p.who, p.n + ' podiums']];
      var last = Object.keys(st.sprintWins).length ? [cat === 'sbk' ? 'Superpole Race wins' : words.shortRace ? words.shortRace + ' wins' : 'Sprint wins', most(st.sprintWins), 'win']
        : Object.keys(st.poles).length ? [words.poles || 'Most poles', most(st.poles), words.pole || 'pole'] : null;
      if (last) extra.push([last[0], last[1].who, last[1].n + ' ' + last[2] + (last[1].n === 1 ? '' : 's')]);
      draw(extra);
    }).catch(function () {});
  };
})();
