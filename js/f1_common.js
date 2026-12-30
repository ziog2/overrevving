// Overrevving – Formula 1 shared helpers (f1.html, f1_event.html).
// Data: data/f1/<year>_season.json and data/rounds/<year>/f1/<NN>.json,
// written by .github/scripts/update_f1.py (Jolpica + OpenF1, free APIs).
(function () {
  'use strict';

  var F1 = window.F1 = {};

  F1.SESSION_LABELS = { FP1: 'Practice 1', FP2: 'Practice 2', FP3: 'Practice 3', SQ: 'Sprint Qualifying', S: 'Sprint', Q: 'Qualifying', R: 'Race' };
  F1.SESSION_SHORT = { FP1: 'FP1', FP2: 'FP2', FP3: 'FP3', SQ: 'Sprint Quali', S: 'Sprint', Q: 'Qualifying', R: 'Race' };
  F1.SESSION_MINUTES = { FP1: 60, FP2: 60, FP3: 60, SQ: 45, S: 60, Q: 60, R: 120 };

  F1.getJson = function (url) {
    return fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Math.floor(Date.now() / 60000), { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error(r.status + ' ' + url); return r.json(); });
  };

  F1.loadSeason = function (year) {
    return F1.getJson('/data/f1/' + year + '_season.json').then(function (s) {
      s.driverById = {}; s.teamById = {};
      (s.teams || []).forEach(function (t) { s.teamById[t.id] = t; });
      (s.drivers || []).forEach(function (d) { s.driverById[d.id] = d; });
      return s;
    });
  };

  F1.loadRound = function (year, round) {
    return F1.getJson('/data/rounds/' + year + '/f1/' + String(round).padStart(2, '0') + '.json');
  };

  // Two official colours are too close to another team's (Audi to Ferrari, Cadillac to Haas): a clearer shade
  var OWN_COLOURS = { audi: '#ff9aa2', cadillac: '#ffffff' };
  F1.teamColour = function (season, teamId) {
    if (OWN_COLOURS[teamId]) return OWN_COLOURS[teamId];
    var t = season.teamById[teamId];
    return '#' + ((t && t.col) || '888888');
  };
  F1.driverName = function (season, id) {
    var d = season.driverById[id];
    return d ? d.first + ' ' + d.last : id;
  };

  F1.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  // 83.456 -> "1:23.456"
  F1.lap = function (sec) {
    if (sec == null || isNaN(sec)) return '–';
    var m = Math.floor(sec / 60), s = sec - m * 60;
    return (m ? m + ':' + (s < 10 ? '0' : '') : '') + s.toFixed(3);
  };
  F1.delta = function (sec) {
    if (sec == null || isNaN(sec)) return '';
    return (sec >= 0 ? '+' : '−') + Math.abs(sec).toFixed(3);
  };
  F1.parseLap = function (t) {
    if (!t) return null;
    var p = String(t).split(':'), v = 0;
    for (var i = 0; i < p.length; i++) v = v * 60 + parseFloat(p[i]);
    return isNaN(v) ? null : v;
  };

  var dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
  var dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  var timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
  F1.fmtDay = function (iso) { return iso ? dateFmt.format(new Date(iso.length <= 10 ? iso + 'T12:00:00Z' : iso)) : ''; };
  F1.fmtWeekday = function (iso) { return iso ? dayFmt.format(new Date(iso)) : ''; };
  F1.fmtTime = function (iso) { return iso ? timeFmt.format(new Date(iso)) : ''; };
  F1.tzName = function () {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' '); } catch (e) { return 'local time'; }
  };

  // Weekend range "4–6 Dec"
  F1.weekendRange = function (round) {
    var times = Object.keys(round.sessions || {}).map(function (k) { return round.sessions[k]; }).sort();
    if (!times.length) return F1.fmtDay(round.date);
    var a = new Date(times[0]), b = new Date(times[times.length - 1]);
    if (a.getMonth() === b.getMonth()) return a.getDate() + '–' + dateFmt.format(b);
    return dateFmt.format(a) + ' – ' + dateFmt.format(b);
  };

  // Status of a round compared with now: 'past' | 'live' | 'next' | 'upcoming'
  F1.roundStatus = function (rounds) {
    var now = Date.now(), nextFound = false, out = {};
    rounds.forEach(function (r) {
      var times = Object.keys(r.sessions || {}).map(function (k) { return Date.parse(r.sessions[k]); });
      var start = Math.min.apply(null, times.length ? times : [Date.parse(r.date)]);
      var end = Date.parse(r.sessions && r.sessions.R ? r.sessions.R : r.date + 'T18:00:00Z') + 3 * 3600e3;
      if (now > end) out[r.round] = 'past';
      else if (now >= start - 12 * 3600e3) { out[r.round] = 'live'; nextFound = true; }
      else if (!nextFound) { out[r.round] = 'next'; nextFound = true; }
      else out[r.round] = 'upcoming';
    });
    return out;
  };

  F1.countdown = function (iso) {
    var ms = Date.parse(iso) - Date.now();
    if (ms <= 0) return 'now';
    var d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4);
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : m + 'm';
  };

  // ---------- Calendar export (.ics) with every session at its real time ----------
  F1.downloadICS = function (season) {
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var stamp = function (d) {
      return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + 'T' +
        pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + '00Z';
    };
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Overrevving//F1 ' + season.season + '//EN',
      'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Formula 1 ' + season.season];
    var now = stamp(new Date());
    season.rounds.forEach(function (r) {
      Object.keys(r.sessions).forEach(function (code) {
        var start = new Date(r.sessions[code]);
        var end = new Date(start.getTime() + (F1.SESSION_MINUTES[code] || 60) * 60000);
        lines.push('BEGIN:VEVENT', 'UID:f1-' + season.season + '-' + r.round + '-' + code + '@overrevving.it',
          'DTSTAMP:' + now, 'DTSTART:' + stamp(start), 'DTEND:' + stamp(end),
          'SUMMARY:F1 ' + r.race + ' – ' + F1.SESSION_LABELS[code],
          'LOCATION:' + r.circuit + ', ' + r.locality + ', ' + r.country, 'END:VEVENT');
      });
    });
    lines.push('END:VCALENDAR');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
    a.download = 'f1_' + season.season + '_calendar.ics';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  };

  // ---------- Favourite drivers ----------
  // Same store as the other pages (js/season.js: one list per season, keys
  // "<series>:<full name>", e.g. "f1:Lando Norris") for the season shown.
  function favSet() { return window.siteLoadFavs(); }
  F1.favKey = function (season, driverId) {
    var d = season.driverById[driverId];
    return 'f1:' + (d ? d.first + ' ' + d.last : driverId);
  };
  F1.isFav = function (key) { return favSet().has(key); };
  F1.favCount = function () { var n = 0; favSet().forEach(function (k) { if (k.indexOf('f1:') === 0) n++; }); return n; };
  F1.toggleFav = function (key) {
    var s = favSet();
    if (s.has(key)) s.delete(key); else s.add(key);
    window.siteSaveFavs(s);
    document.dispatchEvent(new CustomEvent('favoriteschange', { detail: key }));
  };
  F1.favButton = function (key) {
    var on = F1.isFav(key);
    return '<button class="fav-btn' + (on ? ' active' : '') + '" data-fav="' + F1.esc(key) + '" title="Favourite driver">★</button>';
  };
  // Clicks on any ★ of the page
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.fav-btn[data-fav]');
    if (b) { e.preventDefault(); F1.toggleFav(b.dataset.fav); }
  });

  // ---------- Charts ----------
  F1.charts = {};
  F1.chartDefaults = function () {
    if (!window.Chart) return;
    Chart.defaults.color = '#999';
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.font.size = 11;
    Chart.defaults.borderColor = 'rgba(255,255,255,0.06)';
    Chart.defaults.plugins.legend.labels.boxWidth = 10;
    Chart.defaults.plugins.legend.labels.boxHeight = 10;
    Chart.defaults.plugins.tooltip.backgroundColor = 'rgba(20,20,24,0.95)';
    Chart.defaults.plugins.tooltip.borderColor = '#3a3a42';
    Chart.defaults.plugins.tooltip.borderWidth = 1;
    Chart.defaults.animation = false;
  };
  var logo = new Image();
  var watermark = {
    id: 'watermarkLogo',
    beforeDraw: function (chart) {
      if (!logo.complete || !logo.naturalWidth || !chart.chartArea) return;
      var ctx = chart.ctx, w = 220, h = logo.naturalHeight / logo.naturalWidth * w;
      ctx.save(); ctx.globalAlpha = 0.09;
      ctx.drawImage(logo, chart.chartArea.left + 12, chart.chartArea.top + 10, w, h);
      ctx.restore();
    }
  };
  // Chart.js is loaded when the first chart comes near the screen, and every chart is drawn at that moment
  var library = null, waiting = {};
  function script(src) {
    return new Promise(function (done, fail) {
      var el = document.createElement('script');
      el.src = src; el.onload = done; el.onerror = fail;
      document.head.appendChild(el);
    });
  }
  function loadLibrary() {
    if (!library) {
      logo.src = '/logo.png';
      library = Promise.all([script('/js/chart.min.js').then(function () { return script('/js/chart_legend.js'); }), logo.decode().catch(function () {})]).then(F1.chartDefaults);
      library.catch(function () { library = null; });
    }
    return library;
  }
  function draw(el) {
    loadLibrary().then(function () {
      var config = waiting[el.id];
      if (!config || !el.isConnected) return;
      delete waiting[el.id];
      if (F1.charts[el.id]) F1.charts[el.id].destroy();
      F1.charts[el.id] = new Chart(el, config);
    }).catch(function (e) { console.error(e); });
  }
  var near = 'IntersectionObserver' in window ? new IntersectionObserver(function (seen) {
    seen.forEach(function (x) {
      if (!x.isIntersecting) return;
      near.unobserve(x.target);
      x.target.near = true;
      draw(x.target);
    });
  }, { rootMargin: '500px 0px' }) : null;
  F1.chart = function (id, config) {
    var el = document.getElementById(id);
    if (!el) return;
    config.plugins = (config.plugins || []).concat([watermark]);
    waiting[id] = config;
    if (el.near || !near) draw(el); else near.observe(el);
  };
  F1.downloadChart = function (id, title) {
    var c = F1.charts[id];
    if (!c) return;
    var src = c.canvas, out = document.createElement('canvas');
    out.width = src.width; out.height = src.height;
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#2c2c32'; ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(src, 0, 0);
    var a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = (title || id).toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.png';
    a.click();
  };

  // Two drivers of the same team: the second one gets a dashed line.
  F1.dashForTeammates = function (items, teamOf) {
    var seen = {};
    return items.map(function (it) {
      var t = teamOf(it);
      var dash = seen[t] ? [5, 4] : [];
      seen[t] = true;
      return dash;
    });
  };
})();
