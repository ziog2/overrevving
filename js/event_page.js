// Event pages of MotoGP, Moto2, Moto3 and WorldSBK: everything they have in common.
// Favourites, formats, result tables, page header, analysis sections, drawing of the races.
// What differs: EVENT_CLASS in each page, js/event_gp.js (MotoGP, Moto2, Moto3), js/event_sbk.js
// (WorldSBK) and js/event_mx.js (MXGP, MX2, Supercross), which give RACE_SESSIONS, RACE_RESULTS and raceLaps() and build the page.
// Charts: js/fp1_analysis.js (practice, top speed), js/race_charts.js, js/race_laptimes.js.
// Key numbers, pickers and PDFs: js/event_stats.js. Style: css/event.css.

const RIDER_STYLES = EVENT_CLASS.riderStyles || {};
const LINE_COLORS = ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6', '#e67e22', '#1abc9c', '#e84393', '#00cec9',
  '#fdcb6e', '#6c5ce7', '#d63031', '#00b894', '#e17055', '#0984e3'];

const logoImg = new Image();
logoImg.src = '/logo.png';
logoImg.onload = () => { if (window.CURRENT_EVENT_SHORT) drawCharts(); };

// Short name in the charts (MM93): colours of the season first (numbers change every year),
// then the class list, then the code in the practice data (js/fp1_analysis.js)
const practiceRiderCode = window.getRiderCode || (n => {  // not on event_mx.html: initials, until the first standings are out
  const parts = n.split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts.pop().slice(0, 2) : n.slice(0, 3)).toUpperCase();
});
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

// Riders move between MotoGP, Moto2 and Moto3, so their stars count in all three; WorldSBK has its own
function sameFavorites(item) {
  return !EVENT_CLASS.ownFavorites || item.startsWith(EVENT_CLASS.id + ':');
}

