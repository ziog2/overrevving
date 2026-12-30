// Numbers of a Grand Prix on the MotoGP / Moto2 / Moto3 / WorldSBK event pages.
// The races of the page are in its RACE_SESSIONS (js/event_gp.js, js/event_sbk.js, js/event_mx.js).
// They are computed by .github/scripts/build_round_files.js and stored in each GP file
// (the same values go to the database), so this file only draws them:
//   EVENT_STATS_DATA           Sprint / Race
//   EVENT_PRACTICE_STATS_DATA  practice sessions, qualifying, warm up
// In the page: the key numbers and the official PDFs of the open session tab, gap and best lap in
// the Sprint / Race results, the Manufacturers and ideal lap tables, the Favorites / Top 5 choice
// of the race charts, the ± column, the consistency σ of the density charts, the AI commentary of
// the GP and the sessions of the 2027 format (FP3, Sprint Qualifying).
(function () {
  'use strict';
  var pending = null;
  var tab = null;          // id of the open session tab (js/session_tabs.js)

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function lap(sec) {
    if (sec == null) return '–';
    var m = Math.floor(sec / 60), s = (sec - m * 60).toFixed(3);
    if (!m) return s;   // Supercross laps under a minute
    return m + "'" + (s.length < 6 ? '0' : '') + s;
  }
  function delta(v) { return v == null ? '–' : (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(3); }
  function short(name) {
    var p = String(name || '').trim().split(/\s+/);
    return p.length > 1 ? p[0].charAt(0) + '. ' + p.slice(1).join(' ') : (name || '');
  }

  function raceItems(k) {
    var items = [];
    if (k.winner) items.push(['Winner', short(k.winner), k.margin != null ? 'by ' + k.margin.toFixed(3) + 's' : '']);
    if (k.fastestLap) items.push(['Fastest lap', lap(k.fastestLap.sec), short(k.fastestLap.rider) + ' · lap ' + k.fastestLap.lap]);
    if (k.topSpeed) items.push(['Top speed', k.topSpeed.kmh.toFixed(1) + ' km/h', short(k.topSpeed.rider) + ' · lap ' + k.topSpeed.lap]);
    if (k.mostGained) items.push(['Most places gained', '+' + k.mostGained.gained, short(k.mostGained.rider) + ' · ' + (EVENT_CLASS.gridWord ? 'gate ' : 'P') + k.mostGained.grid + ' → P' + k.mostGained.pos]);
    // Motocross and Supercross (js/event_mx.js)
    if (k.holeshot) items.push([k.officialHoleshot ? 'Holeshot' : 'First at the line', short(k.holeshot), k.officialHoleshot ? 'first out of turn 1' : 'first crossing']);
    if (k.mostLed) items.push(['Most laps led', k.mostLed.laps, short(k.mostLed.rider)]);
    if (k.comeback) items.push(['Best comeback', '+' + k.comeback.places, short(k.comeback.rider) + ' · P' + k.comeback.from + ' → P' + k.comeback.pos]);
    if (k.laps) items.push(['Laps', k.laps, k.finishers + ' of ' + k.starters + ' finished']);
    weatherItem(items, k.weather);
    return items;
  }
  function kpiHtml(items) {
    return '<div class="kpis ins-kpis">' + items.map(function (x) {
      return '<div class="kpi"><div class="kpi-label">' + esc(x[0]) + '</div><div class="kpi-value" title="' + esc(x[1]) + '">' + esc(x[1]) +
        '</div><div class="kpi-sub">' + esc(x[2]) + '</div></div>';
    }).join('') + '</div>';
  }

  function manufacturersHtml(st) {
    var ms = st.manufacturers || [];
    if (ms.length < 2) return '';
    var bestPace = Math.min.apply(null, ms.map(function (m) { return m.avgPace || Infinity; }));
    var speed = ms.some(function (m) { return m.topSpeed; });   // not measured in motocross and Supercross
    return '<div class="ins-scroll"><table class="data-table ins-table"><thead><tr><th>Manufacturer</th><th class="c">Riders</th><th class="c">Best</th>' +
      '<th class="r">Pts</th><th class="r" title="Average of the riders\' clean-lap pace (riders with at least half the race distance)">Avg pace</th><th class="r">Gap</th><th class="r">Best lap</th>' + (speed ? '<th class="r">Top km/h</th>' : '') + '</tr></thead><tbody>' +
      ms.map(function (m) {
        return '<tr><td><b>' + esc(m.manufacturer) + '</b></td><td class="c">' + m.finishers + '/' + m.riders + '</td>' +
          '<td class="c">' + (m.bestPos != null ? 'P' + m.bestPos : '–') + '</td><td class="r">' + m.points + '</td>' +
          '<td class="r' + (m.avgPace === bestPace ? ' best' : '') + '">' + lap(m.avgPace) + '</td>' +
          '<td class="r">' + (m.avgPace != null && isFinite(bestPace) ? (m.avgPace === bestPace ? '–' : delta(m.avgPace - bestPace)) : '–') + '</td>' +
          '<td class="r">' + lap(m.bestLap) + '</td>' + (speed ? '<td class="r">' + (m.topSpeed ? m.topSpeed.toFixed(1) : '–') + '</td>' : '') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function globalOf(name, gpShort) {
    var g = window[name];
    return (g && g[gpShort]) || {};
  }
  function raceOfTab(id) {
    return Object.keys(RACE_SESSIONS).filter(function (k) { return RACE_SESSIONS[k].key === id; })[0];
  }
  function raceStats(gpShort, sessionKey) {
    var st = globalOf('EVENT_STATS_DATA', gpShort)[RACE_SESSIONS[sessionKey].key];
    return st && st.riders && st.riders.length ? st : null;
  }

  // ---- Key numbers of the open tab ----
  function weatherItem(items, text) {
    var w = String(text || '').match(/^(\w+).*Air:\s*([\d.]+).*Track:\s*([\d.]+)/);
    if (w) items.push(['Air / Track', w[2] + '° / ' + w[3] + '°', w[1]]);
  }
  function practiceItems(k) {
    var items = [];
    if (k.fastest) items.push(['Fastest', lap(k.fastest.sec), short(k.fastest.rider)]);
    if (k.margin != null) items.push(['Margin', k.margin.toFixed(3) + 's', 'over ' + short(k.second)]);
    if (k.ideal) items.push(['Best ideal lap', lap(k.ideal.sec), short(k.ideal.rider)]);
    if (k.topSpeed) items.push(['Top speed', k.topSpeed.kmh.toFixed(1) + ' km/h', short(k.topSpeed.rider)]);
    if (k.best3) items.push(['Best 3-lap average', lap(k.best3.sec), short(k.best3.rider)]);
    if (k.mostLaps) items.push(['Most laps', k.mostLaps.laps, short(k.mostLaps.rider)]);
    if (k.within1s != null) items.push(['Within 1 second', k.within1s, 'of ' + k.riders + ' riders']);
    weatherItem(items, k.weather);
    return items;
  }
  function gridItems(q, label) {
    var items = [], k = q.kpi, third = q.riders.filter(function (r) { return r.pos === 3; })[0];
    if (!k.fastest) return items;
    items.push([label, short(k.fastest.rider), lap(k.fastest.sec)]);
    if (k.margin != null) items.push(['Margin', k.margin.toFixed(3) + 's', 'over ' + short(k.second)]);
    if (third && third.bestLap) items.push(['Front row', '+' + (third.bestLap - k.fastest.sec).toFixed(3) + 's', 'from first to third']);
    return items;
  }
  function qualifyingItems(st) {
    var items = st.q2 ? gridItems(st.q2, 'Pole position') : [];
    var q1 = st.q1 && st.q1.kpi;
    if (q1 && q1.fastest) items.push(['Fastest in Q1', lap(q1.fastest.sec), short(q1.fastest.rider)]);
    if (st.q2 && st.q2.kpi.within1s != null) items.push(['Within 1 second', st.q2.kpi.within1s, 'of ' + st.q2.kpi.riders + ' riders in Q2']);
    weatherItem(items, (st.q2 || st.q1 || { kpi: {} }).kpi.weather);
    return items;
  }
  var TAB_NAMES = { fp1: 'FP1', pr: 'Practice', fp2: 'FP2', fp3: 'FP3', spq: 'Sprint Qualifying', q: 'Qualifying', sprint: 'Sprint', wup: 'Warm Up', sp: 'Superpole' };

  function render(gpShort) {
    renderPdfs();
    var host = document.getElementById('race-insights');
    if (!host || !tab) return;
    var practice = globalOf('EVENT_PRACTICE_STATS_DATA', gpShort), items = [];
    var race = raceOfTab(tab);
    if (race) {
      var st = raceStats(gpShort, race);
      if (st) items = raceItems(st.kpi || {});
    } else if (tab === 'q' && !practice.q) items = qualifyingItems(practice);
    else if (practice[tab]) {
      var k = practice[tab].kpi, grid = { spq: 'Sprint pole', sp: 'Superpole' }[tab];
      items = grid ? gridItems(practice[tab], grid) : practiceItems(k);
      if (tab === 'sp') items = items.concat(practiceItems(k).slice(2));
      if (tab === 'spq') weatherItem(items, k.weather);
    }
    host.innerHTML = items.length < 2 ? '' : '<div class="ins-kpi-bar" id="insights-section"><div class="ins-kpi-head"><span class="ins-kpi-title">&#x1F3C1; ' +
      (race ? RACE_SESSIONS[race].name : (window.EVENT_TAB_NAMES || TAB_NAMES)[tab]) + ' &middot; key numbers</span></div>' + kpiHtml(items) + '</div>';
  }

  // ---- Official PDFs of the open tab ----
  var pdf = null;          // from the page: { year, short, cls, race }; WorldSBK has links(tab) in place of race
  window.setEventPdfs = function (opts) { pdf = opts; renderPdfs(); };
  function renderPdfs() {
    var host = document.getElementById('pdf-bar');
    if (!host || !pdf) return;
    if (pdf.links) { drawPdfs(host, pdf.links(tab)); return; }
    var base = 'https://resources.motogp.com/files/results/' + pdf.year + '/' + pdf.short + '/';
    var cls = base + pdf.cls + '/';
    var old = String(pdf.year) === '2024' && pdf.cls !== 'MotoGP'; // Moto2 and Moto3 had FP, P1 and P2
    var folder = { fp1: old ? 'FP' : 'FP1', pr: old ? 'P1' : 'PR', fp2: old ? 'P2' : 'FP2', fp3: 'FP3', spq: 'SPQ', sprint: 'SPR', wup: 'WUP', race: pdf.race || 'RAC' };
    var st = globalOf('STATIC_EVENT_DATA', pdf.short), has = function (k) { return Array.isArray(st[k]) && st[k].length; };
    var links = [], add = function (label, dir, file) { links.push([label, cls + dir + '/' + file + '.pdf']); };
    var session = function (dir, name, race) {
      add('📊 ' + name + 'Classification', dir, 'Classification');
      add('⏱️ ' + name + 'Analysis', dir, 'Analysis');
      add('🚀 ' + name + 'Top speed', dir, 'MaximumSpeed');
      if (race) add('🏁 Grid', dir, 'Grid');
    };
    if (tab === 'q') {
      if (has('q2')) session('Q2', 'Q2 ');
      if (has('q1')) session('Q1', 'Q1 ');
    } else if (tab && folder[tab] && has(tab)) session(folder[tab], '', tab === 'race' || tab === 'sprint');
    if (tab === 'race' && has('race')) links.push(['🏆 Standings', cls + 'WorldStanding.pdf']);
    links.push(['📍 Circuit', base + 'CircuitInformation.pdf']);
    drawPdfs(host, links);
  }
  function drawPdfs(host, links) {
    host.innerHTML = !links.length ? '' : '<div class="pdf-title">📄 Official PDFs</div><div class="pdf-links">' + links.map(function (l) {
      return '<a href="' + l[1] + '" target="_blank" rel="noopener" class="pdf-btn">' + l[0] + '</a>';
    }).join('') + '</div>';
  }

  // ---- Gap to the winner and best lap in the Sprint / Race results ----
  function seconds(t) {
    var p = String(t || '').replace("'", ':').split(':').map(Number);
    if (p.length < 2 || p.some(isNaN)) return null;
    return p.reduce(function (a, b) { return a * 60 + b; }, 0);
  }
  window.raceTimeCells = function (gpShort, sessionKey, items, r, rawName, isDNF) {
    var st = raceStats(gpShort, sessionKey), key = normName(rawName);
    var me = st && st.riders.filter(function (x) { return normName(x.rider) === key; })[0];
    var fl = st && st.kpi && st.kpi.fastestLap;
    var fastest = Boolean(fl && normName(fl.rider) === key);
    var first = items[0] || {}, laps = function (x) { return Number(x.laps !== undefined ? x.laps : x.total_laps) || 0; };
    var t = seconds(r.time), t0 = seconds(first.time), gap = '–';
    if (isDNF) gap = laps(r) ? laps(r) + (laps(r) === 1 ? ' lap' : ' laps') : '–';
    else if (r === first && t != null) gap = String(r.time);
    else if (t == null && r.gapText) gap = r.gapText;   // Supercross 2024: only the gaps are published
    else if (laps(first) && laps(r) && laps(r) < laps(first)) gap = '+' + (laps(first) - laps(r)) + (laps(first) - laps(r) === 1 ? ' lap' : ' laps');
    else if (t != null && t0 != null && t >= t0) gap = '+' + (t - t0).toFixed(3);
    return '<td class="gap-cell' + (isDNF ? ' muted' : '') + '"' + (isDNF && laps(r) ? ' title="Laps completed"' : '') + '>' + gap + '</td>' +
      '<td class="bl-cell' + (fastest ? ' best' : '') + '">' + (me && me.bestLap ? lap(me.bestLap) : '–') + '</td>';
  };
  // Phones have no room for the best lap column: a purple label marks the fastest lap
  window.fastestLapTag = function (gpShort, sessionKey, rawName) {
    var st = raceStats(gpShort, sessionKey), fl = st && st.kpi && st.kpi.fastestLap;
    return fl && normName(fl.rider) === normName(rawName) ? '<span class="fl-tag" title="Fastest lap ' + lap(fl.sec) + '">FL</span>' : '';
  };

  // ---- Riders shown in the Sprint / Race charts: one choice for all of them ----
  var pick = null;         // 'favs' | 'top5'; null = favourites if there are any in the race
  window.racePickMode = function (pool) {
    var favs = Array.from(pool || []).some(function (n) { return isRiderFavorite(n); });
    return pick === 'top5' || !favs ? 'top5' : 'favs';
  };
  window.pickRaceRiders = function (pool, gpShort, staticKey) {
    var names = Array.from(pool || []);
    if (window.racePickMode(names) === 'favs') return names.filter(function (n) { return isRiderFavorite(n); });
    var list = globalOf('STATIC_EVENT_DATA', gpShort)[staticKey], out = [];
    (Array.isArray(list) ? list : []).forEach(function (r) {
      var m = names.filter(function (n) { return normName(n) === normName(r && r.rider); })[0];
      if (m && out.length < 5 && out.indexOf(m) < 0) out.push(m);
    });
    return out.length ? out : names.slice(0, 5);
  };
  window.setRacePick = function (mode) {
    pick = mode;
    Object.keys(RACE_SESSIONS).forEach(function (k) { renderRaceSession(k); });
  };
  function renderPicker(gpShort, sessionKey) {
    window.renderRiderPicker(document.getElementById(RACE_SESSIONS[sessionKey].p + '-progression-section'), gpShort, RACE_SESSIONS[sessionKey].key);
  }
  window.renderRiderPicker = function (section, gpShort, staticKey) {
    var head = section && section.querySelector('.sector-header');
    if (!head) return;
    var box = head.querySelector('.race-pick');
    if (!box) {
      box = document.createElement('div');
      box.className = 'fp1-toggle-group race-pick';
      head.insertBefore(box, head.querySelector('.win-btn'));
    }
    var names = (globalOf('STATIC_EVENT_DATA', gpShort)[staticKey] || []).map(function (r) { return r.rider; });
    var mode = window.racePickMode(names), favs = names.some(function (n) { return isRiderFavorite(n); });
    box.innerHTML = [['favs', 'Favorites (&#x2605;)'], ['top5', 'Top 5']].map(function (m) {
      return '<button type="button" class="fp1-toggle-btn' + (m[0] === mode ? ' active' : '') + '" onclick="setRacePick(\'' + m[0] + '\')"' +
        (m[0] === 'favs' && !favs ? ' disabled title="Tap ★ next to a name to pick your riders"' : '') + '>' + m[1] + '</button>';
    }).join('');
  };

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
    var title = ' title="' + (EVENT_CLASS.gridWord || 'Grid') + ' P' + g + '"';
    if (d > 0) return '<td class="gain-cell ins-up"' + title + '>▲' + d + '</td>';
    if (d < 0) return '<td class="gain-cell ins-down"' + title + '>▼' + (-d) + '</td>';
    return '<td class="gain-cell muted"' + title + '>=</td>';
  };

  // Consistency (σ of the clean laps) computed by build_round_files.js, shown in the
  // "Lap times range & density" charts of the Sprint / Race. Falls back to the laps given.
  window.getRiderConsistency = function (gpShort, sessionKey, rName, laps) {
    var sess = RACE_SESSIONS[sessionKey].key;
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

  // ---- Ideal lap: every rider's best sectors, their sum and the best lap ----
  function idealHtml(riders, badge, names) {
    var rows = (riders || []).filter(function (r) { return r.ideal; }).sort(function (a, b) { return a.ideal - b.ideal; });
    if (!rows.length) return '';
    var low = function (f) { return Math.min.apply(null, rows.map(f).filter(function (v) { return v > 0; })); };
    var parts = rows[0].sectors.map(function (_, k) { return k; });   // 4, or the 6-9 splits of a Supercross track
    var best = parts.map(function (k) { return low(function (r) { return r.sectors[k]; }); });
    var bestLap = low(function (r) { return r.bestLap; });
    return '<div class="sector-card-title"><span>Best Sectors &amp; Ideal Lap</span><span class="sector-card-badge" title="' + esc(badge) + '">Purple = best</span></div>' +
      '<div class="ideal-scroll"><table class="data-table ins-table ideal-table"><thead><tr><th>Rider</th><th class="r" title="Sum of the rider\'s best sectors">Ideal</th><th class="r">Best lap</th>' +
      parts.map(function (k) { return '<th class="r">' + (names ? names[k] : 'T' + (k + 1)) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r, i) {
        return '<tr' + (isRiderFavorite(r.rider) ? ' class="fav-row"' : '') + '><td title="' + esc(r.rider) + '">' + esc(short(r.rider)) + '</td>' +
          '<td class="r' + (i ? '' : ' best') + '"><b>' + lap(r.ideal) + '</b></td><td class="r' + (r.bestLap === bestLap ? ' best' : '') + '">' + lap(r.bestLap) + '</td>' +
          r.sectors.map(function (v, k) { return '<td class="r' + (v === best[k] ? ' best' : '') + '">' + v.toFixed(3) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  // Practice: one more card in the grid of the analysis section
  window.renderIdealLapCard = function (gpShort, p) {
    var grid = document.getElementById(p + '-analysis-grid');
    if (!grid) return;
    var st = globalOf('EVENT_PRACTICE_STATS_DATA', gpShort)[p];
    var html = st ? idealHtml(st.riders, 'All laps of the session, laps cut short left out', st.splitNames) : '';
    var card = document.getElementById(p + '-ideal-card');
    if (!html) { if (card) card.remove(); return; }
    if (!card) {
      card = document.createElement('div');
      card.className = 'sector-card ideal-card';
      card.id = p + '-ideal-card';
      grid.appendChild(card);
    }
    card.innerHTML = html;
  };

  // Manufacturers comparison and ideal lap inside the Sprint / Race sections (#spr-manufacturers, #rac-manufacturers).
  window.renderManufacturersCard = function (gpShort, sessionKey) {
    renderPicker(gpShort, sessionKey);
    var host = document.getElementById(RACE_SESSIONS[sessionKey].p + '-manufacturers');
    if (!host) return;
    var st = raceStats(gpShort, sessionKey);
    var man = st ? manufacturersHtml(st) : '', ideal = st ? idealHtml(st.riders, 'All laps except lap 1 and laps cut short', st.splitNames) : '';
    host.innerHTML = man || ideal ? '<div class="ins-pair">' + (man ? '<div class="sector-card"><div class="sector-card-title"><span>Manufacturers</span>' +
      '<span class="sector-card-badge">Avg pace · best result · ' + RACE_SESSIONS[sessionKey].name + '</span></div>' + man + '</div>' : '') +
      (ideal ? '<div class="sector-card ideal-card">' + ideal + '</div>' : '') + '</div>' : '';
  };

  // ---- Sessions of the 2027 format: FP3 and Sprint Qualifying in, Practice and Warm Up out ----
  // Called by the pages right after drawing their columns. The FP3 column and section are copies of
  // the FP2 ones, so a change there applies to both.
  window.addNewFormatSessions = function (year, gpShort, fp3, spq) {
    var isNew = Number(year) >= 2027, weather = globalOf('SESSION_WEATHER_DATA', gpShort);
    var column = function (id) { return document.querySelector('.col-card[data-session="' + id + '"]'); };
    var fp2 = column('fp2');
    if (!fp2) return;
    var add = function (id, title, items, after) {
      var col = fp2.cloneNode(true);
      col.dataset.session = id;
      col.style.display = '';
      col.querySelector('.col-header').className = 'col-header ' + id + '-header';
      col.querySelector('.col-header-title').textContent = '⏱️ ' + title;
      var sub = col.querySelector('.col-header-sub');
      sub.id = id + '-weather';
      sub.textContent = items.length ? (weather[id] || 'Dry | Air: -- | Track: --') : 'Not started yet';
      col.querySelector('tbody').innerHTML = timedRows(items, title);
      after.after(col);
      return col;
    };
    var last = fp2;
    if (isNew && pdf && pdf.cls === 'MotoGP' || spq.length) last = add('spq', 'Sprint Qualifying', spq, last);
    if (isNew || fp3.length) {
      add('fp3', 'FP3', fp3, last);
      var section = document.getElementById('fp2-analysis-section');
      if (section) {
        section.insertAdjacentHTML('afterend', section.outerHTML.replace(/fp2/g, 'fp3').replace(/Fp2/g, 'Fp3').replace(/FP2/g, 'FP3').replace(/Free Practice 2/g, 'Free Practice 3'));
      }
    }
    if (isNew) ['pr', 'wup'].forEach(function (id) {
      var c = column(id), st = globalOf('STATIC_EVENT_DATA', gpShort)[id];
      if (!c || (st && st.length)) return;
      c.remove();
      var section = document.getElementById(id + '-analysis-section');
      if (section) section.remove();
    });
  };
  function timedRows(items, title) {
    if (!items.length) return '<tr><td colspan="6" style="text-align:center; padding: 24px; color: var(--text-sub);">No ' + title + ' data available for this round.</td></tr>';
    var time = function (r) { return r.time || (r.best_lap && r.best_lap.time) || '-'; };
    return items.map(function (r, i) {
      var name = typeof r.rider === 'string' ? r.rider : ((r.rider && r.rider.full_name) || r.name || 'Rider');
      var pos = r.pos || r.position, out = !(Number(pos) > 0), fav = isRiderFavorite(name);
      return '<tr class="' + (fav ? 'favorite' : '') + '" data-rider-name="' + esc(name) + '"><td class="star-col"><button class="fav-btn' + (fav ? ' active' : '') +
        '" onclick="toggleFav(this, this.closest(\'tr\').dataset.riderName)" title="Favorite">&#x2605;</button></td>' +
        '<td class="pos-cell"><span class="' + (out ? 'pos-dnf' : pos <= 3 ? 'pos-' + pos : '') + '">' + (out ? 'NC' : pos) + '</span></td>' +
        '<td><div class="rider-name">' + esc(formatName(name)) + '</div></td><td class="laps-cell">' + (r.laps !== undefined ? r.laps : (r.total_laps || '-')) + '</td>' +
        '<td class="time-cell">' + time(r) + '</td><td class="gap-cell">' + calculateGap(time(items[0]), time(r)) + '</td></tr>';
    }).join('');
  }

  // ---- AI commentary of the GP (build_ai_commentary.py), one text for the Sprint and one for the Race ----
  var comment = { key: '', data: null };
  function renderCommentary() {
    Object.keys(RACE_SESSIONS).forEach(function (k) {
      var s = RACE_SESSIONS[k].key, host = document.getElementById('gp-ai-' + s), e = comment.data && comment.data.sessions && comment.data.sessions[s];
      if (!host) return;
      host.innerHTML = !(e && e.text) ? '' : '<div class="ai-insight-card"><div class="ai-insight-header"><div class="ai-badge"><span>AI COMMENTARY</span></div>' +
        '<span class="ai-subtitle">' + RACE_SESSIONS[k].name + '</span></div><div class="ai-insight-body"><p>' + esc(e.text) + '</p>' +
        '<p class="ai-note">Written by an AI model (' + esc(comment.data.model) + ') from the results on this page.</p></div></div>';
    });
  }
  function loadCommentary() {
    if (!pdf) return;
    var key = pdf.year + '/' + pdf.cls.toLowerCase() + '/' + pdf.short;
    if (comment.key === key + (window.EVENT_ROUND_UPDATED || '')) { renderCommentary(); return; }
    comment = { key: key + (window.EVENT_ROUND_UPDATED || ''), data: null };
    // Only the GPs in the list have a file: no request that ends in a 404
    fetch('/data/commentary/gp/' + pdf.year + '/' + pdf.cls.toLowerCase() + '/index.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (list) { return list.indexOf(pdf.short) < 0 ? null : fetch('/data/commentary/gp/' + key + '.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }); })
      .then(function (d) { comment.data = d; renderCommentary(); })
      .catch(function () { /* no commentary */ });
  }

  // The tabs say which session is open (js/session_tabs.js)
  document.addEventListener('session-tab', function (e) {
    tab = e.detail.id;
    render(window.CURRENT_EVENT_SHORT);
    if (e.detail.built) loadCommentary();
  });

  // Several page functions may ask for a redraw in the same tick: draw once.
  window.renderRaceInsights = function (gpShort) {
    gpShort = gpShort || window.CURRENT_EVENT_SHORT;
    if (!gpShort) return;
    if (pending) return;
    pending = setTimeout(function () { pending = null; render(gpShort); }, 0);
  };
})();
