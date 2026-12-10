// "Lap Times" chart of the race sections of the event pages (MotoGP Sprint and
// Race, Moto2, Moto3, WorldSBK Race 1 / Superpole Race / Race 2).
// One line per rider (favourites, else the top 3 chosen by the page), one point
// per lap. Lap 1, pit laps and laps slower than 107% of the rider's median
// (crashes, red flags) are left out, so the scale shows the real race pace.
(function () {
  'use strict';
  var instances = {};

  function lapSec(l) {
    if (!l) return null;
    if (typeof l.sec === 'number') return l.sec;
    var m = String(l.time || '').match(/^(?:(\d+)['':])?(\d+(?:\.\d+)?)$/);
    return m ? (m[1] ? +m[1] * 60 : 0) + parseFloat(m[2]) : null;
  }
  function fmt(sec) {
    if (sec == null || !isFinite(sec)) return '–';
    var m = Math.floor(sec / 60), s = (sec - m * 60).toFixed(3);
    return (m ? m + "'" + (s.length < 6 ? '0' : '') : '') + s;
  }

  // Card markup: canvas id "chart-<p>-laptimes".
  window.raceLapTimesCardHtml = function (p) {
    return '<div class="sector-card" id="' + p + '-laptimes-card"><div class="sector-card-title"><span>Lap Times</span>' +
      '<span class="sector-card-badge" title="Lap 1, pit laps and laps slower than 107% of the rider\'s median (crashes, red flags) are left out">Excludes Lap 1 &amp; Pit Laps</span></div>' +
      '<div class="progression-canvas-container"><canvas id="chart-' + p + '-laptimes"></canvas></div></div>';
  };

  // Full-width block under the race grid: fills <div class="laptimes-block" id="<p>-laptimes">
  // with the card (empty, hence hidden, when there is nothing to draw).
  window.renderRaceLapTimesBlock = function (p, lapsByRider, riders) {
    var box = document.getElementById(p + '-laptimes');
    if (!box) return null;
    var has = lapsByRider && riders && riders.some(function (n) { return (lapsByRider[n] || []).length > 1; });
    if (!has) { window.renderRaceLapTimes(p, null, null); box.innerHTML = ''; return null; }
    if (!document.getElementById('chart-' + p + '-laptimes')) box.innerHTML = window.raceLapTimesCardHtml(p);
    return window.renderRaceLapTimes(p, lapsByRider, riders);
  };

  // p: prefix of the card; lapsByRider: { name: [{lap, time or sec, pit?}] }; riders: names to draw.
  window.renderRaceLapTimes = function (p, lapsByRider, riders) {
    var cvs = document.getElementById('chart-' + p + '-laptimes');
    if (instances[p]) { try { instances[p].destroy(); } catch (e) { /* ignore */ } instances[p] = null; }
    if (!cvs || !lapsByRider || !riders || !riders.length) return null;
    var total = 0;
    riders.forEach(function (n) { (lapsByRider[n] || []).forEach(function (l) { if (l.lap > total) total = l.lap; }); });
    if (!total) return null;
    var labels = [];
    for (var i = 1; i <= total; i++) labels.push('L' + i);
    var nameOf = typeof formatName === 'function' ? formatName : function (n) { return n; };
    var datasets = riders.map(function (n, idx) {
      var rows = lapsByRider[n] || [];
      var secs = rows.filter(function (l) { return l.lap > 1 && !l.pit; }).map(lapSec).filter(function (s) { return s > 0; }).sort(function (a, b) { return a - b; });
      var med = secs.length ? secs[secs.length >> 1] : 0;
      var data = labels.map(function (_, k) {
        var l = rows.find(function (x) { return x.lap === k + 1; });
        var s = lapSec(l);
        return l && l.lap > 1 && !l.pit && s > 0 && s <= med * 1.07 ? s : null;
      });
      var st = typeof getFp1RiderStyle === 'function' ? getFp1RiderStyle(n, idx) : { color: '#3498db' };
      var ds = { label: nameOf(n), data: data, borderColor: st.color, backgroundColor: st.color + '15', borderWidth: 3,
        tension: 0, pointRadius: 3, pointHoverRadius: 6, fill: false, spanGaps: false };
      if (st.borderDash) ds.borderDash = st.borderDash;
      return ds;
    });
    var tick = { color: '#999', font: { family: 'Inter', size: 11, weight: '600' } };
    instances[p] = new Chart(cvs.getContext('2d'), {
      type: 'line',
      data: { labels: labels, datasets: datasets },
      plugins: typeof watermarkPlugin !== 'undefined' ? [watermarkPlugin] : [],
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: true, position: 'top', labels: { color: '#ccc', font: { family: 'Inter', size: 12 }, boxWidth: 24, padding: 16 } },
          tooltip: { backgroundColor: '#1e1e22', titleColor: '#fff', bodyColor: '#ddd', borderColor: '#3a3a42', borderWidth: 1, padding: 10,
            callbacks: { label: function (c) { return c.parsed.y == null ? '' : ' ' + c.dataset.label + ': ' + fmt(c.parsed.y); } } }
        },
        layout: { padding: { top: 10, bottom: 6, left: 4, right: 12 } },
        scales: {
          x: { grid: { color: 'rgba(255, 255, 255, 0.06)' }, ticks: tick },
          y: { grid: { color: 'rgba(255, 255, 255, 0.06)' }, ticks: Object.assign({ callback: function (v) { return fmt(v); } }, tick) }
        }
      }
    });
    return instances[p];
  };
})();
