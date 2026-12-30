// practice.html: how riders and manufacturers work in practice and in the race, MotoGP or ?cat=moto2, moto3, sbk.
// f1_habits.html (body data-cat="f1"): how F1 drivers and teams race, without the practice section.
// Data: data/practice_methods/<cat>/<year>.json (.github/scripts/build_practice_methods.py),
// data/race_habits/<cat>/<year>.json and all.json (.github/scripts/build_race_habits.py),
// data/race_habits/f1/ (.github/scripts/build_f1_habits.py).
(function () {
  'use strict';
  // Same colours as the constructors' standings (js/standings_tables.js)
  var MAKES = { Aprilia: '#a8b0bd', Ducati: '#d4001a', Honda: '#e2231a', KTM: '#ff6600', Yamaha: '#1d4ed8',
    BMW: '#3388ff', Bimota: '#2fbf4a', Kawasaki: '#2fbf4a', Kalex: '#8a8a99', Boscoscuro: '#d8c27a', Forward: '#c3c3c3',
    GASGAS: '#e60012', Husqvarna: '#2f4b8f', CFMOTO: '#1aa7b8', Triumph: '#9aa3ad' };
  var SESSIONS = { fp1: 'FP1', pr: 'Practice', fp2: 'FP2', fp3: 'FP3' };
  // id: [label, decimals, unit, meaning, 1 = shown with its sign (0 = average), riders with more..., riders with less...]
  var PRACTICE = {
    laps: ['Laps', 1, '', 'Laps per practice session', 0, 'ride more in practice', 'ride less in practice'],
    runs: ['Runs', 1, '', 'Runs per practice session', 0, 'do more runs in practice', 'do fewer runs in practice'],
    longest: ['Longest run', 1, '', 'Laps of the longest run of a practice session', 0, 'do longer runs in practice', 'do shorter runs in practice'],
    pace: ['On race pace', 0, '%', 'Share of the practice laps in race pace runs; the rest is time attack', 0, 'work more on race pace', 'work more on the fast lap'],
    soft: ['Soft rear', 0, '%', 'Share of the soft rear tyre in the long runs, FP1 left out', 0, 'use the soft rear more in the long runs', 'use the soft rear less in the long runs'],
    tested: ['Race tyres tried', 0, '%', 'GPs where the tyres of the race were used before in a long run of practice', 0, 'try the race tyres more often in practice', 'try the race tyres less often in practice'],
    progress: ['FP1 → grid', 1, '', 'Places gained from FP1 to the starting grid', 1, 'move up from FP1 to the grid', 'move down from FP1 to the grid']
  };
  var RACE = {
    start: ['Start', 1, '', 'Places gained on lap 1, beyond what grid and pace explain', 1, 'gain places at the start', 'lose places at the start'],
    passing: ['Passing', 0, '%', 'Laps started less than 0.5s behind a rider that end ahead of that rider', 0, 'pass more easily', 'pass less easily'],
    passed: ['Passed by others', 0, '%', 'Laps started less than 0.5s ahead of a rider that end behind that rider', 0, 'are passed more often', 'are harder to pass'],
    comeback: ['After lap 1', 1, '', 'Places gained after lap 1, beyond what the place on lap 1 and pace explain', 1, 'move up after lap 1', 'drop back after lap 1'],
    race_quali: ['Race vs quali', 2, '%', 'Race pace compared with qualifying, % of the lap: + is stronger in the race', 1, 'are stronger in the race than in qualifying', 'are stronger in qualifying than in the race'],
    late: ['Final laps', 2, '%', 'Pace of the last quarter compared with the others, % of the lap: + drops less', 1, 'keep the pace at the end', 'drop at the end'],
    steady: ['Lap variation', 2, 's', 'Usual distance of a lap from the average one', 0, 'have less regular laps', 'have more regular laps'],
    traffic: ['In traffic', 0, '%', 'Laps started less than 0.8s behind another rider', 0, 'ride more in traffic', 'ride less in traffic'],
    speed: ['Top speed, km/h', 1, '', 'Best top speed of the race compared with the average', 1, 'have a higher top speed', 'have a lower top speed'],
    out: ['Not finished', 0, '%', 'Sprints and races not finished', 0, 'retire more often', 'retire less often']
  };
  // Only in the chart and in the links
  var RESULT = {
    pace: ['Race pace gap', 2, '%', 'Gap to the average race pace, % of the lap: − is faster', 1, 'are slower in the race', 'are faster in the race'],
    finish: ['Average finish', 1, '', 'Average finishing place', 0, 'finish further back', 'finish further forward']
  };
  var LABELS = { motogp: 'MotoGP', moto2: 'Moto2', moto3: 'Moto3', sbk: 'WorldSBK' }, COLOURS = { moto2: '#d35400', moto3: '#27ae60', sbk: '#2980b9' };      // as in category.html
  var asked = new URLSearchParams(location.search).get('cat');
  var CAT = document.body.dataset.cat || (LABELS.hasOwnProperty(asked) ? asked : 'motogp'), IS_F1 = CAT === 'f1', IS_GP = CAT === 'motogp';
  var WORD = IS_F1 ? { one: 'driver', many: 'drivers', makers: 'Teams', makes: 'teams' } : { one: 'rider', many: 'riders', makers: 'Manufacturers', makes: 'makes' };
  var CLOSE = IS_F1 ? '1s' : '0.5s', AHEAD = IS_F1 ? 'car' : 'rider';
  if (IS_F1) {
    PRACTICE = {};
    RACE.passing[3] = 'Laps started less than 1s behind a car that end ahead of that car';
    RACE.passed[3] = 'Laps started less than 1s ahead of a car that end behind that car';
    RACE.late[3] = 'Pace of the last third compared with the others, % of the lap: + drops less';
    RACE.late[0] = 'Last third';
    RACE.steady[3] = 'Usual distance of a clean lap from the average one';
    RACE.traffic[3] = 'Laps started less than 1.5s behind another car';
    RACE.traffic[5] = 'drive more in traffic';
    RACE.traffic[6] = 'drive less in traffic';
    RACE.stop = ['Pit stop', 2, 's', 'Seconds stationary at the pit stops of the team; slow stops count as 6', 0, 'have slower pit stops', 'have quicker pit stops'];
  }
  if (!IS_F1 && !IS_GP) {                               // tyres are published only in MotoGP
    delete PRACTICE.soft;
    delete PRACTICE.tested;
    if (CAT === 'sbk') RACE.out[3] = 'Races not finished, Superpole Race included';
    else RACE.out[3] = 'Races not finished';
  }
  var VIEWS = IS_F1 ? { race: 'In the race', links: 'Two stats together' } : { practice: 'In practice', race: 'In the race', links: 'Two stats together' };
  var RACES = CAT === 'sbk' ? [['race1', 'Race 1'], ['spr', 'SP Race'], ['race2', 'Race 2']] : IS_F1 || IS_GP ? [['sprint', 'Sprint'], ['race', 'Race']] : [['race', 'Race']];
  var ALL_RACES = IS_F1 || IS_GP ? 'Sprints and races' : 'races';
  var data, race, all, year, styles = {}, favs = new Set(), who = 'all', tab = IS_F1 ? 'race' : 'practice', axes = ['start', 'finish'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  // Practice habits start with p_ in the links and in the chart
  function def(id) { return id.slice(0, 2) === 'p_' ? PRACTICE[id.slice(2)] : RACE[id] || RESULT[id]; }
  function signed(v, d) { var t = Math.abs(v).toFixed(d); return Number(t) === 0 ? '=' : (v < 0 ? '−' : '+') + t; }
  function show(m, v) { var t = m[4] ? signed(v, m[1]) : v.toFixed(m[1]); return t === '=' ? t : t + m[2]; }
  function pct(a, n) { return n ? Math.round(100 * a / n) + '%' : '–'; }
  function diff(g, id) { return g.values[id] ? g.values[id][0] - g.values[id][1] : null; }
  function isFav(name) { return favs.has(CAT + ':' + name) || favs.has(name); }
  function panel(title, note, body, half) { return '<div class="pm-panel' + (half ? ' pm-half' : '') + '"><div class="pm-head"><span>' + title + '</span>' + (note ? '<span class="count">' + note + '</span>' : '') + '</div>' + body + '</div>'; }
  function table(heads, rows) {
    return '<div class="pm-scroll"><table class="pm-table"><thead><tr>' + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }

  // ---------- cards of riders and manufacturers
  function rows(g, metrics, scale) {
    return Object.keys(metrics).map(function (id) {
      var m = metrics[id], d = diff(g, id);
      if (d == null) return '';
      var w = Math.min(50, Math.abs(d) / scale[id] * 50);
      return '<div class="pm-row" title="' + m[3] + (m[4] ? '' : ' · field ' + g.values[id][1].toFixed(m[1]) + m[2]) + '"><span>' + m[0] + '</span>' +
        '<span class="pm-bar"><i style="width:' + w.toFixed(1) + '%;' + (d < 0 ? 'right' : 'left') + ':50%"></i></span>' +
        '<b>' + show(m, g.values[id][0]) + '</b><span>' + (m[4] ? '' : signed(d, m[1])) + '</span></div>';
    }).join('');
  }
  function plan(p) {
    return table(['Session', 'Laps', 'Runs', 'Longest', 'Race pace'], Object.keys(SESSIONS).filter(function (s) { return p[s]; }).map(function (s) {
      var v = p[s];
      return [SESSIONS[s], v[0].toFixed(1), v[1].toFixed(1), v[2].toFixed(1), v[3] == null ? '–' : Math.round(v[3]) + '%'];
    }));
  }
  function card(name, g, metrics, scale, colour, sub) {
    return '<div class="pm-card' + (isFav(name) ? ' favorite' : '') + '" style="--c:' + (colour || '#666') + '"><div class="pm-name">' + esc(name) + '<small>' + esc(sub) + '</small></div>' +
      '<p class="pm-text">' + esc(g.text) + '</p>' + rows(g, metrics, scale) +
      (g.plan ? '<details class="pm-plan"><summary>Session by session</summary>' + plan(g.plan) + '</details>' : '') + '</div>';
  }
  // Bars: the widest difference of the group fills its half
  function scales(groups, metrics) {
    var out = {};
    Object.keys(metrics).forEach(function (id) {
      out[id] = Math.max.apply(null, Object.keys(groups).map(function (k) { return Math.abs(diff(groups[k], id) || 0); })) || 1;
    });
    return out;
  }
  function teamColour(name) {
    var c = race.colours[name] || [], by = {};
    by[c[0]] = { col: c[1] };
    return F1.teamColour({ teamById: by }, c[0]);
  }
  // How to read the lines of the cards, on two lines of a real card: the regular rider most above the average
  function guide(doc, metrics, count, unit) {
    var a = unit === 'gps' ? 'pace' : 'out', b = unit === 'gps' ? 'progress' : 'start', m = metrics[a], n = metrics[b];
    var name = Object.keys(doc.riders).filter(function (k) {
      var g = doc.riders[k], v = g.values[a];
      return g[unit] * 2 >= count && v && g.values[b] && show(n, g.values[b][0]) !== '=' && Math.round(v[0]) - Math.round(v[1]) === Math.round(v[0] - v[1]);
    }).sort(function (x, y) { return diff(doc.riders[y], a) - diff(doc.riders[x], a); })[0];
    if (!name) return '';
    var g = doc.riders[name], v = g.values[a], w = g.values[b][0], places = Math.abs(w).toFixed(n[1]), two = {};
    two[a] = m;
    two[b] = n;
    var single = Object.keys(metrics).filter(function (id) { return metrics[id][4]; }).map(function (id) { return metrics[id][0].replace(/,.*/, ''); });
    return panel('How to read the cards', 'example: ' + esc(name) + ', ' + year, '<div class="pm-example">' + rows(g, two, scales(doc.riders, two)) + '</div>' + legend([
      ['Number in bold', 'The value of the ' + WORD.one + ' or ' + (IS_F1 ? 'team' : 'make') + ': ' + show(m, v[0]) + ' ' + (unit === 'gps' ? 'of the practice laps of ' + esc(name) + ' are in race pace runs.' : 'of the dry ' + ALL_RACES + ' of ' + esc(name) + ' were not finished.')],
      ['Last number', 'The difference from the average of the field: ' + show(m, v[0]) + ' against ' + show(m, v[1]) + ' makes ' + signed(diff(g, a), m[1]) + ' points. An = means like the average.'],
      ['Bar', 'The same difference as a drawing: to the right above the average, to the left below. Right means more, not better' + (unit === 'gps' ? '.' : ': in ' + m[0] + ' it is more retirements.')],
      [single.length > 1 ? 'Lines with one number' : 'Line with one number', single.join(', ') + (single.length > 1 ? ' are already a comparison' : ' is already a comparison') + ', so there is no last number. ' + n[0] + ' ' + show(n, w) + ' means ' + places + ' places ' + (w > 0 ? 'gained' : 'lost') + ' on average' +
        (unit === 'gps' ? ' from FP1 to the starting grid.' : ' on lap 1, compared with what grid and pace explain.')]
    ]) + '<p class="pm-note">What every line means is in the table at the bottom of the page.</p>');
  }
  function cards(doc, metrics, count, unit) {
    var names = Object.keys(doc.riders), hasFavs = names.some(isFav);
    if (who === 'favs' && !hasFavs) who = 'all';
    // Regular riders first, then replacements and wild cards
    var few = function (n) { return doc.riders[n][unit] * 2 < count ? 1 : 0; };
    var last = function (n) { return n.split(' ').slice(1).join(' '); };
    var shown = names.filter(function (n) { return who === 'all' || isFav(n); }).sort(function (a, b) { return few(a) - few(b) || last(a).localeCompare(last(b)); });
    var makes = Object.keys(doc.makers).sort(), ms = scales(doc.makers, metrics), rs = scales(doc.riders, metrics);
    var label = unit === 'gps' ? ' GPs' : ' races';
    return guide(doc, metrics, count, unit) + panel(WORD.makers, makes.length + ' ' + WORD.makes, '<div class="pm-grid">' + makes.map(function (m) {
      return card(m, doc.makers[m], metrics, ms, IS_F1 ? teamColour(m) : MAKES[m], doc.makers[m][unit] + label);
    }).join('') + '</div>') +
      '<div class="pm-panel"><div class="pm-head"><span>' + (IS_F1 ? 'Drivers' : 'Riders') + '</span><span class="chart-switch">' + [['all', 'All ' + WORD.many], ['favs', 'Favorites (★)']].map(function (v) {
        return '<button type="button" data-who="' + v[0] + '" class="' + (v[0] === who ? 'active' : '') + '"' + (v[0] === 'favs' && !hasFavs ? ' disabled title="Pick your ' + WORD.many + ' with ★ in the standings"' : '') + '>' + v[1] + '</button>';
      }).join('') + '</span></div><div class="pm-grid">' + shown.map(function (n) {
        var r = doc.riders[n];
        return card(n, r, metrics, rs, (styles[n] || {}).color, (r.maker || '') + ' · ' + r[unit] + label);
      }).join('') + '</div></div>';
  }
  function seasons() { return all.seasons.length > 1 ? all.seasons[0] + '-' + String(all.seasons[all.seasons.length - 1]).slice(2) : String(all.seasons[0]); }
  function repeats(metrics, prefix) {
    if (!all) return '';
    return panel('Do the habits repeat?', 'same ' + WORD.one + ', one season to the next', table(['Habit', 'Correlation', 'Reading'], Object.keys(metrics).map(function (id) {
      var v = all.repeat[prefix + id];                  // correlation, pairs, correlation without the rider who counts most
      return ['<b>' + metrics[id][0] + (id === 'stop' ? ' (teams)' : '') + '</b><br>' + metrics[id][3], v ? v[0].toFixed(2) : '–',
        !v ? 'too early' : v[2] < 0.2 && v[0] >= 0.35 ? 'one ' + WORD.one + ' only' : v[0] >= 0.55 ? 'steady' : v[0] >= 0.35 ? 'fairly steady' : 'changes often'];
    })), tab === 'race');
  }

  // ---------- the three views
  // Columns of the table "The usual weekend"
  var LEGEND = [
    ['Laps', 'Laps a rider does in the session.'],
    ['Runs', 'Times a rider leaves the pits for a series of laps.'],
    ['Longest', 'Laps in the longest run of each rider.'],
    ['Race pace', 'Share of laps in long, regular runs, to prepare the race. The rest are time attacks; other runs, such as practice starts, do not count.']
  ];
  function legend(items) { return '<ul class="pm-legend">' + items.map(function (l) { return '<li><b>' + l[0] + '</b>' + l[1] + '</li>'; }).join('') + '</ul>'; }
  function practiceView() {
    if (!data) return empty();
    return panel('The usual weekend', 'average of the field', plan(data.field) +
      legend(LEGEND) +
      '<p class="pm-note">Bars and numbers below compare each one with the average of the field in the same sessions. Wet sessions are left out. ' +
      (IS_GP ? 'In 2024-26 none of these habits alone brought better results at the same grid and form.' : '') + '</p>') +
      cards(data, without(PRACTICE, 'soft'), data.gps, 'gps') + repeats(without(PRACTICE, 'soft'), 'p_');
  }

  function firstLap() {
    var sets = [[race.facts, year]].concat(all && all.seasons.length > 1 ? [[all.facts, seasons()]] : []);
    var heads = ['The winner…'], lines = [['pole', 'started from pole'], ['front_row', 'started from the front row'], ['grid_out', 'started from 7th or further back'],
      ['lap1', 'led at the end of lap 1'], ['lap1_top3', 'was in the top 3 at the end of lap 1']];
    sets.forEach(function (s) { RACES.forEach(function (t) { heads.push(t[1] + ' ' + s[1]); }); });
    // Legend: an example from the last column, and how much one win weighs in the columns of the season
    var ex = sets[sets.length - 1][0][RACES[RACES.length - 1][0]], top3 = pct(ex.lap1_top3, ex.races);
    var moves = RACES.map(function (t) { return race.facts[t[0]].races; }).filter(Boolean).map(function (n) { return Math.round(100 / n); }).sort(function (a, b) { return a - b; });
    var one = moves[0], many = moves[moves.length - 1];
    var words = [['Percentages', 'Share of dry races in which the winner did what the row says.']];
    if (ex.races) words.push(['From the winner back', top3 + ' in the last row means that ' + top3 + ' of the winners were in the top 3 after lap 1, not that a ' + WORD.one + ' in the top 3 wins ' + top3 + ' of the time.']);
    words.push(['Rows overlap', 'Whoever starts from pole is also on the front row (the first ' + (IS_F1 ? 'two' : 'three') + ' on the grid), so a column does not add up to 100%.']);
    if (sets.length > 1) words.push(['Columns', year + ' is one season' + (many ? ', where a single win moves the number by about ' + (one === many ? one : one + ' to ' + many) + ' points' : '') + '. ' + seasons() + ' puts all the seasons together and is more reliable.']);
    return panel('Grid, first lap and victory', 'dry races', table(heads, lines.map(function (l) {
      var r = [l[1]];
      sets.forEach(function (s) { RACES.forEach(function (t) { r.push(pct(s[0][t[0]][l[0]], s[0][t[0]].races)); }); });
      return r;
    })) + legend(words) + (all && all.same_winner[1] ? '<p class="pm-note">The winner of ' + (CAT === 'sbk' ? 'Race 1 also won Race 2' : 'the Sprint also won the race') + ' in <b>' + pct(all.same_winner[0], all.same_winner[1]) + '</b> of the weekends (' + seasons() + ').</p>' : ''));
  }
  function circuits() {
    if (!all) return '';
    var c = all.circuits;
    var keys = Object.keys(c).filter(function (k) { return c[k].passing != null; }).sort(function (a, b) { return c[b].passing - c[a].passing; });
    return panel('Circuits', seasons() + ' · dry ' + ALL_RACES, table(['Circuit', 'Races', 'Passing', IS_F1 ? 'Pace change' : 'Pace drop', 'Not finished'], keys.map(function (k) {
      return [esc(c[k].name), c[k].races, Math.round(c[k].passing) + '%', c[k].drop == null ? '–' : signed(c[k].drop, 2) + '%', Math.round(c[k].out) + '%'];
    })) + '<p class="pm-note"><b>Passing</b>: laps started less than ' + CLOSE + ' behind a ' + AHEAD + ' that end ahead of that ' + AHEAD + '. ' + (IS_F1
      ? '<b>Pace change</b>: last third of the race against the rest, average driver; it is negative because cars get lighter and faster. With a few races per circuit these numbers are only an indication.</p>'
      : '<b>Pace drop</b>: last quarter of the race against the rest, average rider' + (IS_GP ? '; it repeats well from year to year on the same track. Passing and retirements change more: with' : '. With') + ' a few races per circuit ' + (IS_GP ? 'they' : 'these numbers') + ' are only an indication.</p>'), true);
  }
  function raceView() {
    if (!race) return empty();
    return firstLap() + cards(race, RACE, race.races, 'races') + circuits() + repeats(RACE, '');
  }

  function values(id) {
    var doc = id.slice(0, 2) === 'p_' ? data : race, key = id.replace(/^p_/, ''), out = {};
    if (doc) Object.keys(doc.riders).forEach(function (n) { if (doc.riders[n].values[key]) out[n] = doc.riders[n].values[key][0]; });
    return out;
  }
  function correlation(p) {
    var n = p.length, mx = 0, my = 0, a = 0, b = 0, c = 0;
    p.forEach(function (q) { mx += q[1] / n; my += q[2] / n; });
    p.forEach(function (q) { a += (q[1] - mx) * (q[2] - my); b += (q[1] - mx) * (q[1] - mx); c += (q[2] - my) * (q[2] - my); });
    return b && c ? { r: a / Math.sqrt(b * c), k: a / b, q: my - a / b * mx } : null;
  }
  function step(range) {
    var p = Math.pow(10, Math.floor(Math.log10(range / 4))), f = range / 4 / p;
    return p * (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10);
  }
  function chart() {
    var x = values(axes[0]), y = values(axes[1]), mx = def(axes[0]), my = def(axes[1]);
    var pts = Object.keys(x).filter(function (n) { return n in y; }).map(function (n) { return [n, x[n], y[n]]; });
    if (pts.length < 5) return '<p class="pm-note">Not enough ' + WORD.many + ' yet.</p>';
    var W = document.documentElement.clientWidth < 600 ? 380 : 860, H = W < 600 ? 340 : 420, L = 60, R = 26, T = 12, B = 40;
    function axis(i) {
      var v = pts.map(function (p) { return p[i]; }), lo = Math.min.apply(null, v), hi = Math.max.apply(null, v), pad = (hi - lo || 1) * 0.07;
      return { lo: lo - pad, hi: hi + pad, step: step(hi - lo + 2 * pad) };
    }
    var ax = axis(1), ay = axis(2), flip = axes[1] === 'finish' || axes[1] === 'pace';      // better is always up
    function px(v) { return L + (v - ax.lo) / (ax.hi - ax.lo) * (W - L - R); }
    function py(v) { var t = (v - ay.lo) / (ay.hi - ay.lo); return T + (flip ? t : 1 - t) * (H - T - B); }
    function ticks(a, m, draw) {
      var s = '', d = Math.max(0, -Math.floor(Math.log10(a.step) + 1e-9));
      for (var i = Math.ceil(a.lo / a.step); i * a.step <= a.hi; i++) s += draw(i * a.step, (i * a.step).toFixed(d).replace('-', '−').replace(/^−(0(\.0+)?)$/, '$1') + (m[2] === '%' ? '%' : ''));
      return s;
    }
    var fit = correlation(pts), r = fit ? fit.r : 0;
    var svg = '<svg class="pm-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + mx[0] + ' against ' + my[0] + ', one dot per ' + WORD.one + '">' +
      ticks(ax, mx, function (v, t) { return '<line x1="' + px(v) + '" x2="' + px(v) + '" y1="' + T + '" y2="' + (H - B) + '"/><text x="' + px(v) + '" y="' + (H - B + 14) + '" text-anchor="middle">' + t + '</text>'; }) +
      ticks(ay, my, function (v, t) { return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + py(v) + '" y2="' + py(v) + '"/><text x="' + (L - 6) + '" y="' + (py(v) + 3) + '" text-anchor="end">' + t + '</text>'; }) +
      '<text class="name" x="' + (L + W - R) / 2 + '" y="' + (H - 6) + '" text-anchor="middle">' + mx[0] + '</text>' +
      '<text class="name" transform="translate(13 ' + (T + H - B) / 2 + ') rotate(-90)" text-anchor="middle">' + my[0] + (flip ? ' (better is higher)' : '') + '</text>';
    if (fit) {
      // Trend line, inside the chart
      var ends = [ax.lo, ax.hi].map(function (v) { var w = Math.max(ay.lo, Math.min(ay.hi, fit.k * v + fit.q)); return [fit.k ? (w - fit.q) / fit.k : v, w]; });
      svg += '<path class="trend" d="M' + px(ends[0][0]) + ' ' + py(ends[0][1]) + 'L' + px(ends[1][0]) + ' ' + py(ends[1][1]) + '"/>';
    }
    var taken = pts.map(function (p) { return [px(p[1]) - 5, py(p[2]) - 5, 10, 10]; });
    svg += pts.map(function (p) {
      var st = styles[p[0]] || {}, code = st.code || p[0].split(' ').map(function (w) { return w[0]; }).join('');
      // Name on the first free side of the dot: right, left, above, below
      var X = px(p[1]), Y = py(p[2]), w = code.length * 6.4 + 2;
      var sides = [[X + 8, Y - 6], [X - 8 - w, Y - 6], [X - w / 2, Y - 18], [X - w / 2, Y + 6]];
      var at = sides.filter(function (s) {
        return s[0] > 0 && s[0] + w < W && !taken.some(function (t) { return s[0] < t[0] + t[2] && t[0] < s[0] + w && s[1] < t[1] + t[3] && t[1] < s[1] + 11; });
      })[0] || sides[0];
      taken.push([at[0], at[1], w, 11]);
      return '<g' + (isFav(p[0]) ? ' class="fav"' : '') + '><title>' + esc(p[0]) + ' · ' + mx[0] + ' ' + show(mx, p[1]) + ' · ' + my[0] + ' ' + show(my, p[2]) + '</title>' +
        '<circle cx="' + px(p[1]).toFixed(1) + '" cy="' + py(p[2]).toFixed(1) + '" r="5" fill="' + (st.color || '#888') + '"/><text x="' + at[0].toFixed(1) + '" y="' + (at[1] + 9).toFixed(1) + '">' + esc(code) + '</text></g>';
    }).join('') + '</svg>';
    var s = Math.abs(r), word = s >= 0.6 ? 'strong link' : s >= 0.4 ? 'medium link' : s >= 0.25 ? 'weak link' : 'no clear link';
    return svg + '<p class="pm-note"><b>Correlation ' + r.toFixed(2).replace('-', '−') + '</b>, ' + word + ' between ' + pts.length + ' ' + WORD.many + ' in ' + year +
      '. 1 or −1 = always together, 0 = nothing in common. ' + mx[3] + '. ' + my[3] + '.</p>';
  }
  function without(o, id) { var c = Object.assign({}, o); delete c[id]; return c; }       // pit stops belong to the team
  function picker(i) {
    function group(label, metrics, prefix) {
      return '<optgroup label="' + label + '">' + Object.keys(metrics).map(function (id) {
        return '<option value="' + prefix + id + '"' + (axes[i] === prefix + id ? ' selected' : '') + '>' + metrics[id][0] + '</option>';
      }).join('') + '</optgroup>';
    }
    return '<label>' + (i ? 'Up' : 'Across') + ' <select data-axis="' + i + '">' + group('Results', RESULT, '') + group('Race', IS_F1 ? without(RACE, 'stop') : RACE, '') + (IS_F1 ? '' : group('Practice', PRACTICE, 'p_')) + '</select></label>';
  }
  function linkList() {
    if (!all) return '';
    function side(id, high) { return def(id)[high ? 5 : 6]; }
    function item(l) {
      var a = l.a, b = l.b;
      if (b === 'pace') { b = a; a = 'pace'; }
      var first = a !== 'pace';                         // "Riders who are faster in the race…" reads better
      return '<button type="button" class="pm-link" data-pair="' + l.a + ' ' + l.b + '"><span>' + (IS_F1 ? 'Drivers' : 'Riders') + ' who <b>' + side(a, first) + '</b> also <b>' + side(b, (l.r > 0) === first) + '</b></span>' +
        '<small>' + (l.sure ? 'Solid' : 'Hint') + ' · ' + Math.abs(l.r).toFixed(2) + '</small></button>';
    }
    return panel('What goes together', seasons() + ' · ' + all.tested + ' pairs checked', (all.links.length ? '<div class="pm-links">' + all.links.map(item).join('') + '</div>' : '') +
      '<p class="pm-note">Only pairs that go the same way in every season. <b>Solid</b> ones are very unlikely to be chance, but may simply show who has the better ' + (IS_F1 ? 'car' : 'bike') + ' and more speed. ' +
      '<b>Hints</b> hold at the same race pace but could still be chance. Going together does not mean that one causes the other. Tap a line to see it in the chart.</p>');
  }
  function linksView() {
    if (!race && !data) return empty();
    return panel('Two stats together', 'one dot per ' + WORD.one, '<div class="pm-pick">' + picker(0) + picker(1) + '</div><div id="pm-chart">' + chart() + '</div>') + linkList();
  }
  function empty() { return '<div class="pm-panel"><p class="pm-note">No data for ' + esc(year) + ' yet: the page fills up after the first GP.</p></div>'; }

  function draw() {
    document.getElementById('methods').dataset.tab = tab;
    document.getElementById('methods').innerHTML = '<div class="toggle-bar pm-tabs" role="group" aria-label="Section">' + Object.keys(VIEWS).map(function (v) {
      return '<button type="button" class="toggle-btn' + (v === tab ? ' active' : '') + '" data-tab="' + v + '">' + VIEWS[v] + '</button>';
    }).join('') + '</div>' + (tab === 'race' ? raceView() : tab === 'links' ? linksView() : practiceView());
  }
  function redrawChart() {
    document.getElementById('pm-chart').innerHTML = chart();
    [0, 1].forEach(function (i) { document.querySelector('[data-axis="' + i + '"]').value = axes[i]; });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-who], [data-tab], [data-pair]');
    if (!b || b.disabled) return;
    if (b.dataset.who) { who = b.dataset.who; draw(); }
    if (b.dataset.pair) { axes = b.dataset.pair.split(' '); redrawChart(); document.getElementById('methods').scrollIntoView({ behavior: 'smooth' }); }
    if (b.dataset.tab) {
      tab = b.dataset.tab;
      var q = new URLSearchParams(location.search);
      q.set('view', tab);
      history.replaceState(null, '', location.pathname + '?' + q.toString());
      draw();
    }
  });
  document.addEventListener('change', function (e) {
    if (e.target.dataset && e.target.dataset.axis) { axes[e.target.dataset.axis] = e.target.value; redrawChart(); }
  });

  function read(path) {
    return fetch(path, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  // Titles of the page for the championships other than MotoGP
  function nameSeries() {
    var name = LABELS[CAT];
    document.documentElement.style.setProperty('--series', COLOURS[CAT]);
    document.getElementById('back-link').textContent = '← ' + name + ' season';
    document.querySelector('[data-series]').textContent = name;
    SEO.update({
      title: name + ' ' + year + ': how riders work in practice and race · Overrevving',
      description: 'How ' + name + ' riders and manufacturers work: laps and runs in practice, starts, passing and comebacks in the race, and which habits go together.'
    });
  }
  async function init() {
    year = await siteSeasonYear(IS_GP ? undefined : CAT);
    var view = new URLSearchParams(location.search).get('view');
    if (VIEWS[view]) tab = view;
    if (!IS_F1 && !IS_GP) nameSeries();
    showSeasonYear(year);
    renderSeasonPicker(document.getElementById('season-picker'), CAT, year);
    document.getElementById('back-link').href = (IS_F1 || IS_GP ? CAT + '.html?' : 'category.html?cat=' + CAT + '&') + 'year=' + year;
    var docs = await Promise.all([IS_F1 ? null : read('/data/practice_methods/' + CAT + '/' + year + '.json'), read('/data/race_habits/' + CAT + '/' + year + '.json'), read('/data/race_habits/' + CAT + '/all.json')]);
    data = docs[0] && Object.keys(docs[0].field).length ? docs[0] : null;
    race = docs[1];
    all = docs[2];
    favs = siteLoadFavs(year);
    if (IS_F1) {
      if (race) Object.keys(race.riders).forEach(function (n) { var d = race.riders[n]; styles[n] = { code: d.code, color: teamColour(d.maker) }; });
    } else if (IS_GP && hasMotoGPRiderStyles(year)) styles = getMotoGPRiderStyles(year);
    else {
      await applySeasonRiderStyles(styles, CAT, year);
      if (CAT !== 'sbk' && Number(year) === RIDER_STYLES_SEASON) {      // same colours as the season and event pages
        Object.keys(RIDER_STYLES).forEach(function (n) { styles[n] = Object.assign({}, styles[n], RIDER_STYLES[n]); });
      }
    }
    if (data) document.getElementById('hero-meta').innerHTML = '<span><b>' + data.gps + '</b> ' + (CAT === 'sbk' ? 'rounds' : 'Grands Prix') + '</span><span><b>' + data.wet + '</b> wet practice sessions left out</span>';
    else if (race) document.getElementById('hero-meta').innerHTML = '<span><b>' + race.races + '</b> dry ' + ALL_RACES + '</span>';
    draw();
  }
  init();
})();
