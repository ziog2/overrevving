// Race charts shared by the event pages of MotoGP, Moto2, Moto3 (js/event_gp.js) and WorldSBK (js/event_sbk.js):
// pace in the three parts of the race, lap times density, sector times lap by lap.
// The page gives RACE_SESSIONS (session -> prefix of the ids, key in the round file), RACE_RESULTS (classifications),
// raceLaps(), RIDER_STYLES, LINE_COLORS, watermarkPlugin and formatLapTime(). The riders come from the
// Favorites / Top 5 choice of js/event_stats.js.
const RACE_CHARTS = {};   // session -> Chart.js instances: lap, gap, pace, density, t1-t4

function dropRaceChart(sessionKey, name) {
  const charts = RACE_CHARTS[sessionKey] || (RACE_CHARTS[sessionKey] = {}), chart = charts[name];
  if (chart) { try { chart.destroy(); } catch(e) {} }
  charts[name] = null;
}

function extractLapTimeSec(lapObj) {
  if (!lapObj) return null;
  if (typeof lapObj.t1 === 'number' && typeof lapObj.t2 === 'number' && typeof lapObj.t3 === 'number' && typeof lapObj.t4 === 'number') {
    const sum = lapObj.t1 + lapObj.t2 + lapObj.t3 + lapObj.t4;
    if (sum > 0) return Math.round(sum * 1000) / 1000;
  }
  if (lapObj.time) {
    const m = String(lapObj.time).trim().match(/(?:(\d+)[':])?(\d+)\.(\d+)/);
    if (m) {
      const mins = m[1] ? parseInt(m[1], 10) : 0;
      const secs = parseInt(m[2], 10);
      const ms = parseFloat('0.' + m[3]);
      return Math.round((mins * 60 + secs + ms) * 1000) / 1000;
    }
  }
  return null;
}


// ---- Plugins ----
const paceBarBorderPlugin = {
  id: 'paceBarBorder',
  afterDatasetsDraw: (chart) => {
    const ctx = chart.ctx;
    chart.data.datasets.forEach((dataset, dIdx) => {
      const meta = chart.getDatasetMeta(dIdx);
      if (!meta || !meta.data || meta.hidden) return;
      const style = dataset.riderStyle || {};
      const color = style.color || '#3498db';
      const borderDash = style.borderDash || [];
      meta.data.forEach((bar, idx) => {
        if (!bar || bar.skip || isNaN(bar.x) || isNaN(bar.y) || isNaN(bar.base)) return;
        const val = dataset.data[idx];
        if (val === null || isNaN(val)) return;
        const left = bar.x - bar.width / 2;
        const top = Math.min(bar.y, bar.base);
        const height = Math.abs(bar.y - bar.base);
        const width = bar.width;
        if (width <= 0) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.8;
        if (borderDash && borderDash.length) {
          ctx.setLineDash(borderDash);
        } else {
          ctx.setLineDash([]);
        }
        if (height < 1.5) {
          ctx.beginPath();
          ctx.moveTo(left, bar.base);
          ctx.lineTo(left + width, bar.base);
          ctx.stroke();
        } else {
          if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(left, top, width, height, 3);
            ctx.stroke();
          } else {
            ctx.strokeRect(left, top, width, height);
          }
        }
        if (width >= 16) {
          ctx.save();
          ctx.setLineDash([]);
          ctx.fillStyle = '#ffffff';
          ctx.font = '600 9.5px Inter, sans-serif';
          ctx.textAlign = 'center';
          let valStr;
          if (width >= 26) {
            valStr = val === 0 ? '0.000s' : (val > 0 ? '+' + val.toFixed(3) + 's' : val.toFixed(3) + 's');
          } else {
            valStr = val === 0 ? '0.00s' : (val > 0 ? '+' + val.toFixed(2) + 's' : val.toFixed(2) + 's');
          }
          let textY = val >= 0 ? (top - 4) : (top + height + 11);
          if (textY < chart.chartArea.top + 10) {
            textY = Math.min(top + 11, bar.base - 4);
          }
          ctx.fillText(valStr, bar.x, textY);
          ctx.restore();
        }
        ctx.restore();
      });
    });
  }
};

const densityTicksPlugin = {
  id: 'densityTicks',
  afterDatasetsDraw: (chart) => {
    const ctx = chart.ctx;
    const meta = chart.getDatasetMeta(0);
    if (!meta || !meta.data) return;
    const yAxis = chart.scales.y;
    const ridersList = chart.densityRidersData || [];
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
          const avgText = formatLapTime(r.avg);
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
        ctx.fillText(formatLapTime(r.fastest), bar.x, fastY);
        // Slowest at bottom (red)
        ctx.fillStyle = '#e74c3c';
        let slowY = ySlow + 11;
        if (slowY > chart.chartArea.bottom - 3) slowY = ySlow - 5;
        ctx.fillText(formatLapTime(r.slowest), bar.x, slowY);
        ctx.restore();
      }
    });
  }
};

