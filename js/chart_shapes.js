// Drawings shared by the event pages of the motorcycles (js/fp1_analysis.js, js/race_charts.js) and of Formula 1 (js/f1_event.js).
// Chart.js plugins: they read the rows from the chart itself (customSpeedItems, densityRidersData).

// ---- Top speed: how often each speed was reached ----
// Under this number of laps the shape would suggest a precision that is not there: thin line and dots only
const SPEED_SHAPE_MIN_LAPS = 5;
const SPEED_SHAPE_HALF = 12; // px, half of the thickest point

// Share of laps around each speed (Gaussian kernel), 0-1 of the rider's busiest speed.
// The trap reads in steps of about 1.2 km/h at 350, so the kernel is never narrower than that.
function speedDensity(speeds) {
  const n = speeds.length, avg = speeds.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(speeds.reduce((a, v) => a + (v - avg) ** 2, 0) / n);
  const h = Math.min(3, Math.max(1.2, 0.9 * sd * Math.pow(n, -0.2)));
  const at = v => speeds.reduce((a, x) => a + Math.exp(-0.5 * ((v - x) / h) ** 2), 0);
  const min = speeds[n - 1], max = speeds[0], steps = Math.max(1, Math.ceil((max - min) / 0.4));
  const pts = Array.from({ length: steps + 1 }, (_, i) => { const v = min + (max - min) * i / steps; return { v, d: at(v) }; });
  const peak = Math.max(...pts.map(p => p.d));
  return pts.map(p => ({ v: p.v, d: p.d / peak }));
}

const speedShapePlugin = {
  id: 'speedShape',
  beforeDatasetsDraw: (chart) => {
    const items = chart.customSpeedItems, meta = chart.getDatasetMeta(0), xs = chart.scales && chart.scales.x;
    if (!items || !meta || !xs) return;
    const ctx = chart.ctx;
    ctx.save();
    meta.data.forEach((bar, idx) => {
      const it = items[idx];
      if (!it) return;
      const x = v => xs.getPixelForValue(v), y = bar.y;
      const shape = it.readings >= SPEED_SHAPE_MIN_LAPS ? it.density : [{ v: it.minSpeed, d: 0 }, { v: it.maxSpeed, d: 0 }];
      const half = d => 1.5 + d * (SPEED_SHAPE_HALF - 1.5);
      ctx.beginPath();
      shape.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](x(p.v), y - half(p.d)));
      shape.slice().reverse().forEach(p => ctx.lineTo(x(p.v), y + half(p.d)));
      ctx.closePath();
      ctx.fillStyle = it.color + '99'; ctx.fill();
      ctx.strokeStyle = it.color; ctx.lineWidth = 1.5; ctx.lineJoin = 'round'; ctx.stroke();
      // Laps at the same speed are stacked around the middle of the line
      const same = {};
      it.speeds.forEach(v => { same[v] = (same[v] || 0) + 1; });
      ctx.strokeStyle = 'rgba(15, 16, 22, 0.55)'; ctx.lineWidth = 0.75;
      Object.keys(same).forEach(v => {
        const n = same[v], step = Math.min(4.5, 2 * (SPEED_SHAPE_HALF - 2) / Math.max(1, n - 1));
        for (let i = 0; i < n; i++) {
          const inTow = i < (it.tow[v] || 0);
          ctx.fillStyle = inTow ? '#ffe600' : 'rgba(255, 255, 255, 0.5)';
          ctx.beginPath(); ctx.arc(x(+v), y + (i - (n - 1) / 2) * step, inTow ? 2.4 : 2, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
        }
      });
    });
    ctx.restore();
  }
};

const speedRangeLabelsPlugin = {
  id: 'speedRangeLabels',
  afterDatasetsDraw: (chart) => {
    const items = chart.customSpeedItems;
    if (!items) return;
    const ctx = chart.ctx, meta = chart.getDatasetMeta(0), xs = chart.scales && chart.scales.x, area = chart.chartArea;
    if (!meta || !meta.data) return;
    ctx.save();
    ctx.textBaseline = 'middle';
    meta.data.forEach((bar, idx) => {
      const it = items[idx];
      if (!it) return;
      if (xs && area) {
        const minX = xs.getPixelForValue(it.minSpeed);
        if (minX - area.left >= 34) {
          ctx.font = '600 9.5px Inter, sans-serif'; ctx.fillStyle = '#9ca3af'; ctx.textAlign = 'right';
          ctx.fillText(it.minSpeed.toFixed(1), minX - 6, bar.y);
        }
      }
      if (xs && it.avgSpeed >= xs.min && it.avgSpeed <= xs.max) {
        const ax = xs.getPixelForValue(it.avgSpeed);
        ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(15, 16, 22, 0.85)'; ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.moveTo(ax, bar.y - 13); ctx.lineTo(ax, bar.y + 13); ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(ax, bar.y - 13); ctx.lineTo(ax, bar.y + 13); ctx.stroke();
      }
      ctx.font = '700 10.5px Inter, sans-serif'; ctx.fillStyle = '#f0f6fc'; ctx.textAlign = 'left';
      ctx.fillText(chart.customSpeedNarrow ? it.maxSpeed.toFixed(1) + ' (' + it.avgSpeed.toFixed(1) + ')'
        : it.maxSpeed.toFixed(1) + ' km/h (avg ' + it.avgSpeed.toFixed(1) + ')', bar.x + 8, bar.y);
    });
    ctx.restore();
  }
};

