// Event page of MotoGP, Moto2 and Moto3 (event.html, event_moto2.html, event_moto3.html).
// One code for the three classes: what differs is in EVENT_CLASS, set in each page
// (id, label, API category, rider colours, Sprint and Warm Up only in MotoGP).
// Data: data/rounds/<year>/<class>/<GP>.json, loaded by js/event_round_data.js.
// Practice charts: js/fp1_analysis.js. Key numbers, pickers and PDFs: js/event_stats.js.
// WorldSBK has its own page code (js/event_sbk.js) with the same style (css/event.css).

const RIDER_STYLES = EVENT_CLASS.riderStyles || {};
const LINE_COLORS = ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6', '#e67e22', '#1abc9c', '#e84393', '#00cec9',
  '#fdcb6e', '#6c5ce7', '#d63031', '#00b894', '#e17055', '#0984e3'];
let GP_ROUNDS = [];

const logoImg = new Image();
logoImg.src = 'logo.png';
logoImg.onload = () => { if (window.CURRENT_EVENT_SHORT) drawCharts(); };

// Short name in the charts (MM93): colours of the season first (numbers change every year),
// then the class list, then the code in the practice data (js/fp1_analysis.js)
const practiceRiderCode = window.getRiderCode;
window.getRiderCode = name => {
  const n = String(name || '').trim();
  return (RIDER_STYLES[n] && RIDER_STYLES[n].code) || (EVENT_CLASS.riderCodes || {})[n] || practiceRiderCode(n);
};

// ---- Favourites and formats ----

function getFavoritesSet() {
  try {
    return siteLoadFavs(); // favourites of the season shown (js/season.js)
  } catch(e) {
    return new Set();
  }
}

function isRiderFavorite(riderName) {
  if (!riderName) return false;
  const favs = getFavoritesSet();
  const nameTrim = riderName.trim();
  if (favs.has(`${EVENT_CLASS.id}:${nameTrim}`) || favs.has(nameTrim)) return true;
  for (let item of favs) {
    const cleanItem = item.includes(':') ? item.split(':')[1] : item;
    if (cleanItem.toLowerCase() === nameTrim.toLowerCase()) return true;
  }
  return false;
}

function toggleFav(btn, riderName) {
  if (!riderName) return;
  const nameTrim = riderName.trim();
  const favKey = `${EVENT_CLASS.id}:${nameTrim}`;
  const favs = getFavoritesSet();
  let isFavNow = false;
  if (isRiderFavorite(nameTrim)) {
    favs.delete(favKey);
    favs.delete(nameTrim);
    for (let item of Array.from(favs)) {
      const cleanItem = item.includes(':') ? item.split(':')[1] : item;
      if (cleanItem.toLowerCase() === nameTrim.toLowerCase()) favs.delete(item);
    }
  } else {
    favs.add(favKey);
    isFavNow = true;
  }
  siteSaveFavs(favs);
  document.querySelectorAll('.standings-table tbody tr').forEach(tr => {
    if (tr.dataset.riderName && tr.dataset.riderName.toLowerCase() === nameTrim.toLowerCase()) {
      tr.classList.toggle('favorite', isFavNow);
      const b = tr.querySelector('.fav-btn');
      if (b) b.classList.toggle('active', isFavNow);
    }
  });
  renderAllPracticeAnalysisSections();
  renderRaceSessions();
}

function formatName(fullName) {
  if (!fullName) return '';
  const parts = fullName.trim().split(' ');
  if (parts.length < 2) return fullName;
  const normalized = parts.map(w =>
    w === w.toUpperCase() && w.length > 1 ? w.charAt(0) + w.slice(1).toLowerCase() : w
  );
  return normalized[0][0].toUpperCase() + '. ' + normalized.slice(1).join(' ');
}

function formatLapTime(sec) {
  if (typeof sec !== 'number' || isNaN(sec) || sec <= 0) return '-';
  const mins = Math.floor(sec / 60);
  const remSec = (sec % 60).toFixed(3);
  const remSecStr = (sec % 60) < 10 ? '0' + remSec : remSec;
  return mins > 0 ? (mins + "'" + remSecStr) : (remSecStr + 's');
}

function parseLapTimeToSeconds(timeStr) {
  if (!timeStr || timeStr === '-' || !timeStr.includes(':')) return null;
  const parts = timeStr.trim().split(':');
  if (parts.length < 2) return null;
  const min = parseFloat(parts[0]);
  const sec = parseFloat(parts[1]);
  return min * 60 + sec;
}

function calculateGap(p1TimeStr, riderTimeStr) {
  const p1Sec = parseLapTimeToSeconds(p1TimeStr);
  const rSec = parseLapTimeToSeconds(riderTimeStr);
  if (p1Sec === null || rSec === null) return '-';
  const diff = rSec - p1Sec;
  if (diff <= 0.0001) return '-';
  return '+' + diff.toFixed(3);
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

function calculateRacePts(pos) {
  const ptsMap = { 1: 25, 2: 20, 3: 16, 4: 13, 5: 11, 6: 10, 7: 9, 8: 8, 9: 7, 10: 6, 11: 5, 12: 4, 13: 3, 14: 2, 15: 1 };
  return ptsMap[pos] || 0;
}

function calculateSprintPts(pos) {
  const ptsMap = { 1: 12, 2: 9, 3: 7, 4: 6, 5: 5, 6: 4, 7: 3, 8: 2, 9: 1 };
  return ptsMap[pos] || 0;
}

// ---- Chart plugins ----
const watermarkPlugin = {
  id: 'watermarkLogo',
  beforeDraw: (chart) => {
    if (!logoImg.complete || logoImg.naturalWidth === 0) return;
    const ctx = chart.ctx;
    const { chartArea } = chart;
    if (!chartArea) return;
    ctx.save();
    ctx.globalAlpha = 0.09;
    const targetWidth = Math.min(220, (chartArea.right - chartArea.left) * 0.45);
    const targetHeight = (logoImg.naturalHeight / logoImg.naturalWidth) * targetWidth;
    const x = chartArea.left + 12;
    const y = chartArea.top + 10;
    ctx.drawImage(logoImg, x, y, targetWidth, targetHeight);
    ctx.restore();
  }
};

const raceBoundariesPlugin = {
  id: 'raceBoundaries',
  beforeDraw: (chart) => {
    const info = chart.raceBoundariesInfo;
    if (!info || !info.totalLaps || info.totalLaps < 4) return;
    const { ctx, chartArea, scales: { x } } = chart;
    if (!x || !chartArea) return;
    const p1End = info.part1EndLap;
    const p2End = info.part2EndLap;
    if (!p1End || !p2End || p1End <= 1) return;
    // Start of pace (between L1 and L2)
    const xStart = (x.getPixelForValue(0) + x.getPixelForValue(1)) / 2;
    // Boundary between 1/3 and 2/3 (between p1End and p1End+1)
    const xCut1 = (x.getPixelForValue(p1End - 1) + x.getPixelForValue(p1End)) / 2;
    // Boundary between 2/3 and 3/3 (between p2End and p2End+1)
    const xCut2 = (x.getPixelForValue(p2End - 1) + x.getPixelForValue(p2End)) / 2;
    const xEnd = chartArea.right;
    ctx.save();
    // Subtle background tint for alternating race parts
    ctx.fillStyle = 'rgba(255, 255, 255, 0.012)';
    ctx.fillRect(xStart, chartArea.top, xCut1 - xStart, chartArea.bottom - chartArea.top);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.038)';
    ctx.fillRect(xCut1, chartArea.top, xCut2 - xCut1, chartArea.bottom - chartArea.top);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.012)';
    ctx.fillRect(xCut2, chartArea.top, xEnd - xCut2, chartArea.bottom - chartArea.top);
    // Vertical boundary lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 4]);
    [xStart, xCut1, xCut2].forEach(xp => {
      ctx.beginPath();
      ctx.moveTo(xp, chartArea.top);
      ctx.lineTo(xp, chartArea.bottom);
      ctx.stroke();
    });
    ctx.restore();
  },
  afterDatasetsDraw: (chart) => {
    const info = chart.raceBoundariesInfo;
    if (!info || !info.totalLaps || info.totalLaps < 4) return;
    const { ctx, chartArea, scales: { x } } = chart;
    if (!x || !chartArea) return;
    const p1End = info.part1EndLap;
    const p2End = info.part2EndLap;
    if (!p1End || !p2End || p1End <= 1) return;
    const xStart = (x.getPixelForValue(0) + x.getPixelForValue(1)) / 2;
    const xCut1 = (x.getPixelForValue(p1End - 1) + x.getPixelForValue(p1End)) / 2;
    const xCut2 = (x.getPixelForValue(p2End - 1) + x.getPixelForValue(p2End)) / 2;
    const xEnd = chartArea.right;
    // Bottom stint labels (where indicated by user)
    const labelY = chartArea.bottom - 13;
    const stints = [
      { text: '1/3 race', x: (xStart + xCut1) / 2 },
      { text: '2/3 race', x: (xCut1 + xCut2) / 2 },
      { text: '3/3 race', x: (xCut2 + xEnd) / 2 }
    ];
    stints.forEach(st => {
      ctx.save();
      ctx.font = '600 10.5px Inter, sans-serif';
      const textW = ctx.measureText(st.text).width;
      const bgW = textW + 14;
      const bgH = 18;
      ctx.fillStyle = 'rgba(20, 24, 33, 0.85)';
      if (ctx.roundRect) {
        ctx.beginPath();
        ctx.roundRect(st.x - bgW / 2, labelY - bgH / 2, bgW, bgH, 4);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else {
        ctx.fillRect(st.x - bgW / 2, labelY - bgH / 2, bgW, bgH);
      }
      ctx.fillStyle = '#b0b8c4';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.text, st.x, labelY);
      ctx.restore();
    });
  }
};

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