// ---- Charts ----
function findResultInList(rName, list) {
  if (!list || !list.length) return null;
  const target = rName.toLowerCase().trim();
  for (let item of list) {
    const raw = item.rider ? (typeof item.rider === 'string' ? item.rider : (item.rider.full_name || item.name)) : (item.name || '');
    if (raw && raw.toLowerCase().trim() === target) return item;
  }
  const normTarget = target.normalize("NFD").replace(/[̀-ͯ]/g, "");
  for (let item of list) {
    const raw = item.rider ? (typeof item.rider === 'string' ? item.rider : (item.rider.full_name || item.name)) : (item.name || '');
    if (raw && raw.toLowerCase().trim().normalize("NFD").replace(/[̀-ͯ]/g, "") === normTarget) return item;
  }
  const parts = target.split(' ');
  const lastName = parts[parts.length - 1];
  if (lastName.length > 2) {
    for (let item of list) {
      const raw = item.rider ? (typeof item.rider === 'string' ? item.rider : (item.rider.full_name || item.name)) : (item.name || '');
      if (raw && raw.toLowerCase().includes(lastName)) return item;
    }
  }
  return null;
}

function getSessionWinner(sessionKey, rawLapsData, currentGpShort) {
  const results = RACE_RESULTS[sessionKey];
  if (results && results.length) {
    for (let item of results) {
      const isDNF = item.pos === 'NC' || item.status === 'OUTSTND' || item.position === null || item.status === 'NOTFINISHFIRST';
      const pos = item.pos || item.position;
      if (!isDNF && (pos === 1 || pos === '1' || results.indexOf(item) === 0)) {
        const raw = item.rider ? (typeof item.rider === 'string' ? item.rider : (item.rider.full_name || item.name)) : (item.name || '');
        for (let r in rawLapsData) {
          if (r.toLowerCase().trim() === raw.toLowerCase().trim()) return r;
          if (r.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase() === raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()) return r;
        }
      }
    }
  }
  const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
  if (sessionLapData && sessionLapData.riders && sessionLapData.totalLaps > 0) {
    const lastLapIdx = sessionLapData.totalLaps - 1;
    for (let r in sessionLapData.riders) {
      if (sessionLapData.riders[r][lastLapIdx] === 1) return r;
    }
  }
  return Object.keys(rawLapsData)[0];
}

function getRiderRankAndPos(rName, sessionKey, rawLapsData, currentGpShort) {
  const results = RACE_RESULTS[sessionKey];
  const resItem = findResultInList(rName, results);
  if (resItem) {
    const isDNF = resItem.pos === 'NC' || resItem.status === 'OUTSTND' || resItem.position === null || resItem.status === 'NOTFINISHFIRST';
    const posNum = parseInt(resItem.pos || resItem.position || (results.indexOf(resItem) + 1), 10);
    if (isDNF) {
      return { rank: 1000 + results.indexOf(resItem), posLabel: 'DNF' };
    }
    const finalPos = isNaN(posNum) ? (results.indexOf(resItem) + 1) : posNum;
    return { rank: finalPos, posLabel: 'P' + finalPos };
  }
  const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
  if (sessionLapData && sessionLapData.riders && sessionLapData.riders[rName]) {
    const lastPos = sessionLapData.riders[rName][sessionLapData.totalLaps - 1];
    if (typeof lastPos === 'number') {
      return { rank: lastPos, posLabel: 'P' + lastPos };
    }
  }
  return { rank: 999, posLabel: 'P?' };
}

