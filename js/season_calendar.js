// Overrevving – season calendar list in the F1 format, shared by the season pages.
// Row: "N. Name" + badges, then "weekend dates · circuit"; on the right the winner (past),
// a LIVE badge (weekend running) or the countdown (next round).
(function () {
  'use strict';
  var DAY = 864e5;
  var fmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function day(iso) { return new Date(iso + 'T12:00:00'); }
  function range(a, b) {
    if (a.toDateString() === b.toDateString()) return fmt.format(b);
    if (a.getMonth() === b.getMonth()) return a.getDate() + '–' + fmt.format(b);
    return fmt.format(a) + ' – ' + fmt.format(b);
  }
  function countdown(ms) {
    if (ms <= 0) return 'now';
    var d = Math.floor(ms / DAY), h = Math.floor(ms % DAY / 36e5);
    return d ? d + 'd ' + h + 'h' : h + 'h';
  }

  // ev: { num, name, date (race day, ISO), start (ISO, optional), circuit, weather, href, done,
  //       preview (address used until the weekend starts) }
  // Returns the events with .status = past | live | next | upcoming
  function withStatus(events) {
    var now = Date.now(), nextFound = false;
    return events.map(function (ev) {
      var start = ev.start ? new Date(ev.start + 'T00:00:00') : new Date(new Date(ev.date + 'T00:00:00').getTime() - 2 * DAY);
      var end = new Date(ev.date + 'T23:59:59');
      if (ev.start === ev.date) end = new Date(end.getTime() + DAY / 2);  // Supercross: American evening, the morning after in Europe
      var st;
      if (ev.done || end.getTime() < now) st = 'past';
      else if (start.getTime() <= now) st = 'live';
      else if (!nextFound) st = 'next';
      else st = 'upcoming';
      if (st === 'live' || st === 'next') nextFound = true;
      return Object.assign({}, ev, { status: st, startDate: start });
    });
  }

  // opts: { el, countEl, events, winners: { num: [{ name, col, code }] }, roundWord }
  function render(opts) {
    var evs = withStatus(opts.events || []);
    var winners = opts.winners || {};
    var done = 0;
    var h = evs.map(function (ev) {
      if (ev.status === 'past') done++;
      var cls = ev.status === 'past' ? ' past' : (ev.status === 'live' || ev.status === 'next') ? ' next' : '';
      var right = '';
      var w = winners[ev.num];
      if (w) right = w.map(function (x) {
        return '<span class="cal-winner" title="' + esc(x.name) + '"><span class="team-dot" style="background:' + esc(x.col || '#888') + '"></span>' + esc(x.code || x.name) + '</span>';
      }).join('');
      else if (ev.status === 'live') right = '<span class="cal-badge live">LIVE WEEKEND</span>';
      else if (ev.status === 'next') right = 'in ' + countdown(ev.startDate.getTime() - Date.now());
      else if (ev.status === 'past') right = '<span class="cal-check" title="Completed">✓</span>';
      var wet = ev.weather && /wet|rain/i.test(ev.weather);
      var badges = (ev.badge ? ' <span class="cal-badge">' + esc(ev.badge) + '</span>' : '') +
        (wet ? ' <span class="cal-badge wet" title="' + esc(ev.weather) + '">WET</span>' : '');
      var end = day(ev.endDate || ev.date);
      var sub = range(ev.start ? day(ev.start) : new Date(end.getTime() - 2 * DAY), end) + (ev.circuit ? ' · ' + esc(ev.circuit) : '');
      var href = (ev.status === 'next' || ev.status === 'upcoming') && ev.preview || ev.href;
      var tag = href ? 'a' : 'div';
      return '<' + tag + (href ? ' href="' + esc(href) + '"' : '') + ' class="cal-item' + cls + '"' +
        (ev.weather ? ' title="' + esc(ev.weather) + '"' : '') + '>' +
        '<div><div class="cal-name">' + esc(ev.label || ev.num) + '. ' + esc(ev.name) + badges + '</div>' +
        '<div class="cal-date">' + sub + '</div></div><div class="cal-right">' + right + '</div></' + tag + '>';
    }).join('');
    opts.el.innerHTML = h || '<div class="empty">Calendar not available</div>';
    if (opts.countEl) {
      var n = evs.length;
      opts.countEl.textContent = n ? done + '/' + n + ' completed (' + Math.round(done / n * 100) + '%)' : '';
    }
  }

  // Static preview of a Grand Prix or, with series 'sbk', of a WorldSBK round (build_gp_previews.py)
  window.gpPreviewHref = function (year, name, series) {
    return 'results/' + year + '/' + (series || 'motogp') + '/' + name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.html';
  };

  // Renders now, then again with the winners read from data/grid/<year>/<cat>.json.
  // opts.code(name): initials and race number of the winner ("MM93")
  window.renderSeasonCalendar = function (opts) {
    render(opts);
    if (!opts.gridCat || !window.getResultsGridData) return;
    window.getResultsGridData(opts.gridCat, opts.year).then(function (g) {
      var winners = {};
      // Main race winner; SBK cells hold "Race 1·Race 2", so a weekend can have two winners
      (g.rounds || []).forEach(function (r, i) {
        var num = parseInt(String(r.round).replace(/\D/g, ''), 10);
        var list = [];
        if (r.winner) { // MXGP, MX2 and Supercross: overall winner of the event
          if (r.winner.length) winners[num] = r.winner.map(function (n) { return { name: n, col: opts.colour ? opts.colour(n) : null, code: opts.code ? opts.code(n) : null }; });
          return;
        }
        [0, 1].forEach(function (part) {
          (g.riders || []).some(function (rd) {
            var c = rd.cells && rd.cells[i];
            if (c && String(c[0]).split('·')[part] === '1') {
              if (!list.some(function (w) { return w.name === rd.name; })) list.push({ name: rd.name, col: opts.colour ? opts.colour(rd.name) : null, code: opts.code ? opts.code(rd.name) : null });
              return true;
            }
            return false;
          });
        });
        if (list.length) winners[num] = list;
      });
      opts.winners = winners;
      render(opts);
    }).catch(function () {});
  };
})();
