// Overrevving – "Season at a glance" results grid, shared by the season pages
// (motogp.html, category.html, f1.html). Data for MotoGP/Moto2/Moto3/SBK:
// data/grid/<year>/<category>.json (built by .github/scripts/build_results_grid.py).
// Model: { cat (favourites key prefix), year, rounds: [{code, name, href?}], riders: [{name, label?, col?, pts,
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

  // PNG button in the title bar of the panel
  var PNG = '<svg viewBox="0 0 24 24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg><span>PNG</span>';
  function addDownload(el, model) {
    var head = el.closest('.panel') && el.closest('.panel').querySelector('.panel-head');
    if (!head) return;
    var b = head.querySelector('.chart-download-btn');
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'chart-download-btn';
      b.title = 'Download PNG';
      b.innerHTML = PNG;
      head.appendChild(b);
    }
    b.onclick = function () { downloadGrid(model); };
  }

  // The whole grid as a picture: 1920 px wide, 1080 px high or more when the riders need it
  var CELL = { // same colours as .cell.* in css/site.css
    p1: ['rgba(255,215,0,0.30)', '#fff'], p2: ['rgba(189,195,199,0.28)', '#fff'], p3: ['rgba(230,126,34,0.30)', '#fff'],
    pts: ['rgba(46,204,113,0.14)', '#bfe9cf'], out: ['rgba(231,76,60,0.14)', '#ff8a7a']
  };
  function downloadGrid(model) {
    var logo = new Image();
    logo.src = '/logo.png';
    logo.decode().catch(function () {}).then(function () {
      var FONT = 'Inter, system-ui, sans-serif', cat = String(model.cat || '').toUpperCase();
      var year = model.year || '';
      var W = 1920, padX = 60, top = 130, headH = 34, foot = 70, n = model.riders.length;
      var rowH = Math.min(44, Math.max(26, Math.floor((1080 - top - headH - foot) / n)));
      var H = Math.max(1080, top + headH + n * rowH + foot);
      var nameW = 270, ptsW = 90, colW = (W - padX * 2 - nameW - ptsW) / model.rounds.length;
      var cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      var c = cv.getContext('2d');
      function text(s, x, y, font, color, align, max) {
        c.font = font + ' ' + FONT; c.fillStyle = color; c.textAlign = align || 'left'; c.textBaseline = 'middle';
        if (max) c.fillText(s, x, y, max); else c.fillText(s, x, y);
      }
      c.fillStyle = '#2c2c32';
      c.fillRect(0, 0, W, H);
      text('SEASON AT A GLANCE', padX, 54, 'bold 34px', '#fff');
      text('OVERREVVING · ' + cat + ' ' + year, padX, 96, '600 18px', '#888');
      if (logo.naturalWidth) {
        c.globalAlpha = 0.6;
        c.drawImage(logo, W - padX - 260, 40, 260, logo.naturalHeight / logo.naturalWidth * 260);
        c.globalAlpha = 1;
      }
      var y = top + headH / 2;
      text(String(model.title || 'Rider').toUpperCase(), padX, y, '700 14px', '#999');
      model.rounds.forEach(function (r, i) {
        text(r.label || String(r.code || '').slice(0, 3).toUpperCase(), padX + nameW + colW * (i + 0.5), y, '700 14px', '#999', 'center', colW - 2);
      });
      text('PTS', W - padX, y, '700 14px', '#999', 'right');
      model.riders.forEach(function (rd, k) {
        var t = top + headH + k * rowH;
        y = t + rowH / 2;
        c.fillStyle = '#3a3a42';
        c.fillRect(padX, t, W - padX * 2, 1);
        c.fillStyle = rd.col || '#555';
        c.fillRect(padX, t + 5, 5, rowH - 10);
        text(rd.label || rd.name, padX + 16, y, '600 17px', '#eee', 'left', nameW - 24);
        rd.cells.forEach(function (cell, i) {
          var st = CELL[cell[1]], x = padX + nameW + colW * i, s = String(cell[0] == null ? '' : cell[0]);
          if (st) { c.fillStyle = st[0]; c.fillRect(x + 1, t + 2, colW - 2, rowH - 3); }
          text(s, x + colW / 2, y, '600 16px', st ? st[1] : '#aaa', 'center', colW - 4);
          if (cell[2]) text('S', x + colW / 2 + c.measureText(s).width / 2 + 7, y - 6, '700 11px', '#f1c40f', 'center');
        });
        text(String(rd.pts), W - padX, y, 'bold 17px', '#fff', 'right');
      });
      var lx = padX;
      [['p1', 'Win'], ['p2', '2nd'], ['p3', '3rd'], ['pts', 'Points'], ['out', 'Not classified']].forEach(function (l) {
        c.fillStyle = CELL[l[0]][0];
        c.fillRect(lx, H - 42, 16, 16);
        text(l[1], lx + 24, H - 33, '600 15px', '#bbb');
        lx += 24 + c.measureText(l[1]).width + 28;
      });
      if (model.riders.some(function (rd) { return rd.cells.some(function (x) { return x[2]; }); })) {
        text('S', lx, H - 33, '700 15px', '#f1c40f');
        text(model.cat === 'sbk' ? 'Superpole Race winner' : ((window.siteOffroad && window.siteOffroad(model.cat)) || {}).shortRace ? 'Qualifying Race winner' : 'Sprint winner', lx + 18, H - 33, '600 15px', '#bbb');
      }
      var a = document.createElement('a');
      a.download = (model.cat || 'season') + '_season_at_a_glance' + (year ? '_' + year : '') + '.png';
      a.href = cv.toDataURL('image/png');
      a.click();
    });
  }

  window.renderResultsGrid = function (el, model) {
    if (typeof el === 'string') el = document.getElementById(el);
    if (!el) return;
    if (!model || !model.rounds || !model.rounds.length) { el.innerHTML = '<div class="rg-empty">No race results yet</div>'; return; }
    // Motocross grids have up to 80 riders: they scroll inside the panel
    var tall = window.siteOffroad && window.siteOffroad(model.cat) && model.riders.length > 25;
    var h = '<div class="rg-wrap' + (tall ? ' rg-tall' : '') + '"><table class="rg-table"><thead><tr><th class="rg-sticky">' + esc(model.title || 'Rider') + '</th>';
    model.rounds.forEach(function (r) {
      var label = esc(r.label || String(r.code || '').slice(0, 3).toUpperCase());
      h += '<th class="rg-rnd" title="' + esc(r.name) + '">' + (r.href ? '<a href="' + esc(r.href) + '">' + label + '</a>' : label) + '</th>';
    });
    h += '<th class="rg-pts">Pts</th></tr></thead><tbody>';
    var favs;
    favs = window.siteLoadFavs ? window.siteLoadFavs() : new Set(); // favourites of the season shown (js/season.js)
    model.riders.forEach(function (rd) {
      var fav = model.cat && favs.has(model.cat + ':' + rd.name);
      h += '<tr><td class="rg-sticky' + (fav ? ' rg-fav' : '') + '">' + (fav ? '<span class="rg-star">★</span>' : '') + '<span class="rg-bar"' + (rd.col ? ' style="background:' + esc(rd.col) + '"' : '') + '></span>' +
        esc(rd.label || rd.name) + '</td>';
      rd.cells.forEach(function (c) {
        h += '<td class="cell ' + esc(c[1] || '') + '"' + (c[3] ? ' title="' + esc(c[3]) + '"' : '') + '>' + esc(c[0]) +
          (c[2] ? '<sup>S</sup>' : '') + '</td>';
      });
      h += '<td class="rg-pts"><b>' + esc(rd.pts) + '</b></td></tr>';
    });
    el.innerHTML = h + '</tbody></table></div>' + LEGEND;
    addDownload(el, model);
  };

  // data/grid/<year>/<cat>.json, fetched once per page (also used by js/season_header.js)
  var gridCache = {};
  window.getResultsGridData = function (cat, year) {
    var key = year + '/' + cat;
    if (!gridCache[key]) {
      gridCache[key] = fetch('/data/grid/' + key + '.json', { cache: 'no-cache' })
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
        g.year = year;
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
