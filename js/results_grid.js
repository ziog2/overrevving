// Overrevving – "Season at a glance" results grid, shared by the season pages
// (motogp.html, category.html, f1.html). Data for MotoGP/Moto2/Moto3/SBK:
// data/grid/<year>/<category>.json (built by .github/scripts/build_results_grid.py).
// Model: { cat (favourites key prefix), rounds: [{code, name, href?}], riders: [{name, label?, col?, pts,
//          cells: [[text, cls, sprintWin, tooltip]]}], note }
(function () {
  'use strict';
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var LEGEND = '<div class="rg-legend"><span><i class="cell p1"></i>Win</span><span><i class="cell p2"></i>2nd</span>' +
    '<span><i class="cell p3"></i>3rd</span><span><i class="cell pts"></i>Points</span><span><i class="cell out"></i>Not classified</span></div>';

  window.renderResultsGrid = function (el, model) {
    if (typeof el === 'string') el = document.getElementById(el);
    if (!el) return;
    if (!model || !model.rounds || !model.rounds.length) { el.innerHTML = '<div class="rg-empty">No race results yet</div>'; return; }
    var h = '<div class="rg-wrap"><table class="rg-table"><thead><tr><th class="rg-sticky">' + esc(model.title || 'Rider') + '</th>';
    model.rounds.forEach(function (r) {
      var label = esc(r.label || String(r.code || '').slice(0, 3).toUpperCase());
      h += '<th class="rg-rnd" title="' + esc(r.name) + '">' + (r.href ? '<a href="' + esc(r.href) + '">' + label + '</a>' : label) + '</th>';
    });
    h += '<th class="rg-pts">Pts</th></tr></thead><tbody>';
    var favs;
    try { favs = new Set(JSON.parse(localStorage.getItem('overrevving_favorites') || '[]')); } catch (e) { favs = new Set(); }
    model.riders.forEach(function (rd) {
      var fav = model.cat && favs.has(model.cat + ':' + rd.name);
      h += '<tr' + (fav ? ' class="favorite"' : '') + '><td class="rg-sticky">' + (fav ? '<span class="rg-star">★</span>' : '') + '<span class="rg-bar"' + (rd.col ? ' style="background:' + esc(rd.col) + '"' : '') + '></span>' +
        esc(rd.label || rd.name) + '</td>';
      rd.cells.forEach(function (c) {
        h += '<td class="cell ' + esc(c[1] || '') + '"' + (c[3] ? ' title="' + esc(c[3]) + '"' : '') + '>' + esc(c[0]) +
          (c[2] ? '<sup>S</sup>' : '') + '</td>';
      });
      h += '<td class="rg-pts"><b>' + esc(rd.pts) + '</b></td></tr>';
    });
    el.innerHTML = h + '</tbody></table></div>' + LEGEND;
  };

  // data/grid/<year>/<cat>.json, fetched once per page (also used by js/season_header.js)
  var gridCache = {};
  window.getResultsGridData = function (cat, year) {
    var key = year + '/' + cat;
    if (!gridCache[key]) {
      gridCache[key] = fetch('data/grid/' + key + '.json', { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    }
    return gridCache[key];
  };

  // Loads data/grid/<year>/<cat>.json and renders it; options.href(round) builds the column link,
  // options.colour(name) the rider colour, options.label(name) the shown name.
  window.loadResultsGrid = function (el, cat, year, options) {
    options = options || {};
    var box = typeof el === 'string' ? document.getElementById(el) : el;
    var panel = box && box.closest('[data-results-grid]');
    return window.getResultsGridData(cat, year)
      .then(function (src) {
        var g = JSON.parse(JSON.stringify(src));
        g.rounds.forEach(function (r) { if (options.href) r.href = options.href(r); });
        g.riders.forEach(function (rd) {
          if (options.colour) rd.col = options.colour(rd.name);
          if (options.label) rd.label = options.label(rd.name);
        });
        g.cat = cat;
        if (panel) {
          panel.style.display = '';
          var note = panel.querySelector('[data-grid-note]');
          if (note) note.textContent = g.note || '';
        }
        window.renderResultsGrid(box, g);
      })
      .catch(function () { if (panel) panel.style.display = 'none'; });
  };
})();