// ---- Sprint and race charts ----
const RACE_SESSIONS = { SPR: { p: 'spr', key: 'sprint' }, RAC: { p: 'rac', key: 'race' } };
const RACE_RESULTS = { SPR: [], RAC: [] };   // classifications shown on the page
const RACE_CHARTS = { SPR: {}, RAC: {} };    // Chart.js instances: lap, gap, pace, density, t1-t4

function raceLaps(sessionKey, gpShort) {
  const all = sessionKey === 'SPR' ? window.EVENT_SPR_LAPS_DATA : window.EVENT_LAPS_DATA;
  return (all && all[gpShort]) || null;
}
function dropRaceChart(sessionKey, name) {
  const chart = RACE_CHARTS[sessionKey][name];
  if (chart) { try { chart.destroy(); } catch(e) {} }
  RACE_CHARTS[sessionKey][name] = null;
}
function renderRaceSessions(gpShort) {
  if (EVENT_CLASS.sprint) renderRaceSession('SPR', gpShort);
  renderRaceSession('RAC', gpShort);
}
// Called by the Favorites / Top 5 picker of js/event_stats.js
function renderSprProgression(gpShort) { if (EVENT_CLASS.sprint) renderRaceSession('SPR', gpShort); }
function renderRacProgression(gpShort) { renderRaceSession('RAC', gpShort); }

function drawCharts() {
  renderAllPracticeAnalysisSections(window.CURRENT_EVENT_SHORT);
  renderRaceSessions(window.CURRENT_EVENT_SHORT);
}

function toggleRaceMinimize(sessionKey) {
  const p = RACE_SESSIONS[sessionKey].p;
  const section = document.getElementById(p + '-progression-section');
  if (!section) return;
  const isMin = section.classList.toggle('minimized');
  try { localStorage.setItem(`overrevving_${p}_progression_minimized`, isMin ? '1' : '0'); } catch(e) {}
  const btn = document.getElementById(p + '-progression-min-btn');
  const icon = document.getElementById(p + '-progression-min-icon');
  if (isMin) {
    if (btn) btn.setAttribute('title', 'Expand');
    if (icon) icon.innerHTML = '<rect x="2" y="2" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.6" fill="none"/>';
  } else {
    if (btn) btn.setAttribute('title', 'Minimize');
    if (icon) icon.innerHTML = '<path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
    if (window.CURRENT_EVENT_SHORT) renderRaceSession(sessionKey);
  }
}

