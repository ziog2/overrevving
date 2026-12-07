// Overrevving – one legend style for every line chart on the site.
// Each legend entry shows a short sample of the line itself: solid or dashed
// (second rider/driver of a team) and the round marker when the line has one.
// Charts that define their own legend labels (usePointStyle / generateLabels) are left alone.
(function () {
  'use strict';
  if (!window.Chart) return;
  var SAMPLE = 40; // px length of the line sample
  var base = Chart.defaults.plugins.legend.labels.generateLabels;
  // Same legend text on every page
  Chart.defaults.plugins.legend.labels.color = '#ccc';
  Chart.defaults.plugins.legend.labels.font = { size: 12 };

  function first(v) { return Array.isArray(v) ? v[0] : v; }

  function generateLabels(chart) {
    var items = base.call(this, chart);
    items.forEach(function (it) {
      var ds = chart.data.datasets[it.datasetIndex];
      if (!ds) return;
      if ((ds.type || chart.config.type) !== 'line') { it.pointStyle = 'rect'; return; }
      var col = first(ds.borderColor) || it.strokeStyle;
      it.pointStyle = 'line';
      it.strokeStyle = col;
      it.fillStyle = col;
      it.lineWidth = 3;
      it.lineCap = 'butt';
      it.lineDash = ds.borderDash || [];
      var r = first(ds.pointRadius);
      it._ovrMarker = (r === undefined || r > 0) ? col : null;
    });
    return items;
  }

  Chart.register({
    id: 'ovrLineLegend',
    beforeInit: function (chart) {
      if (chart.config.type !== 'line') return;
      var o = chart.config.options || (chart.config.options = {});
      o.plugins = o.plugins || {};
      var lg = o.plugins.legend = o.plugins.legend || {};
      if (lg.display === false) return;
      var lb = lg.labels = lg.labels || {};
      if (lb.generateLabels || lb.usePointStyle !== undefined) return;
      lb.usePointStyle = true;
      lb.pointStyleWidth = SAMPLE;
      lb.boxHeight = 10;
      lb.generateLabels = generateLabels;
      chart.$ovrLegend = true;
    },
    afterDraw: function (chart) {
      var lg = chart.legend;
      if (!chart.$ovrLegend || !lg || !lg.legendItems || !lg.legendHitBoxes) return;
      var ctx = chart.ctx;
      lg.legendItems.forEach(function (it, i) {
        var hb = lg.legendHitBoxes[i];
        if (!it._ovrMarker || !hb || it.hidden) return;
        ctx.save();
        ctx.beginPath();
        ctx.arc(hb.left + SAMPLE / 2, hb.top + hb.height / 2, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = it._ovrMarker;
        ctx.fill();
        ctx.restore();
      });
    }
  });
})();
