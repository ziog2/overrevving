// Overrevving – charts, team-mate battles and commentary of the season pages
// (motogp.html, category.html, f1.html).
//   SeasonCharts.show({ cat, year, riders, calendar, styles, favorites, code })  draws or redraws everything.
//     f1.html also gives: short(name) name in the team-mate battles, teamColour(name), sprintRounds
//     (indexes of the rounds with a sprint, the only ones in the sprint charts) and stamp (time of the
//     data: when it changes, statistics and commentary are read again).
// Riders appear in the charts as code(name): initials and race number ("MM93").
// Riders' charts have a Favorites / Top 5 switch each. Until the visitor uses it: the favourites or,
// without any, the first five of the standings (all riders in Positions Gained).
// The teams' chart switches between the first five teams and all of them.
// Data: the points per round of the standings plus data/season_stats/<year>/<cat>.json
// (build_season_stats.py) and data/commentary/<year>/<cat>.json (build_ai_commentary.py).
// Chart.js is downloaded only when the visitor gets near the charts.
(function () {
  'use strict';
  var TOP = 5;
  var LINE_COLORS = ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6', '#e67e22', '#1abc9c', '#e84393', '#00cec9', '#fdcb6e'];
  var FONT = 'Inter, system-ui, sans-serif';
  var S = null;          // last options of show()
  var stats = null;      // season stats, null until loaded or when missing
  var charts = {};       // id -> { chart, config, title }
  var libPromise = null;
  var near = false;      // the visitor is close to the charts

  // Formula 1: drivers, Grands Prix, and constructors that are the teams
  function isF1() { return S.cat === 'f1'; }
  function term(f1, bikes) { return isF1() ? f1 : bikes; }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shortName(full) {
    if (S.short) return S.short(full);
    var p = String(full).trim().split(' ');
    return p.length < 2 ? full : p[0].charAt(0).toUpperCase() + '. ' + p.slice(1).join(' ');
  }
  // Riders without championship points may be missing from the standings: their number is in the stats
  function code(name) {
    var n = stats && stats.numbers && stats.numbers[name];
    return n ? window.riderCode(name, n) : S.code(name);
  }
  function running(a) { var t = 0; return a.map(function (v) { t += v || 0; return +t.toFixed(1); }); }
  function style(name) { return S.styles[name] || {}; }

  // data/season_stats/<year>/<cat>.json, fetched once per page (also used by js/season_header.js)
  var statsCache = {};
  window.getSeasonStats = function (cat, year) {
    var key = year + '/' + cat;
    if (!statsCache[key]) {
      statsCache[key] = fetch('/data/season_stats/' + key + '.json', { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    }
    return statsCache[key];
  };

  function script(src) {
    return new Promise(function (ok, ko) {
      var s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = ko;
      document.head.appendChild(s);
    });
  }
  var logo = new Image();
  function loadLib() {
    if (!libPromise) {
      logo.src = '/logo.png';
      libPromise = Promise.all([
        script('/js/chart.min.js').then(function () { return script('/js/chart_legend.js'); }),
        logo.decode().catch(function () {})
      ]);
    }
    return libPromise;
  }

  // ---------------- page blocks ----------------
  var PNG = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg><span>PNG</span>';
  var MODES = { favs: 'Favorites (★)', top5: 'Top ' + TOP, all: 'All Riders' };
  function box(id, title, hint, modes) {
    var sw = !modes ? '' : '<div class="chart-switch">' + modes.map(function (m) {
      return '<button type="button" data-mode-of="' + id + '" data-riders="' + m + '">' + (m !== 'all' ? MODES[m] : id === 'teams' ? 'All Teams' : term('All Drivers', MODES.all)) + '</button>';
    }).join('') + '</div>';
    return '<div class="chart-container" data-chart="' + id + '"><div class="chart-header"><div><h3 class="chart-title">' + esc(title) + '</h3>' +
      '<div class="chart-hint">' + esc(hint || '') + '</div></div><div class="chart-tools">' + sw +
      '<button type="button" class="chart-download-btn" data-png="' + id + '" title="Download PNG">' + PNG + '</button></div></div>' +
      '<div class="chart-box"><canvas id="chart-' + id + '"></canvas></div></div>';
  }

  // Line charts of the championship: [id, title]
  function lineCharts() {
    var sprint = S.riders.some(function (r) { return r.sprint_pts > 0; });
    var word = S.cat === 'sbk' ? 'Superpole Races' : (window.siteOffroad(S.cat) || {}).shortRaces || 'Sprint Races';
    var out = [['overall', 'Overall Points Progression']];
    if (sprint && (S.cat === 'motogp' || isF1())) {
      out.push(['sprint', word + ' Points Progression'], ['long', term('Grand Prix', 'Main Races') + ' Points Progression']);
    }
    if (sprint) out.push(['zero_sprint', 'Zero-Point Finishes (' + word + ')']);
    out.push(['zero_long', sprint ? 'Zero-Point Finishes (' + term('Grand Prix', 'Main Races') + ')' : 'Zero-Point Finishes']);
    return out;
  }

  var mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    var lines = lineCharts();
    var unofficial = (window.siteOffroad(S.cat) || {}).makersNote ? ' · unofficial, calculated by Overrevving' : '';
    document.getElementById('season-charts').innerHTML = lines.map(function (c) { return box(c[0], c[1], '', ['favs', 'top5']); }).join('');
    document.getElementById('season-extra').innerHTML = (isF1() ? box('teams', "Constructors' Points Progression", 'Points of both cars, Grand Prix + Sprint', ['top5', 'all'])
      : '<div class="chart-pair">' + box('constructors', "Constructors' Points Progression", 'Best bike of each constructor in every race' + unofficial) +
      box('teams', "Teams' Points Progression", 'Points of all the riders of each team' + unofficial, ['top5', 'all']) + '</div>') +
      '<div class="chart-pair"><div class="panel" id="teammates-panel"><div class="panel-head"><span>Teammate battles</span>' +
      '<span class="count">' + term('Gap: median in qualifying, first driver to the second', 'Races: both riders classified') + '</span></div><div id="teammates"></div></div>' +
      box('gained', 'Positions Gained per Race', (window.siteOffroad(S.cat) || {}).gained || 'Average of grid − finish, classified finishes only', ['favs', 'top5', 'all']) + '</div>';
    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-png]');
      if (b) downloadPNG(b.dataset.png);
      var m = e.target.closest('[data-mode-of]');
      if (m) { picked[m.dataset.modeOf] = m.dataset.riders; draw(); }
    });
    if (!('IntersectionObserver' in window)) { near = true; return; }
    var io = new IntersectionObserver(function (seen) {
      if (!seen.some(function (x) { return x.isIntersecting; })) return;
      near = true;
      io.disconnect();
      draw();
    }, { rootMargin: '600px 0px' });
    io.observe(document.getElementById('season-charts'));
    io.observe(document.getElementById('season-extra'));
  }

  function toggle(id, on) {
    var el = document.querySelector('[data-chart="' + id + '"]');
    if (!el) return;
    el.style.display = on ? '' : 'none';
    pairUp(el);
  }

  // Two panels side by side; when one has no data and is hidden, the other takes the row. Called at
  // every change: a panel hidden while the numbers load must not leave its neighbour on its own.
  function pairUp(el) {
    var p = el.closest('.chart-pair');
    if (p) p.classList.toggle('single', Array.prototype.some.call(p.children, function (x) { return x.style.display === 'none'; }));
  }

  // ---------------- chart configurations ----------------
  function options(extra) {
    return Object.assign({
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: {
        legend: { labels: { color: '#ccc', font: { family: FONT, size: 12 } } },
        tooltip: { backgroundColor: '#1e1e22', titleColor: '#fff', bodyColor: '#ddd', borderColor: '#3a3a42', borderWidth: 1 }
      },
      scales: {
        x: { grid: { color: 'rgba(255,255,255,0.06)' }, ticks: { color: '#999', font: { family: FONT, size: 10 } } },
        y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,0.06)' }, ticks: { color: '#999', font: { family: FONT, size: 11 } } }
      }
    }, extra);
  }
  function roundNames(n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(S.calendar[i] ? S.calendar[i].name : 'Round ' + (i + 1));
    return out;
  }
  function line(label, data, color, dash) {
    var ds = { label: label, data: data, borderColor: color, backgroundColor: color, borderWidth: 3, tension: 0,
      pointRadius: 4, pointHoverRadius: 6, fill: false };
    if (dash) ds.borderDash = dash;
    return ds;
  }

  // Riders of each chart: 'favs', 'top5' or 'all'
  var picked = {};       // chart id -> choice of the visitor
  var hadFavs = false;
  function isFav(name) { return S.favorites.has(S.cat + ':' + name); }
  function mode(id) {
    if (picked[id] && (picked[id] !== 'favs' || hadFavs)) return picked[id];
    if (id === 'teams') return 'top5';
    return hadFavs ? 'favs' : id === 'gained' ? 'all' : 'top5';
  }
  function shownRiders(id) {
    var m = mode(id);
    if (m === 'all') return S.riders;
    if (m === 'favs') return S.riders.filter(function (r) { return isFav(r.name); });
    return S.riders.slice().sort(function (a, b) { return (b.pts || 0) - (a.pts || 0); }).slice(0, TOP);
  }

  function lineConfig(id, riders) {
    var zero = id.indexOf('zero') === 0;
    var rows = riders.map(function (r) {
      if (zero) {
        if (!stats) return null;
        var z = stats[id === 'zero_long' ? 'zeros' : 'zerosSprint'][r.name];
        return z || new Array(stats.rounds).fill(0);
      }
      return (id === 'sprint' ? r.sprint_history : id === 'long' ? r.long_history : r.history) || [];
    });
    var n = Math.max.apply(null, [0].concat(rows.map(function (x) { return x ? x.length : 0; })));
    if (!n) return null;
    var names = roundNames(n);
    if (S.sprintRounds && (id === 'sprint' || id === 'zero_sprint')) {
      var only = S.sprintRounds.filter(function (i) { return i < n; });
      names = only.map(function (i) { return names[i]; });
      rows = rows.map(function (x) { return only.map(function (i) { return (x || [])[i]; }); });
    }
    var opt = options();
    if (zero) opt.scales.y.ticks.precision = 0;
    return { type: 'line', options: opt, data: { labels: names, datasets: riders.map(function (r, i) {
      var st = style(r.name);
      return line(code(r.name), running(rows[i] || []), st.color || LINE_COLORS[i % LINE_COLORS.length], st.borderDash);
    }) } };
  }

  function constructorsConfig() {
    if (!stats || !stats.constructors.length) return null;
    return { type: 'line', options: options(), data: { labels: roundNames(stats.rounds), datasets: stats.constructors.map(function (c) {
      // Honda and Ducati share a red in the tables, Bimota and Kawasaki a green: here they need to be told apart
      var col = { Honda: '#ff9aa2', Bimota: '#d4145a' }[c.name] || (window.siteOffroad(S.cat) && { GASGAS: '#e84393', Husqvarna: '#ffffff' }[c.name]) || window.standingsBrandColour(c.name);
      return line(c.name, c.pts, col);
    }) } };
  }

  // "Pertamina Enduro VR46 Racing Team" -> "Pertamina Enduro VR46": eleven or more names share the legend
  function shortTeam(name) {
    return name.replace(/\b(Racing|Team(?! Asia)|MotoGP|Moto2|Moto3|WorldSBK|Motorrad)\b/g, '').replace(/^[\s-]+|[\s-]+$/g, '').replace(/\s+/g, ' ') || name;
  }
  function teamRows() { return (stats && (isF1() ? stats.constructors : stats.teams)) || []; }
  function teamsConfig() {
    var list = teamRows();
    if (!list.length) return null;
    var used = {};
    return { type: 'line', options: options(), data: { labels: roundNames(stats.rounds), datasets: (mode('teams') === 'all' ? list : list.slice(0, TOP)).map(function (t, i) {
      var col = (S.teamColour ? S.teamColour(t.name) : style(t.rider).color) || LINE_COLORS[i % LINE_COLORS.length];
      var dash = used[col] ? [6, 4] : null; // two teams with the same livery colour
      used[col] = true;
      return line(shortTeam(t.name), t.pts, col, dash);
    }) } };
  }

  function gainedRows() {
    if (!stats) return [];
    if (mode('gained') === 'all') return stats.gained;
    var names = shownRiders('gained').map(function (r) { return r.name; });
    return stats.gained.filter(function (g) { return names.indexOf(g[0]) !== -1; });
  }
  function gainedConfig() {
    if (!stats || !stats.gained.length) return null;
    var rows = gainedRows();
    var opt = options({ indexAxis: 'y' });
    opt.plugins.legend = { display: false };
    opt.scales.y = { grid: { display: false }, ticks: { color: '#ccc', autoSkip: false, font: { family: FONT, size: 10 } } };
    opt.scales.x.title = { display: true, text: 'Positions', color: '#999' };
    return { type: 'bar', options: opt, data: {
      labels: rows.map(function (g) { return code(g[0]); }),
      datasets: [{ label: 'Average positions gained', data: rows.map(function (g) { return g[1]; }), borderRadius: 3,
        backgroundColor: rows.map(function (g) { return style(g[0]).color || '#888'; }) }]
    } };
  }

  var watermark = {
    id: 'watermarkLogo',
    beforeDraw: function (chart) {
      var a = chart.chartArea;
      if (!logo.naturalWidth || !a) return;
      var ctx = chart.ctx, w = 220;
      ctx.save();
      ctx.globalAlpha = 0.09;
      ctx.drawImage(logo, a.left + 12, a.top + 10, w, logo.naturalHeight / logo.naturalWidth * w);
      ctx.restore();
    }
  };

  function put(id, make) {
    var cfg = make();
    toggle(id, Boolean(cfg));
    if (charts[id]) { charts[id].chart.destroy(); delete charts[id]; }
    if (!cfg) return;
    cfg.plugins = [watermark];
    var canvas = document.getElementById('chart-' + id);
    charts[id] = { chart: new window.Chart(canvas, cfg), make: make,
      title: canvas.closest('.chart-container').querySelector('.chart-title').textContent };
  }

  function draw() {
    var favs = S.riders.some(function (r) { return isFav(r.name); });
    if (favs && !hadFavs) picked = picked.teams ? { teams: picked.teams } : {}; // first favourite: every chart moves to the favourites
    hadFavs = favs;
    document.querySelectorAll('[data-mode-of]').forEach(function (b) {
      var on = b.dataset.riders === mode(b.dataset.modeOf);
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on);
      b.disabled = b.dataset.riders === 'favs' && !favs;
      b.title = b.disabled ? 'Tap ★ in the standings to choose your ' + term('drivers', 'riders') : '';
    });
    lineCharts().forEach(function (c) {
      var el = document.querySelector('[data-chart="' + c[0] + '"] .chart-hint');
      var what = c[0].indexOf('zero') === 0 ? (window.siteOffroad(S.cat) || {}).zero || ' · races started and finished without points' : '';
      var top = mode(c[0]) === 'top5';
      if (el) el.textContent = (!top ? term('Favorite drivers', 'Favorite riders') : 'Top ' + TOP + ' of the championship' + (favs ? '' : ' · tap ★ in the standings to choose your ' + term('drivers', 'riders'))) + what;
    });
    if (stats && !teamRows().length) toggle('teams', false);
    if (stats) {
      // Room for every rider of the bar chart
      var gb = document.querySelector('[data-chart="gained"] .chart-box');
      if (gb) gb.style.height = Math.max(300, gainedRows().length * 17 + 60) + 'px';
    }
    if (!near) return;
    loadLib().then(function () {
      lineCharts().forEach(function (c) { put(c[0], function () { return lineConfig(c[0], shownRiders(c[0])); }); });
      if (!isF1()) put('constructors', constructorsConfig);
      put('teams', teamsConfig);
      put('gained', gainedConfig);
    }).catch(function (e) { console.warn('Charts not available:', e); });
  }

  // 1920x1080 picture of a chart, drawn again at that size
  function downloadPNG(id) {
    var c = charts[id];
    if (!c) return;
    var W = 1920, H = 1080, padX = 60, top = 130;
    var out = document.createElement('canvas'), inner = document.createElement('canvas');
    out.width = W; out.height = H;
    inner.width = W - padX * 2; inner.height = H - top - 60;
    var cfg = c.make();
    Object.assign(cfg.options, { responsive: false, devicePixelRatio: 1 });
    if (cfg.options.plugins.legend.labels) cfg.options.plugins.legend.labels.font = { family: FONT, size: 18, weight: '600' };
    cfg.options.scales.x.ticks.font = { family: FONT, size: 15 };
    cfg.options.scales.y.ticks.font = { family: FONT, size: 16 };
    if (cfg.type === 'line') cfg.data.datasets.forEach(function (d) { d.borderWidth = 5; d.pointRadius = 7; });
    cfg.plugins = [watermark];
    var hd = new window.Chart(inner, cfg);
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#2c2c32';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px ' + FONT;
    ctx.fillText(c.title.toUpperCase(), padX, 65);
    ctx.fillStyle = '#888888';
    ctx.font = '600 18px ' + FONT;
    ctx.fillText('OVERREVVING · ' + S.cat.toUpperCase() + ' STANDINGS ' + S.year, padX, 102);
    ctx.drawImage(inner, padX, top);
    hd.destroy();
    var a = document.createElement('a');
    a.download = S.cat + '_' + c.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/_$/, '') + '_1080p.png';
    a.href = out.toDataURL('image/png');
    a.click();
  }

  // ---------------- team-mate battles ----------------
  function renderTeammates() {
    var el = document.getElementById('teammates');
    var list = (stats && stats.teammates) || [];
    var panel = document.getElementById('teammates-panel');
    panel.style.display = list.length ? '' : 'none';
    pairUp(panel);
    var cell = function (p) {
      return '<td class="r"><span class="' + (p[0] > p[1] ? 'pb' : '') + '">' + p[0] + '</span><span class="muted"> – </span><span class="' +
        (p[1] > p[0] ? 'pb' : '') + '">' + p[1] + '</span></td>';
    };
    // F1: median qualifying gap of the first driver to the team-mate
    var gaps = list.some(function (t) { return t.gap != null; });
    var gapCell = function (v) {
      return '<td class="r">' + (v == null ? '<span class="muted">–</span>' : '<span class="' + (v < 0 ? 'pb' : '') + '">' + (v < 0 ? '−' : '+') + Math.abs(v).toFixed(3) + '</span>') + '</td>';
    };
    var short = list.some(function (t) { return t.sprint; }); // Moto2 and Moto3 have no short race
    var words = window.siteOffroad(S.cat);
    var shortHead = S.cat === 'sbk' ? '<th class="r" title="Superpole Race">SPR</th>'
      : words && words.shortHead ? '<th class="r" title="' + words.shortRace + '">' + words.shortHead + '</th>' : '<th class="r">Sprint</th>';
    el.innerHTML = '<table class="data-table' + (gaps ? ' has-gap' : '') + '"><thead><tr><th>Team</th><th class="r">Quali</th>' + (gaps ? '<th class="r" title="Median qualifying gap in seconds: green = the first driver is faster">Gap</th>' : '') + (short ? shortHead : '') + '<th class="r">Race</th><th class="r">Points</th></tr></thead><tbody>' +
      list.map(function (t) {
        return '<tr><td class="name"><span class="team-bar" style="background:' + esc((S.teamColour ? S.teamColour(t.team) : style(t.riders[0]).color) || '#888') + '"></span><span title="' +
          esc(t.riders.join(' vs ')) + '">' + esc(shortName(t.riders[0])) + ' vs ' + esc(shortName(t.riders[1])) +
          '<span class="sub">' + esc(t.team) + '</span></span></td>' + cell(t.quali) + (gaps ? gapCell(t.gap) : '') + (short ? cell(t.sprint || [0, 0]) : '') + cell(t.race) + cell(t.pts) + '</tr>';
      }).join('') + '</tbody></table>';
  }

  // ---------------- AI commentary: the championship, then the favourite riders ----------------
  var comment = null;
  function renderCommentary() {
    var card = document.getElementById('ai-insight-card');
    if (!card) return;
    var ready = Boolean(comment && comment.general && comment.general.text);
    card.style.display = ready ? '' : 'none';
    if (!ready) return;
    card.querySelector('.ai-subtitle').textContent = 'After round ' + comment.general.round;
    var h = '<p>' + esc(comment.general.text) + '</p>';
    S.riders.forEach(function (r) {
      var c = comment.riders[r.name];
      if (!c || !c.text || !S.favorites.has(S.cat + ':' + r.name)) return;
      h += '<p><strong style="color:' + esc(style(r.name).color || '#fff') + '">' + esc(r.name) + '</strong> · ' + esc(c.text) + '</p>';
    });
    h += '<p class="ai-note">Written by an AI model (' + esc(comment.model) + ') from the results on this page.' +
      (h.indexOf('<strong') === -1 ? ' Tap ★ in the standings to read about your ' + term('drivers', 'riders') + '.' : '') + '</p>';
    card.querySelector('.ai-insight-body').innerHTML = h;
  }

  var loaded = '';
  window.SeasonCharts = {
    show: function (opts) {
      S = opts;
      if (!S.riders.length) return;
      mount();
      draw();
      renderCommentary();
      var key = S.year + '/' + S.cat, version = key + (S.stamp || '');
      if (loaded === version) return;
      if (loaded) delete statsCache[key]; // new results while the page is open
      loaded = version;
      window.getSeasonStats(S.cat, S.year).catch(function () { return null; }).then(function (st) {
        stats = st;
        renderTeammates();
        draw();
      });
      fetch('/data/commentary/' + key + '.json', { cache: 'no-cache' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (c) { comment = c; renderCommentary(); })
        .catch(function () {});
    }
  };
})();