// All the charts of the Sprint (SPR) or of the race (RAC)
function renderRaceSession(sessionKey, currentGpShort) {
  const { p, key } = RACE_SESSIONS[sessionKey];
  if (!currentGpShort) currentGpShort = window.CURRENT_EVENT_SHORT;
  if (typeof updateFavoriteHints === 'function') updateFavoriteHints(currentGpShort);
  if (typeof renderRaceInsights === 'function') renderRaceInsights(currentGpShort);
  if (typeof renderManufacturersCard === 'function') renderManufacturersCard(currentGpShort, sessionKey);
  if (typeof renderRaceSpeedCard === 'function') renderRaceSpeedCard(currentGpShort, sessionKey);
  const sectionEl = document.getElementById(p + '-progression-section');
  if (!sectionEl) return;
  const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
  const rawLapsData = raceLaps(sessionKey, currentGpShort);
  if (!sessionLapData && !rawLapsData) {
    sectionEl.style.display = 'none';
    return;
  }
  const ridersPool = new Set([
    ...Object.keys((sessionLapData && sessionLapData.riders) || {}),
    ...Object.keys(rawLapsData || {})
  ]);
  const activeFavRiders = pickRaceRiders(ridersPool, currentGpShort, key);
  if (activeFavRiders.length === 0) {
    sectionEl.style.display = 'none';
    return;
  }
  sectionEl.style.display = 'block';
  if (localStorage.getItem(`overrevving_${p}_progression_minimized`) === '1' && !sectionEl.classList.contains('minimized')) {
    toggleRaceMinimize(sessionKey);
  }
  // Environmental conditions (Weather: condition, air temp, track temp)
  const sessionWeather = (typeof SESSION_WEATHER_DATA !== 'undefined' && SESSION_WEATHER_DATA[currentGpShort]) ? SESSION_WEATHER_DATA[currentGpShort] : {};
  const rawWeather = sessionWeather[key] || '';
  const weatherText = rawWeather.replace(/&#xB0;/g, '°').replace(/Â°/g, '°').replace(/Â/g, '').replace(/°C°C/g, '°C').trim();
  const weatherEl = document.getElementById(p + '-section-weather');
  if (weatherEl) {
    if (weatherText && weatherText !== 'Dry | Air: -- | Track: --') {
      weatherEl.textContent = weatherText;
      weatherEl.style.display = 'inline-flex';
    } else {
      weatherEl.style.display = 'none';
    }
  }
  renderSingleLapChart(sessionKey, 'chart-' + p + '-lapchart', currentGpShort, activeFavRiders);
  if (typeof renderRaceLapTimesBlock === 'function') renderRaceLapTimesBlock(p, rawLapsData, activeFavRiders);
  renderSingleGapChart(sessionKey, 'chart-' + p + '-gapchart', currentGpShort, activeFavRiders);
  renderPaceSection(sessionKey, currentGpShort);
  renderDensitySection(sessionKey, currentGpShort);
  renderRaceSectors(sessionKey, currentGpShort);
}

function renderSingleLapChart(sessionKey, canvasId, currentGpShort, activeFavRiders) {
  const canvasEl = document.getElementById(canvasId);
  if (!canvasEl) return;
  const sessionData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
  if (!sessionData || !sessionData.riders || sessionData.totalLaps === 0) {
    return;
  }
  const chartFavRiders = activeFavRiders.filter(r => !!sessionData.riders[r]);
  if (chartFavRiders.length === 0) return;
  const totalLaps = sessionData.totalLaps;
  const labels = [];
  for (let i = 1; i <= totalLaps; i++) {
    labels.push('L' + i);
  }
  let totalRidersInSession = 22;
  for (let rName in sessionData.riders) {
    (sessionData.riders[rName] || []).forEach(p => {
      if (p && p > totalRidersInSession) totalRidersInSession = p;
    });
  }
  let maxSelectedPos = 1;
  const datasets = chartFavRiders.map((rName, idx) => {
    const posData = sessionData.riders[rName] || [];
    posData.forEach(p => {
      if (p && p > maxSelectedPos) maxSelectedPos = p;
    });
    const style = RIDER_STYLES[rName] || {};
    const color = style.color || LINE_COLORS[idx % LINE_COLORS.length];
    const ds = {
      label: getRiderCode(rName),
      data: posData,
      borderColor: color,
      backgroundColor: color + '15',
      borderWidth: 3,
      tension: 0,
      pointRadius: 4,
      pointHoverRadius: 7,
      fill: false,
      spanGaps: false
    };
    if (style.borderDash) {
      ds.borderDash = style.borderDash;
    }
    return ds;
  });
  let maxPosToShow = maxSelectedPos + 1;
  if (maxPosToShow > totalRidersInSession) {
    maxPosToShow = totalRidersInSession;
  }
  if (maxPosToShow < 2) {
    maxPosToShow = 2;
  }
  dropRaceChart(sessionKey, 'lap');
  const ctx = canvasEl.getContext('2d');
  const chartInst = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: datasets
    },
    plugins: [watermarkPlugin, raceBoundariesPlugin],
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
            font: { family: 'Inter', size: 10, weight: '700' },
            boxWidth: 12,
            padding: 10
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
                return ' ' + context.dataset.label + ': OUT';
              }
              return ' ' + context.dataset.label + ': P' + context.parsed.y;
            }
          }
        }
      },
      layout: {
        padding: {
          top: 10,
          bottom: 6,
          left: 4,
          right: 12
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(255, 255, 255, 0.06)' },
          ticks: { color: '#999', font: { family: 'Inter', size: 11, weight: '600' } }
        },
        y: {
          reverse: true,
          min: 0.5,
          max: maxPosToShow + 0.5,
          afterBuildTicks: function(axis) {
            const tickVals = [];
            for (let i = 1; i <= maxPosToShow; i++) {
              tickVals.push(i);
            }
            axis.ticks = tickVals.map(v => ({ value: v }));
          },
          grid: { color: 'rgba(255, 255, 255, 0.06)' },
          ticks: {
            autoSkip: false,
            color: '#999',
            font: { family: 'Inter', size: 11, weight: '600' },
            callback: function(val) {
              return 'P' + val;
            }
          }
        }
      }
    }
  });
  const availLaps = [];
  for (let i = 2; i <= totalLaps; i++) availLaps.push(i);
  const cut1 = Math.round(availLaps.length / 3);
  const cut2 = Math.round((2 * availLaps.length) / 3);
  chartInst.raceBoundariesInfo = {
    totalLaps: totalLaps,
    part1EndLap: availLaps[cut1 - 1],
    part2EndLap: availLaps[cut2 - 1]
  };
  RACE_CHARTS[sessionKey].lap = chartInst;
}