function isRiderFavorite(riderName) {
  if (!riderName) return false;
  const favs = getFavoritesSet();
  const nameTrim = riderName.trim();
  if (favs.has(`${EVENT_CLASS.id}:${nameTrim}`) || favs.has(nameTrim)) return true;
  for (let item of favs) {
    if (!sameFavorites(item)) continue;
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
      if (!sameFavorites(item)) continue;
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
  if (!timeStr || timeStr === '-' || !/[:']/.test(timeStr)) return null;
  const parts = timeStr.trim().split(/[:']/);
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

// ---- Races ----
function renderRaceSessions(gpShort) {
  Object.keys(RACE_SESSIONS).forEach(k => renderRaceSession(k, gpShort));
}
function drawCharts() {
  renderAllPracticeAnalysisSections(window.CURRENT_EVENT_SHORT);
  renderRaceSessions(window.CURRENT_EVENT_SHORT);
}

function toggleRaceMinimize(sessionKey) {
  const { p, minKey } = RACE_SESSIONS[sessionKey];
  const section = document.getElementById(p + '-progression-section');
  if (!section) return;
  const isMin = section.classList.toggle('minimized');
  try { localStorage.setItem(minKey, isMin ? '1' : '0'); } catch(e) {}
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

// All the charts of a race
function renderRaceSession(sessionKey, currentGpShort) {
  const { p, key, minKey } = RACE_SESSIONS[sessionKey];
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
  if (localStorage.getItem(minKey) === '1' && !sectionEl.classList.contains('minimized')) {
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

// ---- Classifications ----
function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function riderNameOf(r) {
  return r.rider ? (typeof r.rider === 'string' ? r.rider : (r.rider.full_name || r.name)) : (r.name || 'Rider');
}
function posSpan(pos) {
  return `<span class="${pos === 1 ? 'pos-1' : pos === 2 ? 'pos-2' : pos === 3 ? 'pos-3' : ''}">${pos}</span>`;
}
function resultRow(name, posCell, cells, extra) {
  const isFav = isRiderFavorite(name);
  return `<tr class="${isFav ? 'favorite' : ''}" data-rider-name="${escHtml(name)}">
    <td class="star-col">
      <button class="fav-btn ${isFav ? 'active' : ''}" onclick="toggleFav(this, this.closest('tr').dataset.riderName)" title="Favorite">&#x2605;</button>
    </td>
    <td class="pos-cell">${posCell}</td>
    <td>
      <div class="rider-name">${escHtml(formatName(name))}${extra || ''}</div>
    </td>
    ${cells}
  </tr>`;
}
function pointsCell(pts) {
  return `<td class="pts-scored" style="${pts ? '' : 'color: #666;'}">${pts}</td>`;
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
    return resultRow(name, out ? `<span class="pos-dnf">${r.out || 'DNF'}</span>` : posSpan(pos),
      `${gridGainCell(gridMap, name, pos, out)}
    ${raceTimeCells(gpShort, sessionKey, results, r, name, out)}
    <td class="pts-scored" style="${out ? 'color: #666;' : ''}">${pts === null ? '-' : pts}</td>`, fastestLapTag(gpShort, sessionKey, name));
  }).join('');
}
const TH = { star: '<th class="star-col"></th>', pos: '<th style="text-align:center">#</th>', rider: '<th>Rider</th>',
  laps: '<th style="text-align:center">Laps</th>', time: '<th style="text-align:right">Time</th>', gap: '<th style="text-align:right">Gap</th>',
  gain: '<th style="text-align:center" title="Places gained (▲) or lost (▼) from the grid">±</th>',
  toWinner: '<th style="text-align:right" title="Gap to the winner">Gap</th>',
  best: '<th class="bl-cell" style="text-align:right" title="Best lap of each rider, fastest of the race in purple">Best lap</th>',
  pts: '<th style="text-align:right">Pts</th>',
  r1: '<th style="text-align:right" title="Race 1">R1</th>', sp: '<th style="text-align:right" title="Superpole Race">SP</th>',
  r2: '<th style="text-align:right" title="Race 2">R2</th>' };
const RESULT_TABLES = {
  timed: { cols: [22, 22, 130, 42, 72, 62], head: ['star', 'pos', 'rider', 'laps', 'time', 'gap'] },
  grid: { cols: [22, 24, 150, 84, 70], head: ['star', 'pos', 'rider', 'time', 'gap'] },
  race: { cols: [22, 24, 'auto', 34, 76, 66, 40], head: ['star', 'pos', 'rider', 'gain', 'toWinner', 'best', 'pts'] },
  points: { cols: [22, 24, 210, 69], head: ['star', 'pos', 'rider', 'pts'] },
  roundPoints: { cols: [22, 24, 'auto', 38, 38, 38, 44], head: ['star', 'pos', 'rider', 'r1', 'sp', 'r2', 'pts'] }
};
function resultCard(id, title, sub, type, rows) {
  const tb = RESULT_TABLES[type];
  const cols = tb.cols.map((w, i) => `<col${tb.head[i] === 'best' ? ' class="bl-col"' : ''} style="width: ${w === 'auto' ? w : w + 'px'};">`).join('');
  return `<div class="col-card" data-session="${id}">
    <div class="col-header ${id}-header"><div class="col-header-title">${title}</div><div class="col-header-sub" id="${id}-weather">${sub}</div></div>
    <table class="standings-table" style="table-layout: fixed;">
      <colgroup>${cols}</colgroup>
      <thead><tr>${tb.head.map(h => TH[h]).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

const MIN_ICON = '<path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';

// ---- Analysis sections (empty: the charts are drawn later) ----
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
// A practice session (FP3 of the MotoGP 2027 format is added by js/event_stats.js). Titles and the tyre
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
  const { p, sectors, sectorCanvas } = RACE_SESSIONS[sessionKey];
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
    ${sectorsBlock(p + '-sectors-block', sectors, true, 'Lap-by-Lap Sector Times &middot; Excludes Lap 1 &amp; Final Lap', '', sectorCards(p + '-sector-grid', sectorCanvas))}
  </div>`;
}

// ---- Page ----
// details = [[label, value], ...]; notice = optional box under the title
function heroHtml({ nav, badge, round, title, place, date, notice, details }) {
  return `<div class="hero-card">
      ${nav}
      <div class="hero-top">
        <div>
          <span class="cat-badge">${badge}</span>
          <span class="round-badge">${round}</span>
          <h1 class="event-title">${title}</h1>
          <div class="event-meta">
            <span class="meta-item">${place}</span>
            <span class="meta-item">📅 ${date}</span>${window.EVENT_ROUND_UPDATED ? `<span class="meta-item meta-updated">Updated <b>${window.EVENT_ROUND_UPDATED}</b></span>` : ''}
          </div>
          ${notice || ''}
        </div>
      </div>
      <div class="event-details-grid">
        ${details.map(([label, val]) => `<div class="detail-item"><span class="detail-label">${label}</span><span class="detail-val">${val}</span></div>`).join('')}
      </div>
    </div>`;
}
function flagHtml(code, alt) {
  return code ? `<img src="https://flagcdn.com/w20/${code}.png" srcset="https://flagcdn.com/w40/${code}.png 2x" class="flag-img" alt="${alt}">` : '';
}
function pageHtml(hero, cards, sections) {
  return `
    ${hero}
    <div class="pdf-bar" id="pdf-bar"></div>
    <div class="grid-wrapper-event"><div class="grid-event-col">${cards.join('')}</div></div>
    <div id="race-insights"></div>
    ${sections.join('')}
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
      </div>`;
}
function pageMessage(text) {
  document.getElementById('event-main').innerHTML = `<p style="text-align:center;padding:40px;color:var(--text-sub)">${escHtml(text)}</p>`;
}
// Shareable address: put year and round in the link if they were not there
function setPageAddress(params, year, round) {
  if (params.get('year') === String(year) && params.get('round') === round) return;
  params.set('year', year); params.set('round', round);
  history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash);
}
function setPageTitle({ year, round, name, circuit, location, country, date, contents, superEvent }) {
  const { label } = EVENT_CLASS;
  document.title = `${year} ${label} ${round} · ${name} · Overrevving`;
  if (window.SEO) SEO.update({
    title: `${label} ${name} ${year}: results & analysis · Overrevving`,
    description: `${label} ${name} ${year} at ${circuit}: results, lap charts, sectors, race pace, stints and ${contents} of every session.`,
    event: { name: `${label} ${name} ${year}`, circuit, location, country, dateText: date, superEvent },
    breadcrumb: [['Overrevving', ''], [label, EVENT_CLASS.standings], [name, null]]
  });
}

// The practice charts are drawn by hand on the canvas: redraw them at the new size (event_mx.html uses Chart.js, which does it by itself)
window.addEventListener('resize', () => { if (window.CURRENT_EVENT_SHORT && !EVENT_CLASS.chartsResize) renderAllPracticeAnalysisSections(window.CURRENT_EVENT_SHORT); });
