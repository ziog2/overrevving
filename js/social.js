// Overrevving – images for Reddit, Instagram and TikTok, one set after every session (social.html).
// Drawn in the browser from the data of the event pages (data/rounds, data/forecast, data/tyres), with
// the font and the colours of the site: nothing to store, and ready as soon as the data are online.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var t = function (s) { return I18N.t(s); };
  var CLASSES = {
    motogp: { label: 'MotoGP', page: 'event.html', accent: '#c0392b' },
    moto2: { label: 'Moto2', page: 'event_moto2.html', accent: '#d35400' },
    moto3: { label: 'Moto3', page: 'event_moto3.html', accent: '#7f8c8d' },
    sbk: { label: 'WorldSBK', page: 'event_sbk.html', accent: '#2980b9' }
  };
  // In the order of the weekend
  var SESSIONS = [['fp1', 'FP1'], ['pr', 'Practice'], ['fp2', 'FP2'], ['spq', 'Sprint Quali'], ['fp3', 'FP3'], ['q', 'Qualifying'], ['sp', 'Superpole'],
    ['sprint', 'Sprint'], ['race1', 'Race 1'], ['wup', 'Warm Up'], ['spr', 'Superpole Race'], ['race2', 'Race 2'], ['race', 'Race']];
  var FORECASTS = { sprint: 'Sprint forecast', race: 'Race forecast', race1: 'Race 1 forecast', spr: 'Superpole Race forecast', race2: 'Race 2 forecast' };
  var TYRE = { S: '#ffd600', M: '#ffffff', H: '#00b0ff', W: '#2ecc71', I: '#2ecc71' };   // css/event.css
  var TYRE_NAME = { S: 'Soft', M: 'Medium', H: 'Hard', W: 'Wet', I: 'Intermediate' };
  var ROWS = 10, W = 1080, LEFT = 56, RIGHT = W - 56, TOP = 330, BOTTOM = 1226;
  var C = { bg: '#18181c', panel: '#222226', line: '#3a3a42', text: '#ffffff', main: '#e0e0e0', sub: '#a0a0a8' };

  var cls = 'motogp', year = '', rounds = [], short = '', session = '', tall = false;
  var data = null, styles = {}, logo = null, cards = [], seen = '', request = 0;

  // ---------- Data ----------
  function getJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  function key(name) { return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function lookup(table, name) {
    if (!table) return null;
    if (table[name]) return table[name];
    var k = Object.keys(table).filter(function (n) { return key(n) === key(name); })[0];
    return k ? table[k] : null;
  }
  function part(name) { return ((data.round.globals || {})[name] || {})[short] || {}; }
  function results(s) { return part('STATIC_EVENT_DATA')[s === 'q' ? 'q2' : s] || []; }
  function tyresOf(s) { var g = data.tyres && data.tyres.rounds && data.tyres.rounds[short]; return (g && g[s]) || null; }
  function sessionName(s) { return SESSIONS.filter(function (x) { return x[0] === s; })[0][1]; }
  function average(a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; }
  function lapTime(sec) {
    var ms = Math.round(sec * 1000), m = Math.floor(ms / 60000);
    return m + ':' + ((ms % 60000) / 1000).toFixed(3).padStart(6, '0');
  }
  function seconds(text) { var p = String(text || '').replace("'", ':').split(':'); return p.length === 2 ? p[0] * 60 + parseFloat(p[1]) : NaN; }
  function pct(v) { return v < 0.005 ? '–' : Math.round(v * 100) + '%'; }
  function roundInfo() { return rounds.filter(function (r) { return r.short === short; })[0] || { name: short }; }
  function weather(s) {
    var w = part('SESSION_WEATHER_DATA')[s === 'q' ? 'q2' : s];
    return w ? String(w).split(' | ').slice(0, 3).map(function (x) { return x.replace(/^(Air|Track): (.*)$/, function (m, k, v) { return v.replace('C', '') + ' ' + k.toLowerCase(); }); }).join(' · ') : '';
  }

  // Best long run of every rider: average of its steady laps (js/stint_classifier.js finds the runs)
  function longRuns(s) {
    var stints = part('EVENT_' + s.toUpperCase() + '_STINTS_DATA'), all = tyresOf(s), out = [];
    // The stints call "M" a wet tyre: they fill the holes of data/tyres in dry sessions only
    var dry = all && !/"[WI]"/.test(JSON.stringify(all));
    Object.keys(stints).forEach(function (name) {
      var runs = stints[name].runs || [], used = lookup(all, name), best = null;
      runs.forEach(function (run, i) {
        if (run.stintType !== 'PACE') return;
        var laps = (run.flying || []).filter(function (x) { return x > 0; }).sort(function (a, b) { return a - b; });
        if (laps.length < 5) return;
        var mid = laps[laps.length >> 1];
        laps = laps.filter(function (x) { return x <= mid * 1.012; });
        if (laps.length < 5) return;
        var pace = average(laps), known = used && used.length === runs.length ? used[i] : dry && run.front && run.rear ? [run.front, run.rear] : null;
        if (!best || pace < best.value) best = { name: name, value: pace, laps: laps.length, tyres: known ? known[0] + known[1] : '' };
      });
      if (best) out.push(best);
    });
    return out.sort(function (a, b) { return a.value - b.value; });
  }

  // ---------- Drawing ----------
  function font(ctx, size, weight) { ctx.font = (weight || 400) + ' ' + size + 'px Inter, sans-serif'; }
  function text(ctx, s, x, y, size, weight, colour, align, max) {
    font(ctx, size, weight);
    s = t(String(s));
    while (max && size > 16 && ctx.measureText(s).width > max) font(ctx, --size, weight);
    ctx.fillStyle = colour || C.text;
    ctx.textAlign = align || 'left';
    ctx.fillText(s, x, y);
    return ctx.measureText(s).width;
  }
  function box(ctx, x, y, w, h, r, colour) {
    ctx.beginPath();
    ctx.roundRect(x, y, Math.max(w, 1), h, r);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  function wrap(ctx, s, max) {
    var lines = [''];
    s.split(' ').forEach(function (word) {
      var last = lines[lines.length - 1], next = last ? last + ' ' + word : word;
      if (last && ctx.measureText(next).width > max) lines.push(word); else lines[lines.length - 1] = next;
    });
    return lines;
  }
  function badges(ctx, pair, x, y, r) {
    pair.split('').forEach(function (c, i) {
      var cx = x + r + i * (2 * r + 6);
      ctx.beginPath();
      ctx.arc(cx, y, r - 2, 0, Math.PI * 2);
      ctx.lineWidth = r / 5;
      ctx.strokeStyle = TYRE[c] || C.sub;
      ctx.stroke();
      text(ctx, c, cx, y + r * 0.36, Math.round(r), 700, TYRE[c] || C.sub, 'center');
    });
  }
  function riderColour(name) { var s = lookup(styles, name); return (s && s.color) || '#9aa0a6'; }
  function chip(ctx, name, y, h) {
    box(ctx, LEFT + 62, y, 8, h, 4, riderColour(name));
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  function heads(ctx, list) {
    list.forEach(function (h) { text(ctx, h[0], h[1], TOP - 14, 22, 600, C.sub, h[2] || 'right', h[3]); });
    ctx.fillStyle = C.line;
    ctx.fillRect(LEFT, TOP, RIGHT - LEFT, 2);
  }
  var ROW = (BOTTOM - TOP) / ROWS, NAME = LEFT + 86;
  function rowStart(ctx, i, place, name, max) {
    var y = TOP + i * ROW;
    text(ctx, place, LEFT + 44, y + 48, 28, 600, C.sub, 'right');
    chip(ctx, name, y + 18, 54);
    text(ctx, name, NAME, y + 46, 33, 700, C.text, 'left', max);
    if (i) { ctx.fillStyle = 'rgba(58,58,66,0.6)'; ctx.fillRect(LEFT, y, RIGHT - LEFT, 1); }
    return y;
  }
  function track(ctx, y, share, colour) {
    box(ctx, NAME, y, RIGHT - NAME, 8, 4, C.panel);
    if (share > 0.003) box(ctx, NAME, y, (RIGHT - NAME) * share, 8, 4, colour);
  }

  // Times and gap to the first: long runs, race pace, qualifying
  function drawTimes(ctx, card) {
    var list = card.rows.slice(0, ROWS), best = list[0].value, worst = list[list.length - 1].value - best || 1;
    heads(ctx, [['Rider', NAME, 'left']].concat(card.rows[0].tyres ? [['Tyres', 632]] : [], card.extra ? [[card.extra, 730, 'right', 84]] : [], [[card.head, 900], ['Gap', RIGHT]]));
    list.forEach(function (r, i) {
      var y = rowStart(ctx, i, i + 1, r.name, 400);
      if (r.tyres) badges(ctx, r.tyres, 562, y + 36, 17);
      if (r.extra != null) text(ctx, r.extra, 730, y + 46, 28, 400, C.sub, 'right');
      text(ctx, lapTime(r.value), 900, y + 46, 33, 700, C.text, 'right');
      text(ctx, i ? '+' + (r.value - best).toFixed(3) : '–', RIGHT, y + 46, 28, 400, C.main, 'right');
      track(ctx, y + 64, (r.value - best) / worst, riderColour(r.name));
    });
  }
  function drawForecast(ctx, card) {
    heads(ctx, [['Rider', NAME, 'left']].concat(card.rows[0].tyres ? [['Tyres', 632]] : [], [['Pace', 790], ['Win', 896], ['Podium', RIGHT]]));
    card.rows.slice(0, ROWS).forEach(function (r, i) {
      var y = rowStart(ctx, i, i + 1, r.rider, 400);
      if (r.tyres) badges(ctx, r.tyres, 562, y + 36, 17);
      text(ctx, r.pace ? lapTime(r.pace) : '–', 790, y + 46, 28, 400, C.main, 'right');
      text(ctx, pct(r.win), 896, y + 46, 28, 400, C.main, 'right');
      text(ctx, pct(r.podium), RIGHT, y + 46, 33, 700, C.text, 'right');
      track(ctx, y + 64, r.podium, riderColour(r.rider));
    });
  }
  // Forecast place (ring) and real one (dot) on the same line
  function drawCheck(ctx, card) {
    var n = card.places, at = function (p) { return NAME + 10 + (RIGHT - NAME - 20) * (p - 1) / (n - 1); };
    heads(ctx, [['Rider', NAME, 'left'], ['Forecast ○', 800], ['Result ●', RIGHT]]);
    card.rows.slice(0, ROWS).forEach(function (r, i) {
      var y = rowStart(ctx, i, r.pos, r.name, 540), colour = riderColour(r.name), a = at(r.forecast), b = at(r.pos), line = y + 68;
      text(ctx, 'P' + r.forecast, 800, y + 46, 28, 400, C.main, 'right');
      text(ctx, 'P' + r.pos, RIGHT, y + 46, 33, 700, C.text, 'right');
      ctx.fillStyle = C.line;
      ctx.fillRect(NAME, line - 1, RIGHT - NAME, 2);
      ctx.fillStyle = colour;
      ctx.fillRect(Math.min(a, b), line - 2, Math.abs(a - b), 4);
      [[a, true], [b, false]].forEach(function (p) {
        ctx.beginPath();
        ctx.arc(p[0], line, p[1] ? 9 : 6, 0, Math.PI * 2);
        ctx.fillStyle = p[1] ? C.bg : colour;
        ctx.fill();
        if (p[1]) { ctx.strokeStyle = colour; ctx.lineWidth = 3; ctx.stroke(); }
      });
    });
  }
  // Runs of a session: one block per run, as long as its laps, in the colour of the rear tyre
  function drawRuns(ctx, card) {
    var list = card.rows.slice(0, ROWS), most = Math.max.apply(null, list.map(function (r) { return r.total; }));
    var x = LEFT, used = {};
    list.forEach(function (r) { r.runs.forEach(function (run) { used[run[1] === 'I' ? 'W' : run[1]] = true; }); });
    'SMHW'.split('').filter(function (c) { return used[c]; }).forEach(function (c) {
      box(ctx, x, TOP - 33, 22, 22, 5, TYRE[c]);
      x += 32 + text(ctx, TYRE_NAME[c], x + 32, TOP - 14, 22, 600, C.sub) + 26;
    });
    text(ctx, 'Laps', RIGHT, TOP - 14, 22, 600, C.sub, 'right');
    ctx.fillStyle = C.line;
    ctx.fillRect(LEFT, TOP, RIGHT - LEFT, 2);
    list.forEach(function (r, i) {
      var y = TOP + i * ROW, from = NAME, unit = (RIGHT - NAME) / most;
      if (i) { ctx.fillStyle = 'rgba(58,58,66,0.6)'; ctx.fillRect(LEFT, y, RIGHT - LEFT, 1); }
      text(ctx, r.pos, LEFT + 44, y + 48, 28, 600, C.sub, 'right');
      chip(ctx, r.name, y + 14, 62);
      text(ctx, r.name, NAME, y + 36, 28, 700, C.text);
      text(ctx, String(r.total), RIGHT, y + 36, 26, 400, C.main, 'right');
      r.runs.forEach(function (run) {
        var w = run[2] * unit, label = run[0] + '-' + run[1];
        box(ctx, from, y + 48, w - 3, 30, 5, TYRE[run[1]] || C.sub);
        font(ctx, 20, 700);
        if (ctx.measureText(label).width + 8 < w) text(ctx, label, from + (w - 3) / 2, y + 70, 20, 700, '#18181c', 'center');
        from += w;
      });
    });
  }
  // Race: riders grouped by the tyres they started with
  function drawChoices(ctx, card) {
    var groups = card.rows, y = TOP - 34, gap = 18, room = BOTTOM - y;
    font(ctx, 27, 400);
    var need = groups.map(function (g) { g.lines = wrap(ctx, g.names.join(', '), RIGHT - LEFT - 64); return 118 + g.lines.length * 38; });
    while (groups.length > 1 && need.reduce(function (a, b) { return a + b + gap; }, -gap) > room) { groups.pop(); need.pop(); }
    groups.forEach(function (g, i) {
      box(ctx, LEFT, y, RIGHT - LEFT, need[i], 14, C.panel);
      badges(ctx, g.pair, LEFT + 30, y + 54, 27);
      text(ctx, TYRE_NAME[g.pair[0]] + ' front, ' + TYRE_NAME[g.pair[1]].toLowerCase() + ' rear', LEFT + 170, y + 50, 32, 700, C.text, 'left', 500);
      text(ctx, 'Best result: P' + g.best.pos + ' ' + g.best.name, LEFT + 170, y + 84, 24, 400, C.sub, 'left', 540);
      text(ctx, String(g.names.length), RIGHT - 30, y + 56, 48, 800, C.text, 'right');
      text(ctx, g.names.length === 1 ? 'rider' : 'riders', RIGHT - 30, y + 84, 22, 400, C.sub, 'right');
      g.lines.forEach(function (l, k) { text(ctx, l, LEFT + 32, y + 126 + k * 38, 27, 400, C.main); });
      y += need[i] + gap;
    });
  }

  function noteOf(card) { return t(card.note) + (card.more ? ' ' + t(card.more) : ''); }
  function draw(canvas, card) {
    var ctx = canvas.getContext('2d'), accent = CLASSES[cls].accent, gp = roundInfo();
    canvas.width = W;
    canvas.height = tall ? 1920 : 1350;
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, canvas.height);
    // 9:16: smaller and higher, clear of the buttons and texts TikTok and the Stories put on the image
    if (tall) { ctx.translate(26, 210); ctx.scale(0.89, 0.89); }
    else { ctx.fillStyle = accent; ctx.fillRect(0, 0, W, 10); }
    font(ctx, 26, 700);
    var tag = CLASSES[cls].label + ' ' + year;
    box(ctx, LEFT, 50, ctx.measureText(tag).width + 36, 46, 8, accent);
    text(ctx, tag, LEFT + 18, 82, 26, 700);
    if (logo) ctx.drawImage(logo, RIGHT - 250, 40, 250, 250 * logo.height / logo.width);
    text(ctx, card.title, LEFT, 178, 62, 800, C.text, 'left', RIGHT - LEFT);
    text(ctx, [t(gp.name), t(card.after ? 'After ' + sessionName(session) : sessionName(session)), t(weather(session))].filter(Boolean).join(' · '), LEFT, 228, 31, 400, C.main, 'left', RIGHT - LEFT);
    card.draw(ctx, card);
    font(ctx, 22, 400);
    wrap(ctx, noteOf(card), 660).slice(0, 3).forEach(function (l, i) {
      if (I18N.add) { var same = {}; same[l] = l; I18N.add(same); }   // already translated: its lines must not be again
      text(ctx, l, LEFT, 1262 + i * 28, 22, 400, C.sub);
    });
    text(ctx, 'overrevving.it', RIGHT, 1276, 32, 800, C.text, 'right');
    text(ctx, 'Unofficial analysis', RIGHT, 1306, 20, 400, C.sub, 'right');
  }

  // ---------- Which images a session has ----------
  function build() {
    var out = [], tyres = tyresOf(session), stats = part('EVENT_STATS_DATA')[session], order = results(session);
    var isRace = Boolean(stats && stats.riders && stats.riders.length);

    if (isRace) {
      var dist = Math.max.apply(null, stats.riders.map(function (r) { return r.laps || 0; }));
      var rows = stats.riders.filter(function (r) { return r.avgPace && (r.cleanLaps || 0) >= dist / 2; }).map(function (r) {
        var used = lookup(tyres, r.rider);
        return { name: r.rider, value: r.avgPace, tyres: used && used.length === 1 ? used[0][0] + used[0][1] : '', extra: r.pos ? 'P' + r.pos : 'DNF' };
      }).sort(function (a, b) { return a.value - b.value; });
      if (rows.length > 2) out.push({ id: 'pace', title: 'Race pace', head: 'Average', extra: 'Result', rows: rows, draw: drawTimes, note: 'Average of the clean laps, for riders with at least half the race. Bars: gap to the fastest average.' });

      var target = data.forecast && data.forecast.targets && data.forecast.targets[session];
      if (target && target.actual && !target.wet && !target.cancelled) {
        var stage = target.stages[target.stages.length - 1], real = target.actual;
        var both = stage.riders.map(function (r) { var a = lookup(real, r.rider); return a && a.pos ? { name: r.rider, forecast: r.pos, pos: a.pos } : null; })
          .filter(Boolean).sort(function (a, b) { return a.pos - b.pos; });
        if (both.length > 2) out.push({ id: 'check', title: 'Forecast and result', rows: both, places: Math.max.apply(null, both.map(function (r) { return Math.max(r.pos, r.forecast); })), draw: drawCheck,
          note: 'Forecast made before the race.', more: stage.error ? 'Average error among the riders who finished: ' + stage.error.places.toFixed(1) + ' places.' : '' });
      }
    } else if (session === 'q' || session === 'sp' || session === 'spq') {
      var quali = order.map(function (r) { return { name: r.rider, value: seconds(r.time) }; }).filter(function (r) { return r.value > 0; }).sort(function (a, b) { return a.value - b.value; });
      if (quali.length > 2) out.push({ id: 'laps', title: 'Fastest laps', head: 'Lap', rows: quali, draw: drawTimes, note: 'Bars: gap to the fastest lap.' });
    } else {
      var runs = longRuns(session).map(function (r) { r.extra = r.laps; return r; });
      if (runs.length > 2) {
        if (!runs.slice(0, ROWS).every(function (r) { return r.tyres; })) runs.forEach(function (r) { r.tyres = ''; });
        out.push({ id: 'longruns', title: 'Long run pace', head: 'Average', extra: 'Laps', rows: runs, draw: drawTimes, note: 'Best long run of each rider: average of at least 5 steady laps. Bars: gap to the fastest average.' });
      }
    }

    if (tyres && isRace) {
      var groups = {};
      order.forEach(function (r) {
        var used = lookup(tyres, r.rider);
        if (!used || !used.length || !TYRE_NAME[used[0][0]] || !TYRE_NAME[used[0][1]]) return;
        var pair = used[0][0] + used[0][1], g = groups[pair] = groups[pair] || { pair: pair, names: [], best: null };
        g.names.push(r.rider);
        if (!g.best) g.best = { name: r.rider, pos: r.pos };
      });
      var list = Object.keys(groups).map(function (k) { return groups[k]; }).filter(function (g) { return g.best.pos; }).sort(function (a, b) { return b.names.length - a.names.length; });
      if (list.length > 1) out.push({ id: 'tyres', title: 'Tyre choices', rows: list, draw: drawChoices, note: 'Tyres at the start, riders in finishing order.' });
    } else if (tyres && order.length) {
      var bars = order.map(function (r) {
        var used = (lookup(tyres, r.rider) || []).filter(function (x) { return x[2] > 0; });
        return { pos: r.pos, name: r.rider, runs: used, total: used.reduce(function (s, x) { return s + x[2]; }, 0) };
      }).filter(function (r) { return r.total; });
      if (bars.length > 2) out.push({ id: 'tyres', title: 'Tyres used', rows: bars, draw: drawRuns, note: 'One block per run, front-rear tyre. Colour: rear tyre. Riders in session order.' });
    }

    var targets = (data.forecast && data.forecast.targets) || {};
    Object.keys(FORECASTS).forEach(function (k) {
      var now = targets[k] && !targets[k].cancelled && targets[k].stages.filter(function (s) { return s.after === session; })[0];
      if (now && now.riders.length) out.push({ id: 'forecast-' + k, title: FORECASTS[k], after: true, rows: now.riders, draw: drawForecast, note: 'Calculated from the pace of the weekend, for a dry race. In order of expected place, bars: chance of a podium.' });
    });
    return out;
  }

  // ---------- Texts to paste ----------
  function link() { return 'https://overrevving.it/' + (I18N.lang === 'en' ? '' : I18N.lang + '/') + CLASSES[cls].page + '?year=' + year + '&round=' + short + '&session=' + session; }
  function postTitle(card) {
    return '[OC] ' + CLASSES[cls].label + ' ' + t(roundInfo().name) + ' ' + year + ': ' + t(card.title) + ' (' + t(card.after ? 'After ' + sessionName(session) : sessionName(session)) + ')';
  }
  function postText(card) {
    var top = card.rows.slice(0, 3), lines;
    if (card.draw === drawChoices) lines = card.rows.map(function (g) { return g.pair[0] + '-' + g.pair[1] + ': ' + g.names.length; });
    else if (card.draw === drawRuns) lines = [];
    else lines = top.map(function (r, i) {
      return (i + 1) + '. ' + (r.name || r.rider) + ' ' + (card.draw === drawForecast ? t('Podium') + ' ' + pct(r.podium) : card.draw === drawCheck ? '(' + t('Forecast') + ' P' + r.forecast + ')' : lapTime(r.value));
    });
    return [postTitle(card).replace('[OC] ', '')].concat(lines, ['', noteOf(card), '', link(), '', '#' + CLASSES[cls].label + ' #' + t(roundInfo().name).replace(/[^0-9A-Za-zÀ-ž]/g, '') + ' #overrevving']).join('\n');
  }

  // ---------- Page ----------
  function fileOf(canvas, card) {
    return new Promise(function (ok) {
      canvas.toBlob(function (b) { ok(new File([b], ['overrevving', year, cls, short, session, card.id].join('-').toLowerCase() + (tall ? '-story' : '') + '.png', { type: 'image/png' })); }, 'image/png');
    });
  }
  function save(file) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
  }
  function canShare() {
    try { return Boolean(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.png', { type: 'image/png' })] })); } catch (e) { return false; }
  }
  function send(files) {
    if (canShare()) return navigator.share({ files: files }).catch(function () { /* closed by the user */ });
    files.forEach(save);
  }
  function button(label, run) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'social-btn';
    b.textContent = label;
    b.onclick = function () { run(b); };
    return b;
  }
  function copy(b, value) {
    var label = b.textContent;
    navigator.clipboard.writeText(value).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = 'Not copied'; })
      .then(function () { setTimeout(function () { b.textContent = label; }, 1500); });
  }
  function show() {
    var host = $('images');
    cards = build();
    host.textContent = '';
    $('all').hidden = cards.length < 2;
    if (!cards.length) { host.innerHTML = '<p class="social-note">No images for this session yet.</p>'; return; }
    cards.forEach(function (card) {
      var box = document.createElement('article'), canvas = card.canvas = document.createElement('canvas'), row = document.createElement('div');
      draw(canvas, card);
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', card.title);
      row.className = 'social-row';
      row.append(button(canShare() ? 'Share image' : 'Download', function () { fileOf(canvas, card).then(function (f) { send([f]); }); }),
        button('Copy title', function (b) { copy(b, postTitle(card)); }), button('Copy text', function (b) { copy(b, postText(card)); }));
      box.className = 'social-card';
      box.append(canvas, row);
      host.append(box);
    });
  }

  function options(select, list, value) {
    select.textContent = '';
    list.forEach(function (x) { select.add(new Option(x[1], x[0], false, x[0] === value)); });
  }
  function drawAll() {
    var ready = SESSIONS.filter(function (s) { return results(s[0]).length; });
    if (!ready.some(function (s) { return s[0] === session; })) session = ready.length ? ready[ready.length - 1][0] : '';
    options($('session'), ready, session);
    remember();
    if (session) show(); else { cards = []; $('all').hidden = true; $('images').innerHTML = '<p class="social-note">No images for this session yet.</p>'; }
  }
  function remember() {
    var q = new URLSearchParams(location.search);
    q.set('cat', cls); q.set('round', short); q.set('session', session);
    history.replaceState(null, '', location.pathname + '?' + q.toString());
  }
  function loadRound(again) {
    var mine = again ? request : ++request, c = cls, y = year, s = short;
    return Promise.all([getJson('/data/rounds/' + y + '/' + c + '/' + s + '.json'), getJson('/data/forecast/' + c + '/' + y + '/' + s + '.json'), c === 'motogp' ? getJson('/data/tyres/motogp/' + y + '.json') : null]).then(function (d) {
      if (mine !== request || (again && !d[0])) return;   // another GP was chosen meanwhile
      var now = JSON.stringify([d[0], d[1], d[2] && d[2].rounds[s]]);
      if (again && now === seen) return;
      // New session while the page is open: show it, if the last one was on screen
      var select = $('session');
      if (again && select.selectedIndex === select.options.length - 1) session = '';
      seen = now;
      data = { round: d[0] || {}, forecast: d[1], tyres: d[2] };
      drawAll();
    });
  }
  function loadClass() {
    var mine = ++request, c = cls;
    return siteSeasonYear(c).then(function (y) {
      return Promise.all([getJson('/data/calendars/' + y + '.json'), getJson('/data/rounds/' + y + '/' + c + '/index.json')]).then(function (d) {
        if (mine !== request) return;
        year = String(y);
        var cal = d[0] || { series: {} }, names = cal.series[c === 'sbk' ? 'sbk' : 'motogp'] || [], ready = (d[1] && d[1].withResults) || [];
        rounds = (c === 'sbk' ? names.map(function (r) { return { short: r.code, name: r.name }; }) : (cal.motogp_rounds || []).map(function (r) {
          var n = parseInt(String(r.round).slice(1), 10), found = names.filter(function (x) { return x.round === n; })[0];
          return { short: r.short, name: found ? found.name : r.name };
        })).filter(function (r) { return ready.indexOf(r.short) >= 0; });
        if (!rounds.some(function (r) { return r.short === short; })) short = rounds.length ? rounds[rounds.length - 1].short : '';
        options($('round'), rounds.map(function (r) { return [r.short, r.name]; }), short);
        styles = {};
        var own = c === 'motogp' && hasMotoGPRiderStyles(year) ? getMotoGPRiderStyles(year) : c !== 'sbk' && Number(year) === RIDER_STYLES_SEASON ? RIDER_STYLES : null;
        return (own ? Promise.resolve(styles = own) : applySeasonRiderStyles(styles, c, year)).then(function () { return mine === request ? loadRound() : null; });
      });
    });
  }

  function start() {
    var q = new URLSearchParams(location.search);
    if (CLASSES[q.get('cat')]) cls = q.get('cat');
    short = String(q.get('round') || '').toUpperCase();
    session = String(q.get('session') || '');
    $('cat').value = cls;
    $('cat').onchange = function () { cls = this.value; session = ''; loadClass(); };
    $('round').onchange = function () { short = this.value; session = ''; loadRound(); };
    $('session').onchange = function () { session = this.value; remember(); show(); };
    $('format').onchange = function () { tall = this.value === 'tall'; if (data && session) show(); };
    $('all').textContent = canShare() ? 'Share all' : 'Download all';
    $('all').onclick = function () { Promise.all(cards.map(function (c) { return fileOf(c.canvas, c); })).then(send); };
    logo = new Image();
    logo.src = '/logo.png';
    Promise.all([logo.decode().catch(function () { logo = null; }), document.fonts.load('400 20px Inter', 'aé'), document.fonts.load('800 20px Inter', 'aě')])
      .catch(function () { /* the system font */ }).then(loadClass);
    setInterval(function () { if (!document.hidden && data && short) loadRound(true); }, 60000);
  }
  document.addEventListener('DOMContentLoaded', start);
})();