function renderSingleGapChart(sessionKey, canvasId, currentGpShort, activeFavRiders) {
  const canvasEl = document.getElementById(canvasId);
  if (!canvasEl) return;
  const rawLapsData = raceLaps(sessionKey, currentGpShort);
  if (!rawLapsData || Object.keys(rawLapsData).length === 0) {
    return;
  }
  const chartFavRiders = activeFavRiders.filter(r => !!rawLapsData[r]);
  if (chartFavRiders.length === 0) return;
  let maxLaps = 0;
  for (let r in rawLapsData) {
    const laps = rawLapsData[r];
    if (Array.isArray(laps)) {
      laps.forEach((l, idx) => {
        const lapNum = (l && typeof l.lap === 'number') ? l.lap : (idx + 1);
        if (lapNum > maxLaps) maxLaps = lapNum;
      });
    }
  }
  const sessionLapData = (typeof EVENT_LAP_CHARTS_DATA !== 'undefined' && EVENT_LAP_CHARTS_DATA[sessionKey]) ? EVENT_LAP_CHARTS_DATA[sessionKey][currentGpShort] : null;
  if (sessionLapData && sessionLapData.totalLaps > maxLaps) {
    maxLaps = sessionLapData.totalLaps;
  }
  if (maxLaps === 0) return;
  const allCumTimes = {};
  for (let r in rawLapsData) {
    const laps = rawLapsData[r] || [];
    let cum = 0;
    let isRiderActive = true;
    const arr = [];
    for (let lapNum = 1; lapNum <= maxLaps; lapNum++) {
      let lMatch = laps.find(l => l && l.lap === lapNum);
      if (!lMatch && laps[lapNum - 1] && laps[lapNum - 1].lap == null) lMatch = laps[lapNum - 1];
      const sec = extractLapTimeSec(lMatch);
      if (sec !== null && sec > 0 && isRiderActive) {
        cum += sec;
        arr.push(Math.round(cum * 1000) / 1000);
      } else {
        isRiderActive = false;
        arr.push(null);
      }
    }
    allCumTimes[r] = arr;
  }
  const leaderCumPerLap = [];
  for (let lapIdx = 0; lapIdx < maxLaps; lapIdx++) {
    let minCum = Infinity;
    for (let r in allCumTimes) {
      const c = allCumTimes[r][lapIdx];
      if (c !== null && c > 0 && c < minCum) {
        minCum = c;
      }
    }
    leaderCumPerLap.push(minCum < Infinity ? minCum : null);
  }
  const labels = [];
  for (let i = 1; i <= maxLaps; i++) {
    labels.push('L' + i);
  }
  const GAP_OUTLIER_THRESHOLD = 40;
  let maxGapFound = 0;
  let maxRawGapFound = 0;
  const datasets = chartFavRiders.map((rName, idx) => {
    const riderCum = allCumTimes[rName] || [];
    const gaps = [];
    for (let lapIdx = 0; lapIdx < maxLaps; lapIdx++) {
      const c = riderCum[lapIdx];
      const lead = leaderCumPerLap[lapIdx];
      if (c !== null && lead !== null) {
        const gap = Math.max(0, Math.round((c - lead) * 1000) / 1000);
        gaps.push(gap);
        if (gap > maxRawGapFound) maxRawGapFound = gap;
        if (gap <= GAP_OUTLIER_THRESHOLD && gap > maxGapFound) {
          maxGapFound = gap;
        }
      } else {
        gaps.push(null);
      }
    }
    const style = RIDER_STYLES[rName] || {};
    const color = style.color || LINE_COLORS[idx % LINE_COLORS.length];
    const ds = {
      label: getRiderCode(rName),
      data: gaps,
      borderColor: color,
      backgroundColor: color + '15',
      borderWidth: 3,
      tension: 0.1,
      pointRadius: 3.5,
      pointHoverRadius: 6.5,
      fill: false,
      spanGaps: false
    };
    if (style.borderDash) {
      ds.borderDash = style.borderDash;
    }
    return ds;
  });
  dropRaceChart(sessionKey, 'gap');
  const effectiveMaxGap = maxGapFound > 0 ? maxGapFound : Math.min(maxRawGapFound, GAP_OUTLIER_THRESHOLD);
  let yAxisMax = Math.min(GAP_OUTLIER_THRESHOLD, Math.ceil(effectiveMaxGap + 1));
  if (yAxisMax < 3) yAxisMax = 3;
  const yAxisHeadroom = Math.max(0.6, Math.round(yAxisMax * 0.05 * 10) / 10);
  const yAxisBottom = yAxisMax + Math.max(0.5, Math.round(yAxisMax * 0.04 * 10) / 10);
  const ctx = canvasEl.getContext('2d');
  const chartInst = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: datasets
    },
    plugins: [watermarkPlugin, raceBoundariesPlugin],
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
            font: { family: 'Inter', size: 10, weight: '700' },
            boxWidth: 12,
            padding: 10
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
                return ' ' + context.dataset.label + ': OUT';
              }
              if (context.parsed.y === 0) {
                return ' ' + context.dataset.label + ': LEAD (0.000s)';
              }
              return ' ' + context.dataset.label + ': +' + context.parsed.y.toFixed(3) + 's';
            }
          }
        }
      },
      layout: {
        padding: {
          top: 10,
          bottom: 6,
          left: 4,
          right: 12
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(255, 255, 255, 0.06)' },
          ticks: { color: '#999', font: { family: 'Inter', size: 11, weight: '600' } }
        },
        y: {
          reverse: true,
          min: -yAxisHeadroom,
          max: yAxisBottom,
          afterBuildTicks: function(axis) {
            axis.ticks = axis.ticks.filter(t => t.value >= 0);
            if (!axis.ticks.some(t => t.value === 0)) {
              axis.ticks.unshift({ value: 0 });
            }
          },
          grid: {
            color: function(c) {
              if (c.tick && c.tick.value === 0) return 'rgba(46, 204, 113, 0.35)';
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
              if (val === 0) return 'LEAD';
              if (val > 0) return '+' + val + 's';
              return '';
            }
          }
        }
      }
    }
  });
  const availGapLaps = [];
  for (let i = 2; i <= maxLaps; i++) availGapLaps.push(i);
  const cutGap1 = Math.round(availGapLaps.length / 3);
  const cutGap2 = Math.round((2 * availGapLaps.length) / 3);
  chartInst.raceBoundariesInfo = {
    totalLaps: maxLaps,
    part1EndLap: availGapLaps[cutGap1 - 1],
    part2EndLap: availGapLaps[cutGap2 - 1]
  };
  RACE_CHARTS[sessionKey].gap = chartInst;
}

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

