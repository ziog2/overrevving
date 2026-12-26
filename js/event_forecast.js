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
    url = 'data/forecast/' + cls + '/' + year + '/' + short + '.json';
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
      '<p class="fc-note">' + note(t, stage) + '</p></div>';
  }

  // How the forecast is made: what changes between the championships
  function method() {
    var tyres = series === 'motogp', sbk = series === 'sbk', races = count() > 1;
    return 'The <b>pace</b> comes from the fastest laps and the long runs of the weekend, compared at the same ' + (tyres ? 'tyre and tyre age' : 'age of the run') + ', ' +
      'and from the form of rider and bike in the last races' + (sbk ? '; for the later races also from those already run in the weekend' : races ? '; for the race also from the Sprint' : '') + '. ' +
      (tyres ? 'The <b>tyres</b> come from what the rider and the others used in each session. ' : 'The <b>tyres</b> are not considered: the official data of this championship does not include them. ') +
      'The <b>place</b> follows the pace; after ' + (sbk ? 'the Superpole' : 'qualifying') + ' the grid adds a ' + (series === 'moto2' ? '' : 'small ') + 'bonus or malus' +
      (series === 'motogp' || series === 'moto3' ? ' and, for the race, the usual starts and comebacks of the rider move the place a little' : '') + '. ' +
      (sbk ? 'The front of the Race 2 grid comes from the first nine of the Superpole Race. ' : '');
  }

  function inner() {
    var wet = (data.wet || []).filter(function (s) { return SESSIONS[s]; }).map(function (s) { return SESSIONS[s]; });
    return TARGETS.map(function (x) { return block(x[0], x[1]); }).join('') +
      '<details class="fc-how"' + (count() === 1 && window.matchMedia('(min-width: 1000px)').matches ? ' open' : '') + '><summary>How it works</summary><p>' + method() + 'Wet sessions are left out' +
      (wet.length ? ' (here: ' + wet.join(', ') + ')' : '') + '. Each forecast only uses what was known at that moment. ' +
      '<a href="practice.html?' + (series === 'motogp' ? '' : 'cat=' + series + '&') + 'year=' + data.season + '">How riders and manufacturers work</a></p></details>';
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