function renderPaceSection(sessionKey, currentGpShort) {
  if (!currentGpShort) currentGpShort = window.CURRENT_EVENT_SHORT;
  const cardEl = document.getElementById(RACE_SESSIONS[sessionKey].p + '-pace-card');
  const gridEl = document.getElementById(RACE_SESSIONS[sessionKey].p + '-progression-grid');
  const canvasId = 'chart-' + RACE_SESSIONS[sessionKey].p + '-pace';
  const canvasEl = document.getElementById(canvasId);
  if (!cardEl || !canvasEl) return;
  const rawLapsData = raceLaps(sessionKey, currentGpShort);
  if (!rawLapsData || Object.keys(rawLapsData).length === 0) {
    cardEl.style.display = 'none';
    if (gridEl) gridEl.classList.add('no-pace');
    return;
  }
  const allRiderNames = Object.keys(rawLapsData);
  const activeFavRiders = pickRaceRiders(allRiderNames, currentGpShort, RACE_SESSIONS[sessionKey].key);
  if (activeFavRiders.length === 0) {
    cardEl.style.display = 'none';
    if (gridEl) gridEl.classList.add('no-pace');
    return;
  }
  let totalLaps = 0;
  allRiderNames.forEach(r => {
    (rawLapsData[r] || []).forEach((l, idx) => {
      const lapNum = (l && typeof l.lap === 'number') ? l.lap : (idx + 1);
      if (lapNum > totalLaps) totalLaps = lapNum;
    });
  });
  const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
  if (sessionLapData && sessionLapData.totalLaps > totalLaps) {
    totalLaps = sessionLapData.totalLaps;
  }
  if (totalLaps < 4) {
    cardEl.style.display = 'none';
    if (gridEl) gridEl.classList.add('no-pace');
    return;
  }
  cardEl.style.display = '';
  if (gridEl) gridEl.classList.remove('no-pace');
  const availableLaps = [];
  for (let i = 2; i <= totalLaps; i++) availableLaps.push(i);
  const totalAvail = availableLaps.length;
  const cut1 = Math.round(totalAvail / 3);
  const cut2 = Math.round((2 * totalAvail) / 3);
  const partsLaps = [
    availableLaps.slice(0, cut1),
    availableLaps.slice(cut1, cut2),
    availableLaps.slice(cut2)
  ];
  const badgeEl = document.getElementById(RACE_SESSIONS[sessionKey].p + '-pace-badge');
  if (badgeEl && availableLaps.length) {
    badgeEl.textContent = 'L' + availableLaps[0] + ' - L' + availableLaps[availableLaps.length - 1] + ' · Excludes Lap 1';
  }
  const lapMinTime = {};
  for (let i = 2; i <= totalLaps; i++) {
    let minT = Infinity;
    allRiderNames.forEach(r => {
      const laps = rawLapsData[r] || [];
      let l = laps.find(x => x && x.lap === i);
      if (!l && laps[i - 1] && laps[i - 1].lap == null) l = laps[i - 1];
      const s = extractLapTimeSec(l);
      if (s !== null && s > 0 && s < minT) minT = s;
    });
    lapMinTime[i] = minT;
  }
  function getRiderStintAvg(riderName, stintLaps) {
    const laps = rawLapsData[riderName] || [];
    const validSecs = [];
    stintLaps.forEach(lapNum => {
      let l = laps.find(x => x && x.lap === lapNum);
      if (!l && laps[lapNum - 1] && laps[lapNum - 1].lap == null) l = laps[lapNum - 1];
      const sec = extractLapTimeSec(l);
      const minT = lapMinTime[lapNum];
      const maxAllowed = (minT && minT < Infinity) ? (minT * 1.25) : 300;
      if (sec !== null && sec > 0 && sec <= maxAllowed) {
        validSecs.push(sec);
      }
    });
    if (validSecs.length === 0) return null;
    return validSecs.reduce((a, b) => a + b, 0) / validSecs.length;
  }
  const allStintAvgs = {};
  allRiderNames.forEach(r => {
    allStintAvgs[r] = [
      getRiderStintAvg(r, partsLaps[0]),
      getRiderStintAvg(r, partsLaps[1]),
      getRiderStintAvg(r, partsLaps[2])
    ];
  });
  const winnerName = getSessionWinner(sessionKey, rawLapsData, currentGpShort);
  const winnerAvgs = allStintAvgs[winnerName] || [null, null, null];
  for (let p = 0; p < 3; p++) {
    if (winnerAvgs[p] === null) {
      let bestAvg = Infinity;
      allRiderNames.forEach(r => {
        const a = allStintAvgs[r][p];
        if (a !== null && a < bestAvg) bestAvg = a;
      });
      winnerAvgs[p] = bestAvg < Infinity ? bestAvg : 90;
    }
  }
  const activeFavObjects = activeFavRiders.map(rName => {
    const info = getRiderRankAndPos(rName, sessionKey, rawLapsData, currentGpShort);
    return {
      name: rName,
      rank: info.rank,
      posLabel: info.posLabel
    };
  });
  activeFavObjects.sort((a, b) => a.rank - b.rank);
  let globalMin = 0;
  let globalMax = 0;
  for (let p = 0; p < 3; p++) {
    const wAvg = winnerAvgs[p];
    activeFavObjects.forEach(r => {
      const avg = allStintAvgs[r.name][p];
      if (avg !== null && wAvg !== null) {
        const delta = avg - wAvg;
        if (delta < globalMin) globalMin = delta;
        if (delta > globalMax) globalMax = delta;
      }
    });
  }
  const yMin = globalMin < 0 ? (Math.floor((globalMin - 0.15) * 10) / 10) : 0;
  const yMax = Math.max(0.5, Math.ceil((globalMax + 0.25) * 10) / 10);
  // Stint labels on the shared X axis
  const xLabels = [
    ['1/3 race', 'L' + partsLaps[0][0] + ' - L' + partsLaps[0][partsLaps[0].length - 1]],
    ['2/3 race', 'L' + partsLaps[1][0] + ' - L' + partsLaps[1][partsLaps[1].length - 1]],
    ['3/3 race', 'L' + partsLaps[2][0] + ' - L' + partsLaps[2][partsLaps[2].length - 1]]
  ];
  // Grouped bars: each Rider is a Dataset across the 3 stints
  const datasets = activeFavObjects.map((r, idx) => {
    const style = RIDER_STYLES[r.name] || {};
    const color = style.color || ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6'][idx % 5];
    const borderDash = style.borderDash || [];
    const riderStyle = { color, borderDash, rName: r.name, posLabel: r.posLabel };
    const riderDeltas = [0, 1, 2].map(p => {
      const wAvg = winnerAvgs[p];
      const avg = allStintAvgs[r.name][p];
      if (avg !== null && wAvg !== null) {
        return Math.round((avg - wAvg) * 1000) / 1000;
      }
      return null;
    });
    const riderAvgs = [0, 1, 2].map(p => allStintAvgs[r.name][p]);
    return {
      label: getRiderCode(r.name),
      posLabel: r.posLabel,
      fullName: r.name,
      data: riderDeltas,
      backgroundColor: color + '99',
      borderColor: color,
      borderWidth: 0,
      borderRadius: 4,
      categoryPercentage: 0.82,
      barPercentage: 0.90,
      riderStyle: riderStyle,
      rawAverages: riderAvgs,
      winnerAvgs: winnerAvgs
    };
  });
  dropRaceChart(sessionKey, 'pace');
  const ctx = canvasEl.getContext('2d');
  const chartInst = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: xLabels,
      datasets: datasets
    },
    plugins: [watermarkPlugin, paceBarBorderPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      plugins: {
        legend: {
          display: true,
          position: 'top',
          labels: {
            color: '#ddd',
            font: { size: 11, family: 'Inter' },
            boxWidth: 12,
            padding: 10,
            generateLabels: function(chart) {
              return chart.data.datasets.map((ds, idx) => {
                const style = ds.riderStyle || {};
                const hasDash = style.borderDash && style.borderDash.length > 0;
                return {
                  text: ds.label,
                  fillStyle: style.color ? (style.color + 'aa') : '#3498db',
                  strokeStyle: style.color || '#3498db',
                  lineWidth: 1.5,
                  lineDash: hasDash ? [3, 2] : [],
                  fontColor: '#ddd',
                  hidden: !chart.isDatasetVisible(idx),
                  datasetIndex: idx
                };
              });
            }
          }
        },
        tooltip: {
          backgroundColor: '#1e1e22',
          titleColor: '#fff',
          bodyColor: '#ddd',
          borderColor: '#3a3a42',
          borderWidth: 1,
          padding: 10,
          callbacks: {
            title: function(items) {
              if (!items.length) return '';
              const item = items[0];
              const stintIdx = item.dataIndex;
              const stintNames = ['1/3 race', '2/3 race', '3/3 race'];
              const lapsStr = partsLaps[stintIdx] ? (' (L' + partsLaps[stintIdx][0] + ' - L' + partsLaps[stintIdx][partsLaps[stintIdx].length - 1] + ')') : '';
              const ds = item.dataset || {};
              const rPrefix = (ds.posLabel && ds.fullName) ? (ds.posLabel + ' ' + ds.fullName + ' (' + ds.label + ')') : item.dataset.label;
              return rPrefix + ' · ' + stintNames[stintIdx] + lapsStr;
            },
            label: function(context) {
              const val = context.parsed.y;
              if (val === null || isNaN(val)) return ' DNF / No laps completed';
              const ds = context.dataset;
              const rAvg = ds.rawAverages ? ds.rawAverages[context.dataIndex] : null;
              const sign = val > 0 ? '+' : '';
              const valStr = val === 0 ? '0.000s (Winner ref.)' : (sign + val.toFixed(3) + 's');
              let text = ' Pace delta: ' + valStr;
              if (rAvg !== null) {
                text += ' (Pace: ' + formatLapTime(rAvg) + ')';
              }
              return text;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(255, 255, 255, 0.08)' },
          ticks: {
            color: '#ccc',
            font: { family: 'Inter', size: 11, weight: '700' }
          }
        },
        y: {
          min: yMin,
          max: yMax,
          grid: {
            color: function(c) {
              if (c.tick && c.tick.value === 0) return 'rgba(46, 204, 113, 0.4)';
              return 'rgba(255, 255, 255, 0.06)';
            }
          },
          ticks: {
            color: function(c) {
              if (c.tick && c.tick.value === 0) return '#2ecc71';
              return '#999';
            },
            font: { family: 'Inter', size: 11, weight: '600' },
            callback: function(val) {
              if (val === 0) return '0.000s';
              if (val > 0) return '+' + val.toFixed(2) + 's';
              return val.toFixed(2) + 's';
            }
          }
        }
      }
    }
  });
  RACE_CHARTS[sessionKey].pace = chartInst;
}