// Sector times lap by lap of the Sprint (SPR) or the race (RAC), without lap 1 and the final lap
function renderRaceSectors(sessionKey, currentGpShort) {
  if (!currentGpShort) currentGpShort = window.CURRENT_EVENT_SHORT;
  const sectionEl = document.getElementById(sessionKey === 'SPR' ? 'spr-sector-section' : 'sector-section');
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
    const canvasId = (sessionKey === 'SPR' ? 'chart-spr-sector-' : 'chart-sector-') + secKey;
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

// ---- Page ----
const CIRCUIT_SPECS = {
  THA: { length: '4.55 km', corners: '12 (5 left &middot; 7 right)', straight: '1000 m' },
  BRA: { length: '3.84 km', corners: '12 (4 left &middot; 8 right)', straight: '1000 m' },
  USA: { length: '5.51 km', corners: '20 (11 left &middot; 9 right)', straight: '1200 m' },
  SPA: { length: '4.42 km', corners: '13 (5 left &middot; 8 right)', straight: '607 m' },
  FRA: { length: '4.19 km', corners: '14 (5 left &middot; 9 right)', straight: '674 m' },
  CAT: { length: '4.66 km', corners: '14 (6 left &middot; 8 right)', straight: '1047 m' },
  ITA: { length: '5.25 km', corners: '15 (6 left &middot; 9 right)', straight: '1141 m' },
  HUN: { length: '4.11 km', corners: '16 (6 left &middot; 10 right)', straight: '760 m' },
  CZE: { length: '5.40 km', corners: '14 (6 left &middot; 8 right)', straight: '636 m' },
  NED: { length: '4.54 km', corners: '18 (6 left &middot; 12 right)', straight: '487 m' },
  GER: { length: '3.67 km', corners: '13 (10 left &middot; 3 right)', straight: '700 m' },
  GBR: { length: '5.90 km', corners: '18 (8 left &middot; 10 right)', straight: '770 m' },
  ARA: { length: '5.08 km', corners: '17 (10 left &middot; 7 right)', straight: '968 m' },
  RSM: { length: '4.23 km', corners: '16 (6 left &middot; 10 right)', straight: '530 m' },
  AUT: { length: '4.35 km', corners: '10 (3 left &middot; 7 right)', straight: '626 m' },
  JPN: { length: '4.80 km', corners: '14 (6 left &middot; 8 right)', straight: '762 m' },
  INA: { length: '4.30 km', corners: '17 (6 left &middot; 11 right)', straight: '507 m' },
  AUS: { length: '4.45 km', corners: '12 (7 left &middot; 5 right)', straight: '900 m' },
  MAL: { length: '5.54 km', corners: '15 (5 left &middot; 10 right)', straight: '920 m' },
  QAT: { length: '5.38 km', corners: '16 (6 left &middot; 10 right)', straight: '1068 m' },
  POR: { length: '4.59 km', corners: '15 (6 left &middot; 9 right)', straight: '970 m' },
  VAL: { length: '4.01 km', corners: '14 (9 left &middot; 5 right)', straight: '876 m' },
  AME: { length: '5.51 km', corners: '20 (11 left &middot; 9 right)', straight: '1200 m' },
  ARG: { length: '4.81 km', corners: '14 (5 left &middot; 9 right)', straight: '1076 m' },
  EMI: { length: '4.23 km', corners: '16 (6 left &middot; 10 right)', straight: '530 m' },
  SLD: { length: '4.66 km', corners: '14 (6 left &middot; 8 right)', straight: '1047 m' }
};

const MIN_ICON = '<path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';

function cleanWeather(txt, hasData) {
  if (/^cancell?ed$/i.test(txt || '')) return 'Cancelled';
  if (!txt || !txt.trim() || txt.trim().startsWith('|')) return hasData ? 'Dry | Air: -- | Track: --' : 'Not started yet';
  return txt.replace(/&#xB0;/g, '°').replace(/Â°/g, '°').replace(/Â/g, '').replace(/°C°C/g, '°C');
}

// ---- Classifications ----
function riderNameOf(r) {
  return r.rider ? (typeof r.rider === 'string' ? r.rider : (r.rider.full_name || r.name)) : (r.name || 'Rider');
}
function posSpan(pos) {
  return `<span class="${pos === 1 ? 'pos-1' : pos === 2 ? 'pos-2' : pos === 3 ? 'pos-3' : ''}">${pos}</span>`;
}
function resultRow(name, posCell, cells, extra) {
  const isFav = isRiderFavorite(name);
  return `<tr class="${isFav ? 'favorite' : ''}" data-rider-name="${name.replace(/"/g, '&quot;')}">
    <td class="star-col">
      <button class="fav-btn ${isFav ? 'active' : ''}" onclick="toggleFav(this, '${name.replace(/'/g, "\\'")}')" title="Favorite">&#x2605;</button>
    </td>
    <td class="pos-cell">${posCell}</td>
    <td>
      <div class="rider-name">${formatName(name)}${extra || ''}</div>
    </td>
    ${cells}
  </tr>`;
}
function emptyRow(cols, text) {
  return `<tr><td colspan="${cols}" style="text-align:center; padding: 24px; color: var(--text-sub);">${text}</td></tr>`;
}
function cancelledRow(cols, title, text) {
  return `<tr><td colspan="${cols}" style="text-align:center; padding: 32px 16px;">
    <div style="display:inline-block; padding: 6px 14px; background: rgba(231, 76, 60, 0.15); border: 1px solid rgba(231, 76, 60, 0.4); border-radius: 6px; color: #ff6b6b; font-weight: 600; font-size: 13px; margin-bottom: 6px;">
      🛑 ${title}
    </div>
    <div style="color: var(--text-sub); font-size: 12px; margin-top: 4px;">
      ${text}
    </div>
  </td></tr>`;
}
// Practice, qualifying, Warm Up; the starting grid has no laps column
function timedRows(results, withLaps) {
  const bestOf = r => r.time || (r.best_lap ? r.best_lap.time : null);
  const first = results[0] ? bestOf(results[0]) : null;
  return results.map((r, idx) => {
    const isNC = r.pos === 'NC' || r.status === 'OUTSTND' || r.position === null;
    const time = bestOf(r) || '-';
    const laps = r.laps !== undefined ? r.laps : (r.total_laps !== undefined ? r.total_laps : '-');
    return resultRow(riderNameOf(r), isNC ? '<span class="pos-dnf">NC</span>' : posSpan(r.pos || r.position || idx + 1),
      (withLaps ? `<td class="laps-cell">${laps}</td>` : '') + `<td class="time-cell">${time}</td><td class="gap-cell">${calculateGap(first, time)}</td>`);
  }).join('');
}
function isOut(r) {
  return r.pos === 'NC' || r.status === 'OUTSTND' || r.position === null || r.status === 'NOTFINISHFIRST';
}
function pointsOf(r, idx, table) {
  if (isOut(r)) return null;
  return r.pts !== undefined && r.pts !== null ? r.pts : table(r.pos || r.position || idx + 1);
}
function raceRowsHtml(gpShort, sessionKey, results, gridMap, table) {
  return results.map((r, idx) => {
    const out = isOut(r), pos = r.pos || r.position || idx + 1, name = riderNameOf(r), pts = pointsOf(r, idx, table);
    return resultRow(name, out ? '<span class="pos-dnf">DNF</span>' : posSpan(pos),
      `${gridGainCell(gridMap, name, pos, out)}
    ${raceTimeCells(gpShort, sessionKey, results, r, name, out)}
    <td class="pts-scored" style="${out ? 'color: #666;' : ''}">${pts === null ? '-' : pts}</td>`, fastestLapTag(gpShort, sessionKey, name));
  }).join('');
}
// Sprint + race points of the weekend
function gpPointsRows(sprint, race) {
  const map = new Map();
  const add = (results, table, ptsKey, posKey) => results.forEach((r, idx) => {
    const name = riderNameOf(r);
    if (!map.has(name)) map.set(name, { name, sprint: 0, race: 0, racePos: 99, sprintPos: 99 });
    const e = map.get(name);
    e[ptsKey] = Number(pointsOf(r, idx, table) || 0);
    e[posKey] = isOut(r) ? 99 : Number(r.pos || r.position || idx + 1);
  });
  add(sprint, calculateSprintPts, 'sprint', 'sprintPos');
  add(race, calculateRacePts, 'race', 'racePos');
  const total = e => e.sprint + e.race;
  return Array.from(map.values())
    .sort((a, b) => total(b) - total(a) || a.racePos - b.racePos || a.sprintPos - b.sprintPos)
    .map((e, idx) => resultRow(e.name, posSpan(idx + 1), `<td class="pts-scored" style="${total(e) === 0 ? 'color: #666;' : ''}">${total(e)}</td>`))
    .join('');
}

const TH = { star: '<th class="star-col"></th>', pos: '<th style="text-align:center">#</th>', rider: '<th>Rider</th>',
  laps: '<th style="text-align:center">Laps</th>', time: '<th style="text-align:right">Time</th>', gap: '<th style="text-align:right">Gap</th>',
  gain: '<th style="text-align:center" title="Places gained (▲) or lost (▼) from the grid">±</th>',
  toWinner: '<th style="text-align:right" title="Gap to the winner">Gap</th>',
  best: '<th class="bl-cell" style="text-align:right" title="Best lap of each rider, fastest of the race in purple">Best lap</th>',
  pts: '<th style="text-align:right">Pts</th>' };
const RESULT_TABLES = {
  timed: { cols: [22, 22, 130, 42, 72, 62], head: ['star', 'pos', 'rider', 'laps', 'time', 'gap'] },
  grid: { cols: [22, 24, 150, 84, 70], head: ['star', 'pos', 'rider', 'time', 'gap'] },
  race: { cols: [22, 24, 'auto', 34, 76, 66, 40], head: ['star', 'pos', 'rider', 'gain', 'toWinner', 'best', 'pts'] },
  points: { cols: [22, 24, 210, 69], head: ['star', 'pos', 'rider', 'pts'] }
};
function resultCard(id, title, sub, type, rows) {
  const tb = RESULT_TABLES[type];
  const cols = tb.cols.map((w, i) => `<col${tb.head[i] === 'best' ? ' class="bl-col"' : ''} style="width: ${w === 'auto' ? w : w + 'px'};">`).join('');
  return `<div class="col-card" data-session="${id}">
    <div class="col-header ${id}-header"><div class="col-header-title">${title}</div><div class="col-header-sub"${id === 'gp' ? '' : ` id="${id}-weather"`}>${sub}</div></div>
    <table class="standings-table" style="table-layout: fixed;">
      <colgroup>${cols}</colgroup>
      <thead><tr>${tb.head.map(h => TH[h]).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

// ---- Analysis sections (empty: the charts are drawn later) ----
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
function sectionHead(p, title, subtitle, btnId, iconId, onclick, ids) {
  return `<div class="sector-header">
    <div>
      <div class="sector-title">
        <span${ids ? ` id="${p}-section-title-text"` : ''}>${title}</span>
        <span class="fp1-weather-badge" id="${p}-section-weather" style="display: none;"></span>
      </div>
      <div class="sector-subtitle"${ids ? ` id="${p}-section-subtitle"` : ''}>${subtitle}</div>
    </div>
    <button class="win-btn" id="${btnId}" onclick="${onclick}" title="Minimize / Expand">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" id="${iconId}">${MIN_ICON}</svg>
    </button>
  </div>`;
}
// FP1, Practice and FP2 (FP3 of the 2027 format is added by js/event_stats.js). Titles and the tyre
// heatmap follow the data: js/fp1_analysis.js changes them when the tyre compounds are not published.
function practiceSection(p, title) {
  const cap = p[0].toUpperCase() + p.slice(1);
  const toggle = (id, on, fn, label) => `<button type="button" class="fp1-toggle-btn${on ? ' active' : ''}" id="${p}-${id}" onclick="set${cap}${fn}">${label}</button>`;
  const canvas260 = id => `<div class="progression-canvas-container" style="position: relative; width: 100%; height: 260px;">
      <canvas id="chart-${p}-${id}" style="width: 100%; height: 100%; display: block;"></canvas>
    </div>`;
  return `<div class="sector-section" id="${p}-analysis-section" style="display: none;">
    ${sectionHead(p, `&#x23F1; ${title} Analysis &amp; Tyre Strategy`, 'Comparing favorite riders (&#x2605;) &middot; Stints progression, compound choices (Front &amp; Rear) &amp; fastest lap per run', p + '-analysis-min-btn', p + '-analysis-min-icon', `toggle${cap}AnalysisMinimize()`, true)}
    <div class="progression-grid-unified" id="${p}-analysis-grid">
      <div class="sector-card" id="${p}-stints-card">
        <div class="sector-card-title">
          <span id="${p}-stints-title">Stints &amp; Tyre Strategy</span>
          <span class="sector-card-badge" id="${p}-stints-badge">Run by Run &middot; Laps &amp; Compound</span>
        </div>
        <div class="progression-canvas-container">
          <canvas id="chart-${p}-stints"></canvas>
          <div id="${p}-tooltip"></div>
        </div>
      </div>
      <div class="sector-card" id="${p}-heatmap-card">
        <div class="sector-card-title">
          <span>Tyre Choices Heatmap</span>
          <div class="fp1-toggle-group">
            ${toggle('heatmap-btn-matrix', true, "HeatmapMode('matrix')", 'Matrix 3&times;3')}
            ${toggle('heatmap-btn-riders', false, "HeatmapMode('riders')", 'Riders')}
          </div>
        </div>
        <div class="progression-canvas-container">
          <canvas id="chart-${p}-heatmap"></canvas>
          <div id="${p}-heatmap-tooltip"></div>
        </div>
      </div>
      <div class="sector-card" id="${p}-deg-card">
        <div class="sector-card-title">
          <span id="${p}-deg-title">Tyre Degradation</span>
          <div class="fp1-toggle-group" id="${p}-deg-filter-group"></div>
        </div>
        <div class="progression-canvas-container" style="height: 258px;">
          <canvas id="chart-${p}-deg"></canvas>
          <div id="${p}-deg-tooltip"></div>
        </div>
        <div class="deg-stats-row" id="${p === 'fp1' ? '' : p + '-'}deg-stats-strip"></div>
      </div>
      <div class="sector-card" id="${p}-density-card">
        <div class="sector-card-title">
          <span>Lap Times Range &amp; Density</span>
          <div class="fp1-toggle-group">
            ${toggle('density-btn-runs', true, "DensityMode('runs')", 'Progression')}
            ${toggle('density-btn-overall', false, "DensityMode('overall')", 'Overall')}
          </div>
        </div>
        ${canvas260('density')}
      </div>
      <div class="sector-card" id="${p}-truepace-card">
        <div class="sector-card-title">
          <span>True Pace &amp; Peak</span>
          <div class="fp1-toggle-group">
            ${toggle('truepace-btn-top5', true, 'TruePaceK(5)', 'Top 5')}
            ${toggle('truepace-btn-top8', false, 'TruePaceK(8)', 'Top 8')}
          </div>
        </div>
        ${canvas260('truepace')}
      </div>
    </div>
    ${sectorsBlock(p + '-sectors-block', p + '-sectors-container', false, 'Stints Progression &amp; Split Times', `<div class="fp1-toggle-group" id="${p}-sector-filter-group">
        ${toggle('sec-btn-favs', true, "SectorRiderMode('favs')", 'Favorites (&#x2605;)')}
        ${toggle('sec-btn-top5', false, "SectorRiderMode('top5')", 'Top 5')}
        ${toggle('sec-btn-all', false, "SectorRiderMode('all')", 'All Riders')}
      </div>`, sectorCards(p + '-sector-grid', `chart-${p}-sec-`))}
  </div>`;
}
function raceSection(sessionKey, title) {
  const p = RACE_SESSIONS[sessionKey].p, isSprint = sessionKey === 'SPR';
  const card = (name, chart, badge) => `<div class="sector-card"${badge ? ` id="${p}-${chart}-card"` : ''}>
        <div class="sector-card-title">
          <span>${name}</span>
          ${badge ? `<span class="sector-card-badge" id="${p}-${chart}-badge">${badge}</span>` : ''}
        </div>
        <div class="progression-canvas-container">
          <canvas id="chart-${p}-${chart}"></canvas>
        </div>
      </div>`;
  return `<div class="sector-section" id="${p}-progression-section" style="display: none;">
    ${sectionHead(p, `&#x1F4CA; ${title} - Progression, Gap to Leader, Pace Delta, Lap Times Density &amp; Track Sectors`, 'Comparing favorite riders (&#x2605;) &middot; Lap Chart, Gap to Leader, 3-Part Pace Delta, Lap Time Distribution &amp; Sectors T1-T4', p + '-progression-min-btn', p + '-progression-min-icon', `toggleRaceMinimize('${sessionKey}')`)}
    <div class="progression-grid-unified" id="${p}-progression-grid">
      ${card('Position Progression (Lap Chart)', 'lapchart')}
      ${card('Gap to Leader', 'gapchart')}
      ${card('Pace Delta [3 Part Race]', 'pace', '1/3 &middot; 2/3 &middot; 3/3')}
      ${card('Lap Times Range &amp; Density', 'density', 'L2 - End &middot; Excludes Lap 1')}
    </div>
    <!-- js/race_laptimes.js, js/fp1_analysis.js (renderRaceSpeedCard), js/event_stats.js -->
    <div class="laptimes-block" id="${p}-laptimes"></div>
    <div class="speed-block" id="${p}-speed"></div>
    <div class="ins-man-block" id="${p}-manufacturers"></div>
    ${sectorsBlock(p + '-sectors-block', isSprint ? 'spr-sector-section' : 'sector-section', true, 'Lap-by-Lap Sector Times &middot; Excludes Lap 1 &amp; Final Lap', '', sectorCards(p + '-sector-grid', isSprint ? 'chart-spr-sector-' : 'chart-sector-'))}
  </div>`;
}

// res = classifications by session id (fp1, pr, fp2, fp3, spq, q1, q2, grid, sprint, wup, race)
function renderPageLayout(year, gp, res) {
  const hasSprint = !!EVENT_CLASS.sprint;
  window.CURRENT_EVENT_SHORT = gp.short;
  RACE_RESULTS.SPR = res.sprint;
  RACE_RESULTS.RAC = res.race;

  const weather = (window.SESSION_WEATHER_DATA && SESSION_WEATHER_DATA[gp.short]) || {};
  const isCancelled = id => String(weather[id] || '').toLowerCase().includes('cancel');
  const raceCancelled = isCancelled('race');
  const sub = id => cleanWeather(weather[id], res[id].length > 0);
  const timedCard = (id, title, name) => resultCard(id, '&#x23F1;&#xFE0F; ' + title, sub(id), 'timed',
    timedRows(res[id], true) || emptyRow(6, `No ${name} data available for this round.`));

  const gridMap = buildGridPosMap(res.grid);
  const cards = [
    timedCard('fp1', 'FP1', 'FP1'), timedCard('pr', 'PR', 'Practice (PR)'), timedCard('fp2', 'FP2', 'FP2'),
    timedCard('q1', 'Q1', 'Q1'), timedCard('q2', 'Q2', 'Q2'),
    resultCard('grid', '&#x1F3C1; STARTING GRID', sub('grid'), 'grid', timedRows(res.grid, false) || emptyRow(5, 'No Starting Grid data available for this round.'))
  ];
  if (hasSprint) {
    // From 2027 the Sprint has its own grid, set by Friday's Sprint Qualifying
    const sprintGrid = res.spq.length ? buildGridPosMap(res.spq) : gridMap;
    cards.push(resultCard('sprint', '&#x26A1; SPRINT RACE', sub('sprint'), 'race',
      raceRowsHtml(gp.short, 'SPR', res.sprint, sprintGrid, calculateSprintPts) || emptyRow(7, 'No Sprint Race data available for this round.')));
    cards.push(!res.wup.length && isCancelled('wup')
      ? resultCard('wup', '&#x23F1;&#xFE0F; WUP', sub('wup'), 'timed', cancelledRow(6, 'Warm Up Cancelled', 'Session cancelled due to severe weather conditions.'))
      : timedCard('wup', 'WUP', 'Warm Up (WUP)'));
  }
  cards.push(resultCard('race', `&#x1F3C1; ${hasSprint ? 'MAIN RACE' : 'RACE'}`, sub('race'), 'race', raceCancelled
    ? cancelledRow(7, 'Race Cancelled', 'Cancelled by Race Direction due to severe weather and hazardous wind conditions.')
    : raceRowsHtml(gp.short, 'RAC', res.race, gridMap, calculateRacePts) || emptyRow(7, `No ${hasSprint ? 'Main Race' : 'Race'} data available for this round.`)));
  if (hasSprint) cards.push(resultCard('gp', '&#x1F3C6; GP POINTS', 'Sprint + Main Race', 'points', gpPointsRows(res.sprint, res.race) || emptyRow(4, 'No GP Standings data available.')));

  const flag = gp.countryCode ? `<img src="https://flagcdn.com/w20/${gp.countryCode}.png" srcset="https://flagcdn.com/w40/${gp.countryCode}.png 2x" class="flag-img" alt="${gp.location}">` : '';
  const specs = CIRCUIT_SPECS[gp.short] || { length: '4.55 km', corners: '12 (5 left &middot; 7 right)', straight: '1000 m' };
  const detail = (label, val) => `<div class="detail-item"><span class="detail-label">${label}</span><span class="detail-val">${val}</span></div>`;
  document.getElementById('event-main').innerHTML = `
    <div class="hero-card">
      ${eventNavHtml(GP_ROUNDS.map(r => ({ round: r.round, name: r.name, label: r.name })), gp.round, r => `${EVENT_CLASS.page}?year=${year}&round=${r.round}`)}
      <div class="hero-top">
        <div>
          <span class="cat-badge">${EVENT_CLASS.label.toUpperCase()}</span>
          <span class="round-badge">${gp.round} &middot; ${year}</span>
          <h1 class="event-title">${gp.name}</h1>
          <div class="event-meta">
            <span class="meta-item">${flag} ${gp.circuit} &middot; ${gp.location}</span>
            <span class="meta-item">📅 ${gp.date}</span>${window.EVENT_ROUND_UPDATED ? `<span class="meta-item meta-updated">Updated <b>${window.EVENT_ROUND_UPDATED}</b></span>` : ''}
          </div>
          ${raceCancelled && hasSprint ? `
          <div style="margin-top: 14px; display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; background: rgba(231, 76, 60, 0.15); border: 1px solid rgba(231, 76, 60, 0.4); border-radius: 8px; color: #ff8585; font-size: 13px;">
            <span>🛑</span>
            <span><strong>Notice:</strong> Sunday Main Race was cancelled due to adverse weather and hazardous wind conditions. Official GP classification & championship points are awarded based on the Sprint Race.</span>
          </div>` : ''}
        </div>
      </div>
      <div class="event-details-grid">
        ${detail('Circuit Length', specs.length)}
        ${detail('Corners', specs.corners)}
        ${detail('Longest Straight', specs.straight)}
        ${detail('Category', EVENT_CLASS.label + ' World Championship')}
      </div>
    </div>
    <div class="pdf-bar" id="pdf-bar"></div>
    <div class="grid-wrapper-event"><div class="grid-event-col">${cards.join('')}</div></div>
    <div id="race-insights"></div>
    ${practiceSection('fp1', 'FP1 - Free Practice 1')}
    ${practiceSection('pr', 'PR - Practice')}
    ${practiceSection('fp2', 'FP2 - Free Practice 2')}
    ${hasSprint ? raceSection('SPR', 'SPR RACE') : ''}
    ${raceSection('RAC', hasSprint ? 'MAIN RACE' : 'RACE')}
    <div class="round-nav-bar">
      <div class="footer-social-inline">
        <div class="footer-social-title">Get in touch with ZioG</div>
        <div class="social-icons">
          <a class="social-icon" href="https://www.instagram.com/ziog.2/" target="_blank" rel="noopener" title="Instagram" style="color:#e1306c">
          <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/></svg>
          </a>
          <a class="social-icon" href="https://www.youtube.com/@ZioG91" target="_blank" rel="noopener" title="YouTube" style="color:#ff0000">
          <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z"/></svg>
          </a>
          <a class="social-icon" href="https://www.tiktok.com/@ziog91" target="_blank" rel="noopener" title="TikTok" style="color:#ccc">
          <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.75a4.85 4.85 0 0 1-1.01-.06z"/></svg>
          </a>
          <a class="social-icon" href="https://www.facebook.com/mrandreagalassi/" target="_blank" rel="noopener" title="Facebook" style="color:#1877f2">
          <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
          </a>
        </div>
      </div>
    </div>`;

  // Race PDFs: RAC2 where the race was restarted, the Sprint's when the race was cancelled
  const restarted = String(year) === String(EVENT_CLASS.season) && (EVENT_CLASS.rac2Rounds || []).includes(gp.short);
  setEventPdfs({ year, short: gp.short, cls: EVENT_CLASS.label, race: raceCancelled && hasSprint ? 'SPR' : restarted ? 'RAC2' : 'RAC' });
  addNewFormatSessions(year, gp.short, res.fp3, res.spq);
  drawCharts();
}

