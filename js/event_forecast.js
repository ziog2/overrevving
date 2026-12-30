// Race forecast on the event pages of MotoGP, Moto2, Moto3 and WorldSBK: tab "Forecast" (js/session_tabs.js).
// Data: data/forecast/<class>/<year>/<GP>.json, computed after every completed session by
// .github/scripts/build_forecast.py (which explains the method). This file only draws it.
(function () {
  'use strict';
  var url = null, data = null, series = 'motogp', chosen = {}, all = {};
  var SESSIONS = { fp1: 'FP1', pr: 'Practice', fp2: 'FP2', fp3: 'FP3', spq: 'Sprint Quali', q: 'Qualifying', sprint: 'Sprint', wup: 'Warm Up',
    sp: 'Superpole', race1: 'Race 1', spr: 'SP Race' };
  var TARGETS = [['sprint', 'Sprint'], ['race', 'Race'], ['race1', 'Race 1'], ['spr', 'Superpole Race'], ['race2', 'Race 2']];
  var SHORT_LIST = 10;

  // Before the page is drawn; false when the GP has no forecast yet
  window.loadEventForecast = function (cls, year, short) {
    series = cls;
    url = '/data/forecast/' + cls + '/' + year + '/' + short + '.json';
    return read().then(function (d) {
      if (!d || !data || d.gp !== data.gp || d.season !== data.season) { chosen = {}; all = {}; }
      data = d;
      return Boolean(d);
    });
  };
  function read() {
    return fetch(url, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
  }
  // Asked every minute on race weekends (watchEventRound): the tyres can arrive after the results
  window.eventForecastChanged = function () {
    return read().then(function (d) { return Boolean(d) && JSON.stringify(d) !== JSON.stringify(data); });
  };

  window.tyreBadges = function (pair, title) {
    var names = { S: 'Soft', M: 'Medium', H: 'Hard', W: 'Wet', I: 'Intermediate' };
    return '<span class="tyres" title="' + (title || (names[pair[0]] + ' front, ' + names[pair[1]].toLowerCase() + ' rear')) + '">' +
      pair.split('').map(function (c) { return '<i class="tyre tyre-' + c + '">' + c + '</i>'; }).join('') + '</span>';
  };
  function signed(v, digits) { return (v < 0 ? '−' : '+') + Math.abs(v).toFixed(digits); }
  function count() { return Object.keys(data.targets).length; }
  function pct(v) { return v < 0.005 ? '–' : Math.round(v * 100) + '%'; }

  function current(t) {
    var stages = data.targets[t].stages;
    return stages.filter(function (s) { return s.after === chosen[t]; })[0] || stages[stages.length - 1];
  }

  function rows(t, stage) {
    var real = data.targets[t].actual, quali = stage.riders.some(function (r) { return r.bonus != null; });
    var list = stage.riders.filter(function (r, i) { return all[t] || i < SHORT_LIST || isRiderFavorite(r.rider); });
    return list.map(function (r) {
      var a = real && real[r.rider], done = '';
      if (real) {
        var out = !a ? '–' : a.pos == null ? '<span class="pos-dnf">DNF</span>' : 'P' + a.pos;
        done = '<td class="fc-real">' + out + (a && a.tyres ? tyreBadges(a.tyres) : '') + '</td>';
      }
      return resultRow(r.rider, posSpan(r.pos),
        (r.tyres ? '<td class="fc-tyres">' + tyreBadges(r.tyres, 'Front ' + pct(r.sure[0]) + ' sure, rear ' + pct(r.sure[1]) + ' sure') + '</td>' : '') +
        '<td class="time-cell">' + (r.pace ? formatLapTime(r.pace) : signed(r.gap, 2) + '%') + '</td>' +
        (quali ? '<td class="fc-grid ' + (r.bonus < 0 ? 'up' : 'down') + '" title="Effect of the grid, seconds per lap' + (r.grid ? ' (P' + r.grid + ')' : '') + (r.habit ? ' · starts and comebacks: ' + signed(r.habit, 1) + ' places' : '') + '">' + signed(r.bonus, 2) + '</td>' : '') +
        (count() === 1 ? '<td class="fc-podium fc-more-col">' + pct(r.win) + '</td>' : '') + '<td class="fc-podium">' + pct(r.podium) + '</td>' +
        (count() === 1 ? '<td class="fc-podium fc-more-col">' + pct(r.top10) + '</td>' : '') + done);
    }).join('');
  }

  function note(t, stage) {
    var target = data.targets[t], e = stage.error;
    if (target.cancelled) return 'This race was cancelled.';
    if (target.wet) return 'It was a wet race: the forecast is for the dry and is not counted.';
    if (!e) return 'For a dry race. Updated after every completed session.';
    var parts = ['Average error: <b>' + e.places.toFixed(1) + ' places</b>'];
    if (e.pace != null) parts.push('<b>' + e.pace.toFixed(2) + 's</b> of pace');
    if (e.front != null) parts.push('tyres right: <b>' + Math.round(e.front * 100) + '%</b> front, <b>' + Math.round(e.rear * 100) + '%</b> rear');
    return parts.join(' · ');
  }

  // Weather: of the race, and of the dry sessions the pace of the chosen forecast is based on
  function conditions(t, stage) {
    var all = data.weather || {}, race = all[t], after = data.targets[t].stages.map(function (s) { return s.after; });
    var dry = after.slice(0, after.indexOf(stage.after) + 1).filter(function (s) { return all[s] && !all[s].wet; });
    var used = dry.filter(function (s) { return s !== 'fp1' || dry.length === 1; }).map(function (s) { return all[s]; });   // FP1 only when alone
    var tiles = [];
    function range(k) {
      var v = used.map(function (w) { return w[k]; }), lo = Math.min.apply(null, v), hi = Math.max.apply(null, v);
      return (lo === hi ? lo : lo + '–' + hi) + '°';
    }
    if (race) tiles.push([race.wet ? 'Race, wet' : 'Race, dry', race.air + '° air · ' + race.track + '° track']);
    if (used.length) tiles.push([used.length === 1 ? 'In the session used' : 'In the ' + used.length + ' sessions used', range('air') + ' air · ' + range('track') + ' track']);
    return tiles;
  }

  // Forecast and real average lap of the riders in the table, fastest in the race first
  function comparison(t, stage) {
    var real = data.targets[t].actual, tiles = conditions(t, stage), chart = '';
    var both = !real || data.targets[t].wet ? [] : stage.riders.map(function (r, i) {
      var a = real[r.rider];
      return a && a.pace && r.pace ? { name: r.rider, forecast: r.pace, real: a.pace, diff: a.pace - r.pace, shown: all[t] || i < SHORT_LIST || isRiderFavorite(r.rider) } : null;
    }).filter(Boolean);
    var list = both.filter(function (r) { return r.shown; }).sort(function (a, b) { return a.real - b.real; });
    if (list.length > 1) {
      var mean = both.reduce(function (s, r) { return s + r.diff; }, 0) / both.length;
      tiles.push(['Field against the forecast', Math.abs(mean) < 0.05 ? 'As forecast' : Math.abs(mean).toFixed(2) + 's a lap ' + (mean > 0 ? 'slower' : 'faster')]);
      var times = list.reduce(function (s, r) { return s.concat(r.forecast, r.real); }, []);
      var lo = Math.min.apply(null, times), hi = Math.max.apply(null, times), at = function (v) { return ((v - lo) / (hi - lo) * 100).toFixed(1) + '%'; };
      chart = '<div class="fc-legend"><span><i class="fc-dot forecast"></i>Forecast</span><span><i class="fc-dot"></i>Race</span><span class="fc-diff">Difference</span></div>' +
        list.map(function (r) {
          var tip = r.name + ': forecast ' + formatLapTime(r.forecast) + ', race ' + formatLapTime(r.real);
          return '<div class="fc-pair' + (isRiderFavorite(r.name) ? ' favorite' : '') + '" title="' + tip.replace(/"/g, '&quot;') + '"><span class="fc-who">' + formatName(r.name) + '</span><span class="fc-line">' +
            '<i class="fc-gap ' + (r.diff > 0 ? 'slower' : 'faster') + '" style="left:' + at(Math.min(r.forecast, r.real)) + ';right:calc(100% - ' + at(Math.max(r.forecast, r.real)) + ')"></i>' +
            '<i class="fc-dot forecast" style="left:' + at(r.forecast) + '"></i><i class="fc-dot" style="left:' + at(r.real) + '"></i></span><span class="fc-diff">' + signed(r.diff, 2) + 's</span></div>';
        }).join('') +
        '<div class="fc-pair fc-axis"><span class="fc-who"></span><span class="fc-line"><span>' + formatLapTime(lo) + '</span><span>' + formatLapTime(hi) + '</span></span><span class="fc-diff"></span></div>';
    }
    if (!tiles.length) return '';
    return '<div class="fc-compare"><div class="fc-head"><b>' + (chart ? 'Race pace: forecast and real' : 'Weather') + '</b>' + (chart ? '<span>Forecast after ' + SESSIONS[stage.after] + '</span>' : '') + '</div><div class="fc-tiles">' + tiles.map(function (x) {
      return '<div><span>' + x[0] + '</span><b>' + x[1] + '</b></div>';
    }).join('') + '</div>' + chart + '</div>';
  }

  function block(t, title) {
    var target = data.targets[t];
    if (!target) return '';
    var stage = current(t), quali = stage.riders.some(function (r) { return r.bonus != null; });
    var hidden = stage.riders.length > SHORT_LIST;
    return '<div class="fc-block" data-target="' + t + '">' +
      '<div class="fc-head"><b>' + title + '</b><div class="fp1-toggle-group" role="group" aria-label="Forecast after">' + target.stages.map(function (s) {
        return '<button type="button" class="fp1-toggle-btn' + (s === stage ? ' active' : '') + '" onclick="setForecastStage(\'' + t + '\',\'' + s.after + '\')">' + SESSIONS[s.after] + '</button>';
      }).join('') + '</div></div>' +
      '<table class="standings-table fc-table"><thead><tr><th class="star-col"></th><th>#</th><th>Rider</th>' + (stage.riders[0].tyres ? '<th title="Front and rear">Tyres</th>' : '') +
      '<th style="text-align:right" title="Average lap of the race">Pace</th>' + (quali ? '<th title="Bonus or malus from the grid, seconds per lap">Grid</th>' : '') +
      (count() === 1 ? '<th class="fc-more-col" title="Chance of winning">Win</th>' : '') + '<th title="Chance of a podium">Podium</th>' +
      (count() === 1 ? '<th class="fc-more-col" title="Chance of a place in the first ten">Top 10</th>' : '') + (target.actual ? '<th>Result</th>' : '') + '</tr></thead><tbody>' + rows(t, stage) + '</tbody></table>' +
      (hidden ? '<button type="button" class="fc-more" onclick="toggleForecastRiders(\'' + t + '\')">' + (all[t] ? 'Show top ' + SHORT_LIST : 'Show all riders') + '</button>' : '') +
      '<p class="fc-note">' + note(t, stage) + '</p>' + (count() > 1 ? comparison(t, stage) : '') + '</div>';
  }

  // How the forecast is made: what changes between the championships
  function method() {
    var tyres = series === 'motogp', sbk = series === 'sbk', races = count() > 1;
    return 'The <b>pace</b> comes from the fastest laps and the long runs of the weekend, compared at the same ' + (tyres ? 'tyre and tyre age' : 'age of the run') + ', ' +
      'and from the form of rider and bike in the last races' + (sbk ? '; for the later races also from those already run in the weekend' : races ? '; for the race also from the Sprint' : '') + '. ' +
      'For the pace, FP1 counts only until the next dry session. ' +
      'The best lap of ' + (sbk ? 'the Superpole' : 'qualifying') + ' is worth a quarter of the fastest laps. ' +
      (tyres ? 'The <b>tyres</b> come only from what the rider and the others used in this weekend, session by session: the choices made in qualifying and at other GPs do not count. ' : 'The <b>tyres</b> are not considered: the official data of this championship does not include them. ') +
      'The <b>place</b> follows the pace; after ' + (sbk ? 'the Superpole' : 'qualifying') + ' the grid adds a ' + (series === 'moto2' ? '' : 'small ') + 'bonus or malus' +
      (series === 'motogp' || series === 'moto3' ? ' and, for the race, the usual starts and comebacks of the rider move the place a little' : '') + '. ' +
      (sbk ? 'The front of the Race 2 grid comes from the first nine of the Superpole Race. ' : '');
  }

  function inner() {
    var wet = (data.wet || []).filter(function (s) { return SESSIONS[s]; }).map(function (s) { return SESSIONS[s]; });
    var only = count() === 1 && Object.keys(data.targets)[0];
    return TARGETS.map(function (x) { return block(x[0], x[1]); }).join('') + '<div class="fc-side">' + (only ? comparison(only, current(only)) : '') +
      '<details class="fc-how"' + (count() === 1 && window.matchMedia('(min-width: 1000px)').matches ? ' open' : '') + '><summary>How it works</summary><p>' + method() + 'Wet sessions are left out' +
      (wet.length ? ' (here: ' + wet.join(', ') + ')' : '') + '. Each forecast only uses what was known at that moment. The <b>temperatures</b> are shown but not used: in the races so far they explained little or nothing of the difference between forecast and real pace. ' +
      '<a href="practice.html?' + (series === 'motogp' ? '' : 'cat=' + series + '&') + 'year=' + data.season + '">How riders and manufacturers work</a> · ' +
      '<a href="forecast.html?' + (series === 'motogp' ? '' : 'cat=' + series + '&') + 'year=' + data.season + '">How good the forecasts are</a></p></details></div>';
  }

  window.forecastCard = function () {
    if (!data || !data.targets || !Object.keys(data.targets).length) return '';
    return '<div class="col-card" data-session="forecast"><div class="col-header forecast-header"><div class="col-header-title">&#x1F52E; FORECAST</div>' +
      '<div class="col-header-sub">' + (series === 'motogp' ? 'Tyres, race pace' : 'Race pace') + ' and finishing place</div></div><div class="fc-body fc-n' + count() + '" id="forecast-body">' + inner() + '</div></div>';
  };
  function draw() {
    var host = document.getElementById('forecast-body'), how = host && host.querySelector('.fc-how');
    if (!host) return;
    var open = how && how.open;
    host.innerHTML = inner();
    host.querySelector('.fc-how').open = Boolean(open);
  }
  window.setForecastStage = function (t, after) { chosen[t] = after; draw(); };
  window.toggleForecastRiders = function (t) { all[t] = !all[t]; draw(); };
})();