function renderDensitySection(sessionKey, currentGpShort) {
  if (!currentGpShort) currentGpShort = window.CURRENT_EVENT_SHORT;
  const cardEl = document.getElementById(RACE_SESSIONS[sessionKey].p + '-density-card');
  const gridEl = document.getElementById(RACE_SESSIONS[sessionKey].p + '-progression-grid');
  const canvasId = 'chart-' + RACE_SESSIONS[sessionKey].p + '-density';
  const canvasEl = document.getElementById(canvasId);
  if (!cardEl || !canvasEl) return;
  const rawLapsData = raceLaps(sessionKey, currentGpShort);
  if (!rawLapsData || Object.keys(rawLapsData).length === 0) {
    cardEl.style.display = 'none';
    return;
  }
  const allRiderNames = Object.keys(rawLapsData);
  const activeFavRiders = pickRaceRiders(allRiderNames, currentGpShort, RACE_SESSIONS[sessionKey].key);
  if (activeFavRiders.length === 0) {
    cardEl.style.display = 'none';
    return;
  }
  // Check min flying lap time across all riders to filter crash/outlier pit laps (> minT * 1.25)
  let minFlyingLap = Infinity;
  let maxFlyingLapNum = 0;
  allRiderNames.forEach(r => {
    (rawLapsData[r] || []).forEach((l, idx) => {
      const lapNum = (l && typeof l.lap === 'number') ? l.lap : (idx + 1);
      if (lapNum > maxFlyingLapNum) maxFlyingLapNum = lapNum;
      if (lapNum >= 2) {
        const sec = extractLapTimeSec(l);
        if (sec !== null && sec > 0 && sec < minFlyingLap) minFlyingLap = sec;
      }
    });
  });
  if (minFlyingLap === Infinity || maxFlyingLapNum < 4) {
    cardEl.style.display = 'none';
    return;
  }
  const maxAllowedLap = minFlyingLap * 1.25;
  // Filter and map favorite riders sorted by rank
  const activeFavObjects = activeFavRiders.map(rName => {
    const info = getRiderRankAndPos(rName, sessionKey, rawLapsData, currentGpShort);
    return {
      name: rName,
      rank: info.rank,
      posLabel: info.posLabel
    };
  });
  activeFavObjects.sort((a, b) => a.rank - b.rank);
  // Collect valid flying laps (L2 to End) for each favorite rider
  const densityRiders = [];
  let globalFastest = Infinity;
  let globalSlowest = 0;
  activeFavObjects.forEach((rObj, idx) => {
    const laps = rawLapsData[rObj.name] || [];
    const validLaps = [];
    laps.forEach((l, lIdx) => {
      const lapNum = (l && typeof l.lap === 'number') ? l.lap : (lIdx + 1);
      if (lapNum >= 2) {
        const sec = extractLapTimeSec(l);
        if (sec !== null && sec > 0 && sec <= maxAllowedLap) {
          validLaps.push({ lap: lapNum, time: sec });
          if (sec < globalFastest) globalFastest = sec;
          if (sec > globalSlowest) globalSlowest = sec;
        }
      }
    });
    if (validLaps.length > 0) {
      const times = validLaps.map(x => x.time);
      const fastest = Math.min(...times);
      const slowest = Math.max(...times);
      const avg = times.reduce((a, b) => a + b, 0) / times.length;
      const bestLapObj = validLaps.find(x => x.time === fastest);
      const worstLapObj = validLaps.find(x => x.time === slowest);
      const style = RIDER_STYLES[rObj.name] || {};
      const color = style.color || LINE_COLORS[idx % LINE_COLORS.length];
      const borderDash = style.borderDash || [];
      densityRiders.push({
        name: rObj.name,
        posLabel: rObj.posLabel,
        formattedName: getRiderCode(rObj.name),
        color: color,
        borderDash: borderDash,
        laps: validLaps,
        fastest: fastest,
        slowest: slowest,
        avg: avg,
        bestLapNum: bestLapObj ? bestLapObj.lap : null,
        worstLapNum: worstLapObj ? worstLapObj.lap : null
      });
    }
  });
  if (densityRiders.length === 0) {
    cardEl.style.display = 'none';
    return;
  }
  cardEl.style.display = '';
  // Update badge
  const badgeEl = document.getElementById(RACE_SESSIONS[sessionKey].p + '-density-badge');
  if (badgeEl) {
    badgeEl.innerHTML = 'L2 - L' + maxFlyingLapNum + ' · Excludes Lap 1 · <span style="text-transform:none">σ</span> = consistency';
  }
  // Compute Y scale bounds
  const yMin = Math.floor((globalFastest - 0.25) * 2) / 2;
  const yMax = Math.ceil((globalSlowest + 0.3) * 2) / 2;
  // X Labels: 2-line array ['P1', 'M. Marquez'] for clean display
  // Consistency σ (clean laps) under each rider: lower = steadier
  densityRiders.forEach(r => { r.sigma = (typeof getRiderConsistency === 'function') ? getRiderConsistency(currentGpShort, sessionKey, r.name, r.laps) : null; });
  const xLabels = densityRiders.map(r => r.sigma != null ? [r.posLabel, r.formattedName, '\u03C3 ' + r.sigma.toFixed(3)] : [r.posLabel, r.formattedName]);
  const chartData = {
    labels: xLabels,
    datasets: [{
      label: 'Lap Time Range',
      data: densityRiders.map(r => [r.fastest, r.slowest]),
      backgroundColor: densityRiders.map(r => r.color + '33'),
      borderWidth: 0,
      borderRadius: 4,
      barPercentage: 0.65,
      categoryPercentage: 0.82
    }]
  };
  dropRaceChart(sessionKey, 'density');
  const ctx = canvasEl.getContext('2d');
  const chartInst = new Chart(ctx, {
    type: 'bar',
    data: chartData,
    plugins: [watermarkPlugin, densityTicksPlugin],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 300 },
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#1e1e22',
          titleColor: '#fff',
          bodyColor: '#ddd',
          borderColor: '#3a3a42',
          borderWidth: 1,
          padding: 10,
          callbacks: {
            title: function(items) {
              if (!items.length) return '';
              const r = densityRiders[items[0].dataIndex];
              return r ? (r.posLabel + ' ' + r.name) : '';
            },
            label: function(context) {
              const r = densityRiders[context.dataIndex];
              if (!r) return '';
              const deltaEscursione = (r.slowest - r.fastest).toFixed(3);
              return [
                ' Average lap: ' + formatLapTime(r.avg),
                ' Best lap: ' + formatLapTime(r.fastest) + (r.bestLapNum ? (' (Lap ' + r.bestLapNum + ')') : ''),
                ' Slowest lap: ' + formatLapTime(r.slowest) + (r.worstLapNum ? (' (Lap ' + r.worstLapNum + ')') : ''),
                ' Lap time spread: +' + deltaEscursione + 's',
                ' Valid laps: ' + r.laps.length,
                ...(r.sigma != null ? [' Consistency \u03C3: ' + r.sigma.toFixed(3) + 's (clean laps: no lap 1, no last lap, within 107% of median)'] : [])
              ];
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(255, 255, 255, 0.08)' },
          ticks: {
            color: '#ccc',
            font: { family: 'Inter', size: 10, weight: '700' }
          }
        },
        y: {
          reverse: true,
          min: yMin,
          max: yMax,
          grid: { color: 'rgba(255, 255, 255, 0.06)' },
          ticks: {
            color: '#999',
            font: { family: 'Inter', size: 10, weight: '600' },
            callback: function(v) {
              if (typeof v !== 'number' || isNaN(v) || v <= 0) return '';
              const mins = Math.floor(v / 60);
              const remSec = (v % 60).toFixed(1);
              const remSecStr = (v % 60) < 10 ? '0' + remSec : remSec;
              return mins > 0 ? (mins + "'" + remSecStr) : (remSecStr + 's');
            }
          }
        }
      }
    }
  });
  chartInst.densityRidersData = densityRiders;
  RACE_CHARTS[sessionKey].density = chartInst;
}