// ---- Live results (current season): the official API a few minutes before the GP file ----
const API = 'https://api.motogp.pulselive.com/motogp/v1/results';
const apiJson = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

// Fills res with the finished sessions; true when something was added or replaced
async function loadLiveResults(year, gp, res) {
  const seasonUuid = (await siteSeasonInfo()).motogp_season_uuid;
  const events = await apiJson(`${API}/events?seasonUuid=${seasonUuid}&categoryUuid=${EVENT_CLASS.apiCategory}`);
  const event = events.find(e => e.short_name === gp.short);
  if (!event) return false;
  const url = `${API}/sessions?eventUuid=${event.id}&categoryUuid=${EVENT_CLASS.apiCategory}`;
  const sessions = await apiJson(url);
  const finished = sessions.filter(s => s.status === 'FINISHED');
  window.EVENT_LIVE = { url, signature: finished.map(s => s.id).sort().join() };

  const ofType = type => finished.filter(s => s.type === type);
  const [fp1, fp2, fp3] = ofType('FP');
  // 2027 format: Sprint Qualifying is "SPQ" or, if the API calls it "Q" too, the earliest of three
  const quali = sessions.filter(s => s.type === 'Q').sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const spq = finished.find(s => s.type === 'SPQ' || s.type === 'SQ') ||
    (EVENT_CLASS.sprint && Number(year) >= 2027 && quali.length >= 3 && quali[0].status === 'FINISHED' ? quali[0] : null);
  const qs = quali.filter(s => s !== spq);
  const done = s => (s && s.status === 'FINISHED' ? s : null);
  const wanted = { fp1, fp2, fp3, pr: ofType('PR')[0], spq, q1: done(qs[0]), q2: done(qs[1]),
    race: finished.filter(s => String(s.type || '').startsWith('RAC')).pop() };
  if (EVENT_CLASS.sprint) Object.assign(wanted, { sprint: ofType('SPR')[0], wup: ofType('WUP')[0] });

  let changed = false;
  await Promise.all(Object.keys(wanted).map(async id => {
    // Sessions already in the GP file are kept: names there match the lap data and the PDFs
    if (!wanted[id] || res[id].length) return;
    try {
      const list = (await apiJson(`${API}/session/${wanted[id].id}/classification`)).classification || [];
      if (list.length) { res[id] = list; changed = true; }
    } catch (e) { /* next refresh */ }
  }));
  // Until the official grid is out: Q2 order, then the Q1 riders who did not go through
  if (!res.grid.length && res.q2.length) {
    const inQ2 = new Set(res.q2.map(riderNameOf));
    res.grid = res.q2.concat(res.q1.filter(r => !inQ2.has(riderNameOf(r)))).map((r, i) => ({ position: i + 1, rider: r.rider, name: riderNameOf(r), time: r.time || (r.best_lap && r.best_lap.time) || '-' }));
    changed = true;
  }
  return changed;
}

