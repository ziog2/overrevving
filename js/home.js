// Overrevving – home page: countdown of every championship, "Next up" and
// "Latest winners" strip. Data: data/home.json
// (built by .github/scripts/build_home.py).
(function () {
  'use strict';
  var HOUR = 36e5, DAY = 864e5;
  var FAMILY = { motogp: 'gp', moto2: 'gp', moto3: 'gp', sbk: 'sbk', f1: 'f1', mxgp: 'mx', mx2: 'mx', sx450: 'sx', sx250e: 'sx', sx250w: 'sx' };
  var LABEL = { motogp: 'MotoGP', moto2: 'Moto2', moto3: 'Moto3', sbk: 'SBK', f1: 'F1', mxgp: 'MXGP', mx2: 'MX2', sx450: 'SX 450', sx250e: 'SX 250E', sx250w: 'SX 250W' };
  var fmtDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
  var fmtWeekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });
  var fmtTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function localDay(iso) { return new Date(iso.slice(0, 10) + 'T00:00:00'); }
  function left(ms) {
    var d = Math.floor(ms / DAY), h = Math.floor(ms % DAY / HOUR), m = Math.floor(ms % HOUR / 6e4);
    return d >= 10 ? d + 'd' : d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : Math.max(1, m) + 'm';
  }

  // Time to the start; by the day when the source gives only the date
  function away(st, now) {
    if (st.timed) return 'in ' + left(st.at - now);
    var days = Math.round((st.at - new Date(now).setHours(0, 0, 0, 0)) / DAY);
    return days <= 1 ? 'tomorrow' : 'in ' + days + 'd';
  }

  // Sources often give no end time (or the start again) for races
  function sessionEnd(s, series) {
    var a = Date.parse(s.start), b = s.end ? Date.parse(s.end) : 0;
    return b > a ? b : a + (series === 'f1' && s.name === 'Race' ? 2 : 1) * HOUR;
  }

  // Where an event is now: null when over, else
  // { live, session, at (ms of the next start), timed (false: only the date is known) }
  function eventState(ev, now) {
    if (ev.sessions && ev.sessions.length) {
      for (var i = 0; i < ev.sessions.length; i++) {
        var s = ev.sessions[i];
        if (/FINISHED|CANCEL/i.test(s.status || '') || sessionEnd(s, ev.series) <= now) continue;
        var at = Date.parse(s.start);
        return { live: at <= now, session: s.name, at: at, timed: true };
      }
      return null;
    }
    var start = localDay(ev.start).getTime();
    // Supercross races in the American evening: the morning after in Europe
    var end = localDay(ev.end).getTime() + DAY + (FAMILY[ev.series] === FAMILY.sx450 ? 12 * HOUR : 0);
    if (end <= now) return null;
    return { live: start <= now, session: '', at: start, timed: false };
  }

  // First race event of a championship that is not over. Moto2 and Moto3 race
  // with MotoGP, but their sessions are published later: MotoGP's date is used.
  window.homeNextRace = function (events, series, now) {
    function first(id) {
      return (events || []).filter(function (e) { return e.series === id && e.kind === 'race'; })
        .map(function (e) { return { ev: e, st: eventState(e, now) }; })
        .filter(function (x) { return x.st; })[0] || null;
    }
    var own = first(series);
    if (series !== 'moto2' && series !== 'moto3') return own;
    var gp = first('motogp');
    if (!gp || (own && own.st.at <= gp.st.at + 3 * DAY)) return own;
    // MotoGP still racing this weekend, this class already finished: look further on
    var done = (events || []).some(function (e) { return e.series === series && e.name === gp.ev.name && !eventState(e, now); });
    if (done) {
      return (events || []).filter(function (e) { return e.series === 'motogp' && e.kind === 'race' && e.name !== gp.ev.name; })
        .map(function (e) { return { ev: e, st: eventState(e, now) }; }).filter(function (x) { return x.st; })[0] || null;
    }
    return { ev: gp.ev, st: gp.st.timed ? { live: false, session: '', at: localDay(gp.ev.start).getTime(), timed: false } : gp.st };
  };

  function shortSession(n) {
    return n.replace('Free Practice ', 'FP').replace('Sprint Qualifying', 'Sprint Q').replace('Qualifying ', 'Q').replace('Qualifying', 'Q');
  }

  // Live now, or next session within 3 days
  window.homeIsClose = function (next, now) { return next.st.live || (next.st.timed && next.st.at - now < 3 * DAY); };

  // Text under the championship name
  window.homeCountdownText = function (next, now) {
    var ev = next.ev, st = next.st;
    if (st.live) return st.session ? '🔴 LIVE · ' + ev.name + ' ' + shortSession(st.session) : (ev.day ? '🏁 Race day · ' : '🏁 This weekend · ') + ev.name;
    var ms = st.at - now;
    if (ms <= 0) return '🏁 This weekend · ' + ev.name;
    if (homeIsClose(next, now)) {
      var d = new Date(st.at);
      return '🏁 ' + ev.name + ' ' + shortSession(st.session) + ' · ' + fmtWeekday.format(d) + ' ' + fmtTime.format(d) + ' (' + left(ms) + ')';
    }
    return '🏁 ' + ev.name + ' ' + away(st, now);
  };

  function dates(ev) {
    var plain = ev.day || ev.dates;
    var a = plain ? localDay(ev.start) : new Date(ev.start), b = plain ? localDay(ev.end) : new Date(ev.end);
    if (a.toDateString() === b.toDateString()) return fmtWeekday.format(a) + ' ' + fmtDay.format(a);
    return (a.getMonth() === b.getMonth() ? a.getDate() : fmtDay.format(a)) + '–' + fmtDay.format(b);
  }
  function badge(series) { return '<span class="hs-badge cat-' + series + '">' + LABEL[series] + '</span>'; }

  // Next event of each family (Grand Prix, SBK, F1, motocross, supercross), soonest first
  function nextUp(events, visible, now) {
    var groups = [];
    (events || []).forEach(function (ev) {
      if (!visible.has(ev.series)) return;
      var st = eventState(ev, now);
      if (!st) return;
      var fam = FAMILY[ev.series];
      var g = groups.filter(function (x) { return x.fam === fam; })[0];
      if (!g) { groups.push({ fam: fam, ev: ev, st: st, series: [ev.series] }); return; }
      if (ev.name !== g.ev.name || ev.kind !== g.ev.kind) return;
      if (g.series.indexOf(ev.series) === -1) g.series.push(ev.series);
      // Same weekend: the class on track, or the one starting first
      if ((st.live && !g.st.live) || (st.live === g.st.live && st.at < g.st.at)) { g.ev = ev; g.st = st; }
    });
    return groups.sort(function (a, b) { return (b.st.live - a.st.live) || (a.st.at - b.st.at); }).slice(0, 4);
  }

  // Minutes between two checks for new data while the page is open: often from one
  // hour before an event to 12 hours after it, seldom on the other days
  window.homeRefreshMinutes = function (events, now) {
    return (events || []).some(function (e) {
      return Date.parse(e.start) - HOUR <= now && now <= Date.parse(e.end) + 12 * HOUR;
    }) ? 2 : 10;
  };

  window.renderHomeStrip = function (el, home, visible) {
    var now = Date.now();
    var cards = nextUp(home && home.events, visible, now).map(function (g) {
      var ev = g.ev, st = g.st, d = new Date(st.at);
      var when = st.timed && !st.live && st.at - now < 7 * DAY
        ? fmtWeekday.format(d) + ' ' + fmtDay.format(d) + ', ' + fmtTime.format(d) + ' · ' + st.session
        : dates(ev) + (st.live && st.session ? ' · ' + st.session : '');
      var order = Object.keys(FAMILY);
      g.series.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
      return '<a class="hs-card" href="' + esc(st.live && ev.url ? ev.url : ev.preview || 'calendar.html') + '">' +
        '<span class="hs-top">' + g.series.map(badge).join('') +
        '<span class="hs-in' + (st.live ? ' live' : '') + '">' + (st.live ? (st.session ? 'LIVE' : 'NOW') : away(st, now)) + '</span></span>' +
        '<span class="hs-name">' + esc(ev.name) + '</span><span class="hs-sub">' + esc(when) + '</span></a>';
    });
    var won = ((home && home.winners) || []).map(function (c) {
      var rows = c.rows.filter(function (r) { return visible.has(r.series); });
      if (!rows.length) return '';
      return '<div class="hs-card hs-won"><span class="hs-top"><span class="hs-name">' + esc(c.name) + '</span><span class="hs-in">' +
        (c.date ? fmtDay.format(localDay(c.date)) : '') + '</span></span>' + rows.map(function (r) {
          return '<a class="hs-row" href="' + esc(r.url) + '"><span class="hs-badge cat-' + r.series + '">' + esc(r.label) + '</span>' + esc(formatName(r.name)) + '</a>';
        }).join('') + '</div>';
    }).filter(Boolean);
    function group(title, list) {
      return list.length ? '<div class="hs-group"><h2 class="hs-title">' + title + '</h2><div class="hs-cards">' + list.join('') + '</div></div>' : '';
    }
    el.innerHTML = group('Next up', cards) + group('Latest winners', won);
  };
})();