// Sector times lap by lap of a race, without lap 1 and the final lap
function renderRaceSectors(sessionKey, currentGpShort) {
  if (!currentGpShort) currentGpShort = window.CURRENT_EVENT_SHORT;
  const sectionEl = document.getElementById(RACE_SESSIONS[sessionKey].sectors);
  if (!sectionEl) return;
  const gpLaps = raceLaps(sessionKey, currentGpShort);
  if (!gpLaps) {
    sectionEl.style.display = 'none';
    return;
  }
  const activeFavRiders = pickRaceRiders(Object.keys(gpLaps), currentGpShort, RACE_SESSIONS[sessionKey].key);
  if (activeFavRiders.length === 0) {
    sectionEl.style.display = 'none';
    return;
  }
  sectionEl.style.display = 'block';
  sectionEl.classList.remove('minimized');
  // Determine laps range: exclude lap 1 and final race lap
  let raceTotalLaps = 0;
  Object.keys(gpLaps).forEach(rName => {
    const laps = gpLaps[rName] || [];
    laps.forEach((l, idx) => {
      const lapNum = (l && typeof l.lap === 'number') ? l.lap : (idx + 1);
      if (lapNum > raceTotalLaps) raceTotalLaps = lapNum;
    });
  });
  let maxFavLap = 0;
  activeFavRiders.forEach(rName => {
    const laps = gpLaps[rName] || [];
    laps.forEach((l, idx) => {
      const lapNum = (l && typeof l.lap === 'number') ? l.lap : (idx + 1);
      if (lapNum > maxFavLap) maxFavLap = lapNum;
    });
  });
  const lastChartLap = Math.min(maxFavLap, raceTotalLaps - 1);
  if (lastChartLap < 2) {
    sectionEl.style.display = 'none';
    return;
  }
  // Labels: from Lap 2 to lastChartLap
  const labels = [];
  for (let lapNum = 2; lapNum <= lastChartLap; lapNum++) {
    labels.push('L' + lapNum);
  }
  const sectorKeys = ['t1', 't2', 't3', 't4'];
  sectorKeys.forEach(secKey => {
    const canvasId = RACE_SESSIONS[sessionKey].sectorCanvas + secKey;
    const canvasEl = document.getElementById(canvasId);
    if (!canvasEl) return;
    dropRaceChart(sessionKey, secKey);
    // Times far from the lap's median are left out: crashes, pit stops, wrong readings in the PDFs
    const lapMedian = {};
    for (let lapNum = 2; lapNum <= lastChartLap; lapNum++) {
      const vals = Object.keys(gpLaps).map(rName => {
        const l = (gpLaps[rName] || []).find(x => x && x.lap === lapNum);
        return l && l[secKey];
      }).filter(v => typeof v === 'number' && v > 5).sort((x, y) => x - y);
      lapMedian[lapNum] = vals.length ? vals[vals.length >> 1] : null;
    }
    const datasets = activeFavRiders.map((rName, idx) => {
      const laps = gpLaps[rName] || [];
      const customStyle = RIDER_STYLES[rName] || {};
      const color = customStyle.color || LINE_COLORS[idx % LINE_COLORS.length];
      // Values for lap 2 to lastChartLap (filtering extreme crash/pit sector outliers)
      const data = [];
      for (let lapNum = 2; lapNum <= lastChartLap; lapNum++) {
        let lapObj = laps.find(l => l && l.lap === lapNum);
        if (!lapObj && laps[lapNum - 1] && laps[lapNum - 1].lap == null) lapObj = laps[lapNum - 1];
        const val = lapObj ? lapObj[secKey] : null;
        data.push((typeof val === 'number' && lapMedian[lapNum] && Math.abs(val / lapMedian[lapNum] - 1) <= 0.25) ? val : null);
      }
      const ds = {
        label: getRiderCode(rName),
        data: data,
        borderColor: color,
        backgroundColor: color + '15',
        borderWidth: 2.2,
        tension: 0,
        pointRadius: 3,
        pointHoverRadius: 5,
        fill: false,
        spanGaps: false
      };
      if (customStyle.borderDash) {
        ds.borderDash = customStyle.borderDash;
      }
      return ds;
    });
    const ctx = canvasEl.getContext('2d');
    RACE_CHARTS[sessionKey][secKey] = new Chart(ctx, {
      type: 'line',
      data: {
        labels: labels,
        datasets: datasets
      },
      plugins: [watermarkPlugin],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 300 },
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: {
            display: true,
            position: 'top',
            labels: {
              color: '#ccc',
              font: { family: 'Inter', size: 9.5, weight: '700' },
              boxWidth: 12,
              padding: 8
            }
          },
          tooltip: {
            backgroundColor: '#1e1e22',
            titleColor: '#fff',
            bodyColor: '#ddd',
            borderColor: '#3a3a42',
            borderWidth: 1,
            padding: 10,
            callbacks: {
              label: function(context) {
                if (context.parsed.y === null || isNaN(context.parsed.y)) {
                  return ' ' + context.dataset.label + ': OUT / ANOMALOUS';
                }
                return ' ' + context.dataset.label + ': ' + context.parsed.y.toFixed(3) + 's';
              }
            }
          }
        },
        scales: {
          x: {
            grid: { color: 'rgba(255, 255, 255, 0.06)' },
            ticks: { color: '#999', font: { family: 'Inter', size: 10 } }
          },
          y: {
            grid: { color: 'rgba(255, 255, 255, 0.06)' },
            ticks: {
              color: '#999',
              font: { family: 'Inter', size: 11 },
              callback: function(val) { return val.toFixed(1) + 's'; }
            }
          }
        }
      }
    });
  });
}