// ---- Lap times density: range, every lap and average ----
const densityTicksPlugin = {
  id: 'densityTicks',
  afterDatasetsDraw: (chart) => {
    const ctx = chart.ctx;
    const meta = chart.getDatasetMeta(0);
    if (!meta || !meta.data) return;
    const yAxis = chart.scales.y;
    const ridersList = chart.densityRidersData || [];
    const lapText = chart.formatLap || formatLapTime; // formatLapTime: js/event_page.js
    meta.data.forEach((bar, idx) => {
      if (!bar || bar.skip || isNaN(bar.x)) return;
      const r = ridersList[idx];
      if (!r || !r.laps || !r.laps.length) return;
      const left = bar.x - bar.width / 2;
      const right = bar.x + bar.width / 2;
      const width = bar.width;
      const top = Math.min(bar.y, bar.base);
      const height = Math.abs(bar.y - bar.base);
      if (width <= 0) return;
      // 1. Draw custom border around the bar matching rider style
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 1.8;
      if (r.borderDash && r.borderDash.length) {
        ctx.setLineDash(r.borderDash);
      } else {
        ctx.setLineDash([]);
      }
      if (height < 1.5) {
        ctx.beginPath();
        ctx.moveTo(left, bar.base);
        ctx.lineTo(right, bar.base);
        ctx.stroke();
      } else {
        if (ctx.roundRect) {
          ctx.beginPath();
          ctx.roundRect(left, top, width, height, 4);
          ctx.stroke();
        } else {
          ctx.strokeRect(left, top, width, height);
        }
      }
      ctx.restore();
      // 2. Draw density ticks in rider's assigned color, continuous (solid) line
      ctx.save();
      ctx.setLineDash([]);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.4;
      r.laps.forEach(lObj => {
        const lTime = lObj.time;
        const yTick = yAxis.getPixelForValue(lTime);
        if (yTick >= chart.chartArea.top && yTick <= chart.chartArea.bottom) {
          ctx.beginPath();
          ctx.moveTo(left + 2, yTick);
          ctx.lineTo(right - 2, yTick);
          ctx.stroke();
        }
      });
      ctx.restore();
      // 3. Draw GIRO MEDIO (Average Lap) line and label visible in the bar at exact height
      const yAvg = yAxis.getPixelForValue(r.avg);
      if (yAvg >= chart.chartArea.top && yAvg <= chart.chartArea.bottom) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
        ctx.shadowBlur = 4;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(left - 3, yAvg);
        ctx.lineTo(right + 3, yAvg);
        ctx.stroke();
        if (width >= 24) {
          const avgText = lapText(r.avg);
          ctx.font = '700 8.5px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.strokeStyle = '#111114';
          ctx.lineWidth = 2.5;
          ctx.strokeText(avgText, bar.x, yAvg - 2);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(avgText, bar.x, yAvg - 2);
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.moveTo(bar.x, yAvg - 3.5);
          ctx.lineTo(bar.x + 3.5, yAvg);
          ctx.lineTo(bar.x, yAvg + 3.5);
          ctx.lineTo(bar.x - 3.5, yAvg);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
      // 4. Draw fastest and slowest labels
      if (width >= 16) {
        ctx.save();
        ctx.font = '600 9px Inter, sans-serif';
        ctx.textAlign = 'center';
        const yFast = yAxis.getPixelForValue(r.fastest);
        const ySlow = yAxis.getPixelForValue(r.slowest);
        // Fastest at top (green)
        ctx.fillStyle = '#2ecc71';
        let fastY = yFast - 5;
        if (fastY < chart.chartArea.top + 9) fastY = yFast + 11;
        ctx.fillText(lapText(r.fastest), bar.x, fastY);
        // Slowest at bottom (red)
        ctx.fillStyle = '#e74c3c';
        let slowY = ySlow + 11;
        if (slowY > chart.chartArea.bottom - 3) slowY = ySlow - 5;
        ctx.fillText(lapText(r.slowest), bar.x, slowY);
        ctx.restore();
      }
    });
  }
};
