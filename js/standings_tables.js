// Overrevving – riders', constructors' and teams' standings in the F1 format, shared by the season pages.
// Rider row: pos · colour bar · "First LAST" + team · wins · points + gap to the leader · ★
(function () {
  'use strict';

  var PHONE_ROWS = 15;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) { return +(+v || 0).toFixed(1); }
  function title(w) { return w === w.toUpperCase() && w.length > 1 ? w.charAt(0) + w.slice(1).toLowerCase() : w; }

  // Manufacturer / team colour from the name (motorcycle series)
  var BRANDS = [
    [/ducati|gresini|pertamina|vr46|aruba|barni|motocorsa|go eleven/i, '#d4001a'],
    [/trackhouse/i, '#8ec0e4'],
    [/aprilia/i, '#a8b0bd'], // same as its riders in js/motogp_rider_styles.js
    [/ktm|tech ?3|red bull|intact|leopard/i, '#ff6600'],
    [/honda|lcr/i, '#e2231a'],
    [/yamaha|pramac|gyts|ten kate|gmt94/i, '#1d4ed8'],
    [/bmw|rokit/i, '#3388ff'],
    [/bimota|kawasaki|kryt/i, '#2fbf4a'],
    [/kalex/i, '#8a8a99'],
    [/boscoscuro/i, '#d8c27a'],
    [/forward/i, '#c3c3c3'],
    [/gasgas/i, '#e60012'],
    [/husqvarna/i, '#2f4b8f'],
    [/cfmoto/i, '#1aa7b8'],
    [/triumph/i, '#9aa3ad'],
    [/suzuki/i, '#f1c40f'],
    [/beta/i, '#74b9ff'],
    [/fantic/i, '#00cec9'],
    [/tm moto/i, '#00b0ff']
  ];
  function brandColour(name) {
    for (var i = 0; i < BRANDS.length; i++) if (BRANDS[i][0].test(name || '')) return BRANDS[i][1];
    return '#666';
  }
  window.standingsBrandColour = brandColour;

  // Totals start on the same vertical line; the room of the longest one keeps the gaps aligned too
  function ptsWidth(rows) {
    return ' style="--pts-w:' + Math.max.apply(null, rows.map(function (x) { return String(num(x.pts)).length; })) + 'ch"';
  }
  function gapCell(i, lead, pts) {
    return '<td class="pts-col"><b>' + pts + '</b>' + (i ? '<span class="gap">−' + num(lead - pts) + '</span>' : '') + '</td>';
  }

  // Height of the header and the first n rows, measured: long names take two lines
  function limitRows(box, n, top) {
    var table = box.firstChild, next = table.tBodies[0].rows[n];
    function fit() {
      if (next.offsetParent) box.style.setProperty('--rows-h', Math.ceil(next.getBoundingClientRect().top - table.getBoundingClientRect().top) + 'px');
    }
    fit();
    box.scrollTop = top;
    if (window.ResizeObserver) new ResizeObserver(fit).observe(table);
  }

  // opts: { cat, mode ('overall'|'sprint'|'long'), pts(r, mode), colour(name), wins: { name: n }, onFav: 'fnName',
  //         visible: rows shown on computers, the others with a scrollbar }
  window.renderRiderStandings = function (el, riders, opts) {
    opts = opts || {};
    if (!riders.length) { el.innerHTML = '<div class="empty">No data available</div>'; return; }
    var mode = opts.mode || 'overall';
    var rows = riders.map(function (r) { return { r: r, pts: num(opts.pts ? opts.pts(r, mode) : r.pts) }; });
    rows.sort(function (a, b) { return b.pts - a.pts; });
    var favs;
    favs = window.siteLoadFavs ? window.siteLoadFavs() : new Set(); // favourites of the season shown (js/season.js)
    var wins = opts.wins || {};
    var showWins = mode !== 'sprint';
    var lead = rows[0].pts;
    var h = '<table class="data-table"' + ptsWidth(rows) + '><thead><tr><th>Pos</th><th>Rider</th><th class="r">' + (showWins ? 'Wins' : '') +
      '</th><th class="pts-col">Pts</th><th class="star-col"></th></tr></thead><tbody>';
    rows.forEach(function (x, i) {
      var r = x.r, key = opts.cat + ':' + r.name, fav = favs.has(key);
      var parts = String(r.name).trim().split(' ');
      var first = parts.length > 1 ? parts[0] : '', last = parts.length > 1 ? parts.slice(1).map(title).join(' ') : r.name;
      var team = r.team || r.bike || ''; // off-road riders without a known team: their bike
      var col = (opts.colour && opts.colour(r.name)) || brandColour(team);
      h += '<tr class="pos-' + (i + 1) + (fav ? ' favorite' : '') + '" data-fav="' + esc(key) + '"><td>' + (i + 1) + '</td>' +
        '<td class="name"><span class="team-bar" style="background:' + esc(col) + '"></span><span>' +
        esc(first) + ' <b>' + esc(last) + '</b>' +
        (team ? '<span class="sub">' + esc(team) + '</span>' : '') + '</span></td>' +
        '<td class="r muted">' + (showWins && wins[r.name] ? wins[r.name] : '') + '</td>' + gapCell(i, lead, x.pts) +
        '<td class="star-col"><button class="fav-btn' + (fav ? ' active' : '') + '" onclick="' + (opts.onFav || 'toggleFav') +
        '(\'' + esc(key).replace(/'/g, "\\'") + '\')" title="Favourite rider">★</button></td></tr>';
    });
    // Phones: first 15 (and the favourites), the others behind a button (css .rows-more)
    var more = rows.length > PHONE_ROWS && !el.classList.contains('show-all');
    el.classList.toggle('rows-more', more);
    var old = el.querySelector('.rows-scroll');
    var top = old ? old.scrollTop : 0;
    var scroll = opts.visible && rows.length > opts.visible;
    h += '</tbody></table>';
    el.innerHTML = (scroll ? '<div class="rows-scroll" tabindex="0">' + h + '</div>' : h) + (more ? '<button type="button" class="show-all-btn">Show all ' + rows.length + ' riders</button>' : '');
    if (scroll) limitRows(el.querySelector('.rows-scroll'), opts.visible, top);
    if (more) el.querySelector('.show-all-btn').addEventListener('click', function () {
      el.classList.add('show-all');
      el.classList.remove('rows-more');
      this.remove();
    });
  };

  // Colour of a team = colour of its best rider. Riders' teams may carry one more sponsor than the
  // teams' standings ("Castrol Honda LCR" is in "LCR Honda") or have changed name (other_teams).
  // riders: standings rows in championship order; styles: rider -> { color }
  window.teamRiderColour = function (team, riders, styles) {
    function words(s) { return String(s || '').toLowerCase().match(/[a-z0-9]+/g) || []; }
    function within(a, b) { return a.length > 0 && a.every(function (w) { return b.indexOf(w) !== -1; }); }
    var tw = words(team);
    var tests = [
      function (r) { return r.team === team; },
      function (r) { return within(tw, words(r.team)) || within(words(r.team), tw); },
      function (r) { return Object.keys(r.other_teams || {}).some(function (k) { return r.other_teams[k] === team; }); }
    ];
    for (var i = 0; i < tests.length; i++) {
      var r = riders.filter(function (x) { return (styles[x.name] || {}).color && tests[i](x); })[0];
      if (r) return styles[r.name].color;
    }
    return null;
  };

  // Constructors or teams. opts: { label, wins: { name: n }, colour(name), visible: rows shown on computers }
  window.renderTeamStandings = function (el, rows, opts) {
    opts = opts || {};
    if (!rows.length) { el.innerHTML = '<div class="empty">No data available yet</div>'; return; }
    var wins = opts.wins || {};
    var anyWins = Object.keys(wins).length > 0;
    var lead = num(rows[0].pts);
    var h = '<table class="data-table"' + ptsWidth(rows) + '><thead><tr><th>Pos</th><th>' + esc(opts.label || 'Team') + '</th>' +
      (anyWins ? '<th class="r">Wins</th>' : '') + '<th class="pts-col">Pts</th></tr></thead><tbody>';
    rows.forEach(function (t, i) {
      var name = /^[A-Z0-9 \-]+$/.test(t.name) ? t.name.split(' ').map(title).join(' ').replace(/^Ktm$/, 'KTM').replace(/^Bmw$/, 'BMW').replace(/^Gasgas$/, 'GASGAS').replace(/^Jhl$/, 'JHL') : t.name;
      h += '<tr class="pos-' + (i + 1) + '"><td>' + (i + 1) + '</td><td class="name"><span class="team-bar" style="background:' +
        esc((opts.colour && opts.colour(t.name)) || brandColour(t.name)) + '"></span><span>' + esc(name) + '</span></td>' +
        (anyWins ? '<td class="r muted">' + (wins[t.name] || '') + '</td>' : '') + gapCell(i, lead, num(t.pts)) + '</tr>';
    });
    h += '</tbody></table>';
    var scroll = opts.visible && rows.length > opts.visible;
    var old = el.querySelector('.rows-scroll');
    var top = old ? old.scrollTop : 0;
    el.innerHTML = scroll ? '<div class="rows-scroll" tabindex="0">' + h + '</div>' : h;
    if (scroll) limitRows(el.querySelector('.rows-scroll'), opts.visible, top);
  };

  // Wins of a constructor/team: sum of its riders' wins, matching riders[field] with the table names
  window.aggregateWins = function (riders, wins, field, rows) {
    var out = {};
    rows.forEach(function (t) {
      var tn = String(t.name).toLowerCase();
      riders.forEach(function (r) {
        var v = String(r[field] || '').toLowerCase();
        if (v && wins[r.name] && (v === tn || v.indexOf(tn) >= 0 || tn.indexOf(v) >= 0)) out[t.name] = (out[t.name] || 0) + wins[r.name];
      });
    });
    return out;
  };

  // Main race wins per rider from data/grid/<year>/<cat>.json (SBK cells hold "Race 1·Race 2")
  window.loadStandingsWins = function (cat, year) {
    if (!window.getResultsGridData) return Promise.resolve({});
    return window.getResultsGridData(cat, year).then(function (g) {
      var wins = {};
      if ((g.rounds || []).some(function (r) { return r.winner; })) { // MXGP, MX2, Supercross
        g.rounds.forEach(function (r) { (r.winner || []).forEach(function (n) { wins[n] = (wins[n] || 0) + 1; }); });
        return wins;
      }
      (g.riders || []).forEach(function (rd) {
        (rd.cells || []).forEach(function (c) {
          String(c && c[0] || '').split('·').forEach(function (p) { if (p === '1') wins[rd.name] = (wins[rd.name] || 0) + 1; });
        });
      });
      return wins;
    }).catch(function () { return {}; });
  };
})();