// ---- Track sectors block ----
function sectorCards(gridId, canvasPrefix) {
  return `<div class="sector-grid-1row" id="${gridId}">` + [1, 2, 3, 4].map(n => `
    <div class="sector-card sector-card-t${n}">
      <div class="sector-card-title">
        <span>Sector ${n} (T${n})</span>
        <span class="sector-card-badge badge-t${n}">T${n}</span>
      </div>
      <div class="sector-canvas-container">
        <canvas id="${canvasPrefix}t${n}"></canvas>
      </div>
    </div>`).join('') + '</div>';
}
function sectorsBlock(cls, id, hidden, badge, buttons, cards) {
  return `<div class="fp1-sectors-block ${cls}" id="${id}" style="${hidden ? 'display: none; ' : ''}margin-top: 24px; padding-top: 18px; border-top: 1px solid rgba(255, 255, 255, 0.08);">
    <div class="sector-card-title" style="margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between;">
      <div style="display: flex; align-items: center; gap: 8px;">
        <span style="font-size: 13px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: #fff;">&#x23F1;&#xFE0F; Track Sectors Analysis (T1 &middot; T2 &middot; T3 &middot; T4)</span>
        <span class="sector-card-badge" style="background: rgba(255,255,255,0.06); color: #94a3b8; font-size: 10px; font-weight: 700;">${badge}</span>
      </div>
      ${buttons}
    </div>
    ${cards}
  </div>`;
}
