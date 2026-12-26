// forecast.html: report card of the forecasts, MotoGP or ?cat=moto2, moto3, sbk, f1.
// Data: data/forecast_scores/<cat>/<year>.json and all.json (.github/scripts/build_forecast_scores.py).
(function () {
  'use strict';
  var SERIES = { motogp: ['MotoGP', '', 'event.html', 'motogp.html?'], moto2: ['Moto2', '#d35400', 'event_moto2.html', 'category.html?cat=moto2&'],
    moto3: ['Moto3', '#27ae60', 'event_moto3.html', 'category.html?cat=moto3&'], sbk: ['WorldSBK', '#2980b9', 'event_sbk.html', 'category.html?cat=sbk&'],
    f1: ['F1', '', 'f1_event.html', 'f1.html?'] };
  var TARGETS = { sprint: 'Sprint', race: 'Race', race1: 'Race 1', spr: 'Superpole Race', race2: 'Race 2', S: 'Sprint', R: 'Race' };
  // In the order of the weekend
  var SESSIONS = { '': 'Before the weekend', fp1: 'FP1', pr: 'Practice', fp2: 'FP2', spq: 'Sprint Qualifying', fp3: 'FP3', q: 'Qualifying', sprint: 'Sprint',
    sp: 'Superpole', race1: 'Race 1', wup: 'Warm Up', spr: 'Superpole Race', FP1: 'FP1', FP2: 'FP2', FP3: 'FP3', SQ: 'Sprint Qualifying', S: 'Sprint', Q: 'Qualifying' };
  // As in "Season at a glance" (js/f1_season.js); Monza next to Monaco
  var F1_LABELS = { Austria: 'AUT', 'Great Britain': 'GBR', 'United States': 'USA', 'Abu Dhabi': 'ABU', 'Saudi Arabia': 'KSA', 'Las Vegas': 'LVG', Netherlands: 'NED', Monza: 'MZA' };
  var KINDS = { win: 'Victory', podium: 'Podium', top10: 'Top 10' };
  var FIRST_REAL = 2027;                                // earlier forecasts were computed afterwards
  var SHORT_LIST = 10;
  var asked = new URLSearchParams(location.search).get('cat');
  var CAT = SERIES.hasOwnProperty(asked) ? asked : 'motogp', IS_F1 = CAT === 'f1';
  var ONE = IS_F1 ? 'driver' : 'rider', MANY = ONE + 's', GRID = IS_F1 ? 'qualifying' : 'the grid', BASE = IS_F1 ? 'Qualifying' : 'Grid';
  var year, data, all, favs = new Set(), target = 'all', showAll = false;
  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function pct(v) { return Math.round(v * 100) + '%'; }
  function signed(v, d) { var t = Math.abs(v).toFixed(d); return Number(t) === 0 ? '=' : (v < 0 ? '−' : '+') + t; }
  function last(name) { return name.split(' ').slice(1).join(' ') || name; }
  // Surname, with the initial when two in the same race share it (Marquez, Lowes)
  function short(name, r) {
    var twice = r.rows.filter(function (x) { return last(x[0]) === last(name); }).length > 1;
    return (twice ? name[0] + '. ' : '') + last(name);
  }
  function lap(s) { return Math.floor(s / 60) + ':' + (s % 60).toFixed(3).padStart(6, '0'); }
  function day(d) { return d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''; }
  function isFav(name) { return favs.has(CAT + ':' + name) || favs.has(name); }
  function panel(title, note, body, half) {
    return '<div class="pm-panel' + (half ? ' pm-half' : '') + '"><div class="pm-head"><span>' + title + '</span>' + (note ? '<span class="count">' + note + '</span>' : '') + '</div>' + body + '</div>';
  }
  function table(heads, rows) {
    return '<div class="pm-scroll"><table class="pm-table"><thead><tr>' + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  function kinds(totals) { return Object.keys(totals).filter(function (t) { return t !== 'all'; }); }
  function chosen() { return data.races.filter(function (r) { return target === 'all' || r.target === target; }); }
  function title(r) { return esc(r.name) + (kinds(data.totals).length > 1 || TARGETS[r.target] !== 'Race' ? ' · ' + TARGETS[r.target] : ''); }

  // ---------- key numbers
  function kpis() {
    var t = data.totals[target];
    if (!t) { $('kpis').innerHTML = ''; return; }
    var g = t.grid, list = [
      ['Winner right', t.winner + ' of ' + t.races, g ? BASE + ': ' + g.winner + ' of ' + g.races : ''],
      ['Podium ' + MANY + ' right', t.podium + ' of ' + t.races * 3, g ? BASE + ': ' + g.podium + ' of ' + g.races * 3 : ''],
      ['Average error', t.places.toFixed(1) + ' places', g ? BASE + ': ' + g.places.toFixed(1) : ''],
      ['Within 3 places', pct(t.within3), 'of the classified ' + MANY]];
    if (g) list.push(['Better than ' + GRID, g.better + ' of ' + g.races, g.worse + ' worse, ' + (g.races - g.better - g.worse) + ' the same']);
    if (t.pace != null) list.push(['Race pace error', t.pace.toFixed(2) + 's', 'per lap, on average']);
    if (t.rear != null) list.push(['Tyres right', pct(t.front) + ' / ' + pct(t.rear), 'front / rear']);
    $('kpis').innerHTML = list.map(function (k) {
      return '<div class="kpi"><div class="kpi-label">' + k[0] + '</div><div class="kpi-value">' + k[1] + '</div><div class="kpi-sub">' + k[2] + '</div></div>';
    }).join('');
  }

  // ---------- error race by race
  function chart(races) {
    var list = races.filter(function (r) { return r.counts; });
    if (list.length < 2) return '';
    var W = document.documentElement.clientWidth < 600 ? 380 : 1040, H = W < 600 ? 240 : 270, L = 30, R = 12, T = 14, B = 30;
    var top = Math.ceil(Math.max.apply(null, list.map(function (r) { return Math.max(r.places, r.grid ? r.grid.places : 0); }))), slot = (W - L - R) / list.length;
    function x(i) { return L + slot * (i + 0.5); }
    function y(v) { return T + (1 - v / top) * (H - T - B); }
    var svg = '', step = top > 6 ? 2 : 1, avg = data.totals[target].places, every = Math.ceil(36 / slot), shown = -every;
    for (var v = 0; v <= top; v += step) svg += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + v + '</text>';
    svg += '<line class="avg" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(avg) + '" y2="' + y(avg) + '"/>';
    svg += list.map(function (r, i) {
      var s = '', X = x(i).toFixed(1), rad = Math.min(5, Math.max(3.5, slot / 3));
      // One label for each GP, when there is room
      if ((!i || list[i - 1].gp !== r.gp) && i - shown >= every) {
        s += '<text x="' + X + '" y="' + (H - 10) + '" text-anchor="middle">' + esc(IS_F1 ? F1_LABELS[r.name] || r.name.slice(0, 3).toUpperCase() : r.gp) + '</text>';
        shown = i;
      }
      if (r.grid) s += '<line class="link" x1="' + X + '" x2="' + X + '" y1="' + y(r.places) + '" y2="' + y(r.grid.places) + '"/><circle class="grid" cx="' + X + '" cy="' + y(r.grid.places) + '" r="' + (rad - 1) + '"/>';
      return s + '<circle class="mine" cx="' + X + '" cy="' + y(r.places) + '" r="' + rad + '"/>' +
        '<rect class="hit" tabindex="0" role="button" data-race="' + id(r) + '" x="' + (x(i) - slot / 2) + '" y="' + T + '" width="' + slot + '" height="' + (H - T - B) + '" aria-label="' +
        title(r) + ': forecast ' + r.places.toFixed(1) + ' places wrong' + (r.grid ? ', ' + GRID + ' ' + r.grid.places.toFixed(1) : '') + '"/>';
    }).join('');
    return panel('Error race by race', 'average distance in places, lower is better',
      '<div class="fs-tools"><div class="fs-legend"><span><i></i>Forecast</span>' + (list.some(function (r) { return r.grid; }) ? '<span><i class="grid"></i>' + (IS_F1 ? 'Qualifying order' : 'Starting grid') + ' taken as a forecast</span>' : '') +
      '<span>- - Average ' + avg.toFixed(1) + '</span></div></div><div class="fs-plot" id="plot"><svg class="pm-chart" viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="Average error of every race">' + svg + '</svg></div>');
  }
  function id(r) { return r.gp + '-' + r.target; }

  // ---------- what was forecast and what happened
  function podium(r, names, label, hits) {
    return '<span class="fs-top"><span class="fs-label">' + label + '</span>' + names.map(function (n, i) {
      var ok = hits.indexOf(n) !== -1;
      return '<span' + (ok ? ' class="hit"' : '') + '><small>' + (i + 1) + '</small> ' + esc(short(n, r)) + (ok && label === 'Forecast' ? ' ✓' : '') + '</span>';
    }).join('') + '</span>';
  }
  function raceLine(r, open) {
    var mine = r.rows.slice(0, 3).map(function (x) { return x[0]; });
    var real = r.rows.filter(function (x) { return x[2] && x[2] <= 3; }).sort(function (a, b) { return a[2] - b[2]; }).map(function (x) { return x[0]; });
    return '<details class="fs-race" id="' + id(r) + '"' + (open ? ' open' : '') + '><summary><span class="fs-gp"><b>' + title(r) + '</b><small>' + day(r.date) + (r.counts ? '' : ' · wet, not counted') + '</small></span>' +
      podium(r, mine, 'Forecast', real) + podium(r, real, 'Result', mine) +
      '<span class="fs-err"><b>' + r.places.toFixed(1) + '</b><small>places off</small></span></summary><div class="fs-more">' + (open ? details(r) : '') + '</div></details>';
  }
  function details(r) {
    var pace = r.rows.some(function (x) { return x[3]; }), q = 'year=' + year + '&round=' + encodeURIComponent(r.link);
    // Distance among the classified riders, as in the average
    var done = r.rows.filter(function (x) { return x[2]; }), rank = {};
    done.slice().sort(function (a, b) { return a[2] - b[2]; }).forEach(function (x, i) { rank[x[0]] = i + 1; });
    done.forEach(function (x, i) { rank[x[0]] = i + 1 - rank[x[0]]; });
    return '<div class="pm-scroll"><table class="pm-table"><thead><tr><th>Fcst</th><th>' + ONE[0].toUpperCase() + ONE.slice(1) + '</th><th>Result</th><th title="Places better (+) or worse (−) than forecast, among the classified ' + MANY + '">Places</th>' +
      (pace ? '<th>Pace forecast</th><th>Real pace</th>' : '') + '</tr></thead><tbody>' + r.rows.map(function (x) {
        var d = rank[x[0]];
        return '<tr' + (isFav(x[0]) ? ' class="favorite"' : '') + '><td>' + x[1] + '</td><td>' + esc(x[0]) + '</td><td>' + (x[2] ? 'P' + x[2] : '–') + '</td><td>' +
          (d == null ? '–' : '<span class="' + (Math.abs(d) <= 1 ? 'fs-near' : Math.abs(d) > 3 ? 'fs-far' : '') + '">' + signed(d, 0) + '</span>') + '</td>' +
          (pace ? '<td>' + (x[3] ? lap(x[3]) : '–') + '</td><td>' + (x[4] ? lap(x[4]) : '–') + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div><p class="pm-note">Last forecast before the start, after ' + (SESSIONS[r.after] || r.after) + '. <b>' + pct(r.within3) + '</b> within 3 places' +
      (r.grid ? '; ' + GRID + ' taken as a forecast was <b>' + r.grid.places.toFixed(1) + '</b> places off' : '') + '. – is not classified. ' +
      '<a href="' + SERIES[CAT][2] + '?' + q + '&session=' + (IS_F1 ? 'FORECAST' : 'forecast') + '">All the forecasts of this weekend</a></p>';
  }
  function raceList(races) {
    var list = races.slice().reverse(), shown = showAll ? list : list.slice(0, SHORT_LIST);
    return panel('Forecast and result', 'latest first · tap a race for every ' + ONE, '<div class="fs-heads"><span>Race</span><span>Forecast podium</span><span>Real podium</span><span>Average error</span><span></span></div>' +
      shown.map(function (r, i) { return raceLine(r, i === 0); }).join('') +
      (list.length > SHORT_LIST ? '<button type="button" class="fs-all" data-all>' + (showAll ? 'Show the latest ' + SHORT_LIST : 'Show all ' + list.length + ' races') + '</button>' : ''));
  }

  // ---------- when, how sure, who
  function stages() {
    var ts = kinds(data.totals).filter(function (t) { return target === 'all' || t === target; }), order = [];
    ts.forEach(function (t) { data.totals[t].stages.forEach(function (s) { if (order.indexOf(s[0]) === -1) order.push(s[0]); }); });
    var weekend = Object.keys(SESSIONS);
    order.sort(function (a, b) { return weekend.indexOf(a) - weekend.indexOf(b); });
    return panel('How it improves over the weekend', 'average error, places', table(['Forecast after'].concat(ts.map(function (t) { return TARGETS[t]; })), order.map(function (s) {
      return ['<b>' + SESSIONS[s] + '</b>'].concat(ts.map(function (t) {
        var v = data.totals[t].stages.filter(function (x) { return x[0] === s; })[0];
        return v ? '<span title="' + v[1] + ' races">' + v[2].toFixed(1) + '</span>' : '';
      }));
    })) + '<p class="pm-note">Some sessions were not held or were cancelled in some weekends, so the lines do not always cover the same races.</p>', true);
  }
  function chances() {
    var src = all || data, seasons = all ? Object.keys(all.seasons) : [String(year)];
    return panel('Do the chances hold?', (seasons.length > 1 ? seasons[0] + '-' + seasons[seasons.length - 1].slice(2) + ' · ' : '') + 'all races', table(['Chance given', MANY[0].toUpperCase() + MANY.slice(1), 'Average given', 'Came true'], Object.keys(KINDS).reduce(function (out, k) {
      return out.concat(src.chances[k].map(function (c) { return ['<b>' + KINDS[k] + '</b> ' + c[0] + '–' + c[1] + '%', c[2], pct(c[3]), '<b>' + pct(c[4] / c[2]) + '</b>']; }));
    }, [])) + '<p class="pm-note">With good chances the last two columns are close. If more came true than was given, the forecast was too cautious. Lines with few ' + MANY + ' say little.</p>', true);
  }
  function riders() {
    var most = Math.max.apply(null, data.riders.map(function (r) { return r.races; }).concat(0)), list = data.riders.filter(function (r) { return r.races * 2 >= most; });
    if (list.length < 6) return '';
    return panel('Who beats the forecast', 'all the races of ' + year, table([ONE[0].toUpperCase() + ONE.slice(1), 'Races', 'Against the forecast', 'Average distance'], list.map(function (r) {
      return ['<b' + (isFav(r.name) ? ' style="color:var(--gold)"' : '') + '>' + esc(r.name) + '</b>', r.races, signed(r.better, 1), r.distance.toFixed(1)];
    })) + '<p class="pm-note"><b>Against the forecast</b>: places better (+) or worse (−) than forecast, on average. <b>Average distance</b>: a low number is a ' + ONE + ' who is easy to forecast. Only who was classified in at least half of the races.</p>');
  }
  function seasons() {
    if (!all) return '';
    var ys = Object.keys(all.seasons).sort().reverse(), t = data && data.totals[target] ? target : 'all';
    var rows = ys.filter(function (y) { return all.seasons[y][t]; }).map(function (y) {
      var v = all.seasons[y][t], g = v.grid;
      return ['<b>' + y + '</b>', v.races, v.winner + '/' + v.races, pct(v.podium / v.races / 3), v.places.toFixed(2), g ? g.places.toFixed(2) : '–'];
    });
    return panel('Season by season', t === 'all' ? 'all races' : TARGETS[t], table(['Season', 'Races', 'Winner right', 'Podium right', 'Average error', IS_F1 ? 'Qualifying order' : 'Grid'], rows) +
      '<p class="pm-note"><b>Average error</b> and <b>' + (IS_F1 ? 'Qualifying order' : 'Grid') + '</b> are in places: the forecast is useful when its number is the lower one.</p>', true);
  }
  function method() {
    return panel('How to read it', '', '<p class="pm-note">The mark is given to the last forecast before the start. <b>Error</b>: how many places each ' + ONE + ' finished from the forecast one, on average, counting only who was classified. ' +
      'As a comparison, the same mark is given to ' + GRID + ' taken as a forecast. The forecasts are for a dry race: wet races are listed but not counted.</p>' +
      (Number(year) < FIRST_REAL ? '<p class="pm-note"><b>These forecasts were computed afterwards</b>, in December 2026. Each one only uses what was known before that race, but the method was chosen by looking at these same seasons, so the marks may be a little generous. ' +
        'From ' + FIRST_REAL + ' the forecasts are published during the weekend.</p>' : ''), true);
  }

  function draw() {
    if (!data || !data.races.length) {
      $('kpis').innerHTML = '';
      $('scores').innerHTML = '<div class="pm-panel"><p class="pm-note">No race to mark in ' + esc(year) + ' yet: the page fills up after the first one.</p></div>' + seasons();
      return;
    }
    var ts = kinds(data.totals), races = chosen();
    kpis();
    $('scores').innerHTML = (ts.length > 1 ? '<div class="toggle-bar pm-tabs" role="group" aria-label="Races">' + ['all'].concat(ts).map(function (t) {
      return '<button type="button" class="toggle-btn' + (t === target ? ' active' : '') + '" data-target="' + t + '">' + (t === 'all' ? 'All races' : TARGETS[t]) + '</button>';
    }).join('') + '</div>' : '') + '<div class="fs-main">' + raceList(races) +
      (data.totals[target] ? '<div class="fs-pair">' + chart(races) + stages() + seasons() + riders() + '</div>' : '') + '</div><div class="fs-pair">' + (data.totals[target] ? chances() : '') + method() + '</div>';
  }

  function openRace(key) {
    if (!$(key)) { showAll = true; draw(); }
    var el = $(key);
    if (!el) return;
    el.open = true;
    el.scrollIntoView({ behavior: 'smooth' });
  }
  function tip(rect) {
    var plot = $('plot'), old = plot && plot.querySelector('.fs-tip');
    if (old) old.remove();
    if (!rect) return;
    var r = data.races.filter(function (x) { return id(x) === rect.dataset.race; })[0], el = document.createElement('div');
    el.className = 'fs-tip';
    el.innerHTML = '<b>' + title(r) + '</b><br>Forecast: ' + r.places.toFixed(1) + ' places off' + (r.grid ? '<br>' + (IS_F1 ? 'Qualifying order' : 'Grid') + ': ' + r.grid.places.toFixed(1) : '') +
      '<br>Podium: ' + r.podium + ' of 3' + (r.winner ? ', winner right' : '');
    plot.appendChild(el);
    var a = rect.getBoundingClientRect(), b = plot.getBoundingClientRect(), x = a.left - b.left + a.width + 6;
    if (x + el.offsetWidth > b.width) x = a.left - b.left - el.offsetWidth - 6;
    el.style.left = Math.max(0, x) + 'px';
    el.style.top = '14px';
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-target], [data-all], [data-race]');
    if (!b) return;
    if (b.dataset.race) { openRace(b.dataset.race); return; }
    if (b.dataset.target) { target = b.dataset.target; showAll = false; } else showAll = !showAll;
    draw();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.race) openRace(e.target.dataset.race);
  });
  ['pointerover', 'focusin'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { if ($('plot')) tip(e.target.closest && e.target.closest('.hit[data-race]')); });
  });
  // The full table of a race is written when it is opened
  document.addEventListener('toggle', function (e) {
    if (!e.target.open || !e.target.classList.contains('fs-race')) return;
    var box = e.target.querySelector('.fs-more');
    if (!box.innerHTML) box.innerHTML = details(data.races.filter(function (r) { return id(r) === e.target.id; })[0]);
  }, true);

  function read(path) {
    return fetch(path, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  function load() {
    return Promise.all([read('data/forecast_scores/' + CAT + '/' + year + '.json'), read('data/forecast_scores/' + CAT + '/all.json')]);
  }
  async function init() {
    var s = SERIES[CAT];
    year = await siteSeasonYear(CAT === 'motogp' ? undefined : CAT);
    if (s[1]) document.documentElement.style.setProperty('--series', s[1]);
    $('series').innerHTML = Object.keys(SERIES).map(function (c) {
      return '<a class="toggle-btn' + (c === CAT ? ' active' : '') + '"' + (c === CAT ? ' aria-current="page"' : '') + ' href="forecast.html?' + (c === 'motogp' ? '' : 'cat=' + c + '&') + 'year=' + year + '">' + SERIES[c][0] + '</a>';
    }).join('');
    $('back-link').textContent = '← ' + s[0] + ' season';
    $('back-link').href = s[3] + 'year=' + year;
    document.querySelector('[data-series]').textContent = s[0];
    if (CAT !== 'motogp') SEO.update({ title: s[0] + ' ' + year + ': forecasts against results · Overrevving',
      description: 'Race forecasts of ' + s[0] + ' ' + year + ' against the real results: winners and podiums right, average error in places, race by race.' });
    showSeasonYear(year);
    renderSeasonPicker($('season-picker'), CAT, year);
    favs = siteLoadFavs(year);
    var docs = await load();
    data = docs[0];
    all = docs[1];
    if (data) {
      var n = data.races.filter(function (r) { return r.counts; }).length;
      $('hero-meta').innerHTML = '<span><b>' + n + '</b> dry races marked</span>' + (data.races.length > n ? '<span><b>' + (data.races.length - n) + '</b> wet, not counted</span>' : '');
    }
    draw();
  }
  init();
})();