async function initEventPage() {
  const params = new URLSearchParams(window.location.search);
  const year = params.get('year') || await siteSeasonYear();
  let round = String(params.get('round') || '').toUpperCase();
  if (/^\d+$/.test(round)) round = 'R' + round.padStart(2, '0');
  const calendar = await loadSeasonCalendar(year);
  GP_ROUNDS = (calendar && calendar.motogp_rounds) || [];
  if (!GP_ROUNDS.length) {
    document.getElementById('event-main').innerHTML = `<p style="text-align:center;padding:40px;color:var(--text-sub)">No calendar available for ${year}.</p>`;
    return;
  }
  // No round in the link: open the latest GP that already has results
  if (!round) round = ((await latestRoundWithData(EVENT_CLASS.id, year, GP_ROUNDS)) || GP_ROUNDS[0]).round;
  const gp = GP_ROUNDS.find(r => r.round === round || String(r.short || '').toUpperCase() === round) || GP_ROUNDS[0];
  // Shareable address: put year and GP in the link if they were not there
  if (params.get('year') !== String(year) || params.get('round') !== gp.round) {
    params.set('year', year); params.set('round', gp.round);
    history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash);
  }

  await loadEventRoundData(EVENT_CLASS.id, year, gp.short);
  watchEventRound(EVENT_CLASS.id, year, gp.short, gp.date, initEventPage);
  // Other seasons: rider colours of that year's teams
  const hasStyles = EVENT_CLASS.id === 'motogp' ? hasMotoGPRiderStyles(year) : String(year) === String(EVENT_CLASS.season);
  if (!hasStyles) await applySeasonRiderStyles(RIDER_STYLES, EVENT_CLASS.id, year);

  const { label } = EVENT_CLASS;
  document.title = `${year} ${label} ${gp.round} · ${gp.name} · Overrevving`;
  if (window.SEO) SEO.update({
    title: `${label} ${gp.name} ${year}: results & analysis · Overrevving`,
    description: `${label} ${gp.name} ${year} at ${gp.circuit}: results, lap charts, sectors, race pace, stints and weather of every session.`,
    event: { name: `${label} ${gp.name} ${year}`, circuit: gp.circuit, location: gp.location, country: (gp.countryCode || '').toUpperCase(), dateText: gp.date, superEvent: `${label} World Championship ${year}` },
    breadcrumb: [['Overrevving', ''], [label, EVENT_CLASS.standings], [gp.name, null]]
  });

  const data = (window.STATIC_EVENT_DATA && STATIC_EVENT_DATA[gp.short]) || {};
  const res = {};
  ['fp1', 'pr', 'fp2', 'fp3', 'spq', 'q1', 'q2', 'grid', 'sprint', 'wup', 'race'].forEach(id => { res[id] = data[id] || []; });
  renderPageLayout(year, gp, res);

  if (String(year) !== await siteCurrentSeason()) return;
  try {
    if (await loadLiveResults(year, gp, res)) renderPageLayout(year, gp, res);
  } catch (e) { console.warn('Live API not available, using the GP file:', e); }
}

document.addEventListener('DOMContentLoaded', initEventPage);
// The practice charts are drawn by hand on the canvas: redraw them at the new size
window.addEventListener('resize', () => { if (window.CURRENT_EVENT_SHORT) renderAllPracticeAnalysisSections(window.CURRENT_EVENT_SHORT); });
