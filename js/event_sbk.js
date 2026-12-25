// WorldSBK event page (event_sbk.html).
// Data: data/rounds/<year>/sbk/<ROUND>.json, written by
// .github/scripts/update_sbk_events.py from the official WorldSBK API and the
// "Chronological Analysis" PDF of every session, loaded by js/event_round_data.js.
// Practice and Superpole analysis reuse js/fp1_analysis.js (same charts as the
// MotoGP / Moto2 / Moto3 pages); the races (Race 1, Superpole Race, Race 2) have lap chart
// and gap to leader here, the other charts in js/race_charts.js, js/race_laptimes.js and
// js/fp1_analysis.js. Key numbers, PDFs, rider picker and tables: js/event_stats.js.

var RIDER_STYLES = {};
var LINE_COLORS = ['#3498db', '#e74c3c', '#2ecc71', '#f1c40f', '#9b59b6', '#e67e22', '#1abc9c', '#e84393', '#00cec9', '#fdcb6e'];

var watermarkPlugin = (function () {
  var img = new Image();
  img.src = 'logo.png';
  return {
    id: 'watermarkLogo',
    beforeDraw: function (chart) {
      if (!img.complete || !img.naturalWidth || !chart.chartArea) return;
      var a = chart.chartArea, ctx = chart.ctx;
      var w = Math.min(220, (a.right - a.left) * 0.45), h = img.naturalHeight / img.naturalWidth * w;
      ctx.save(); ctx.globalAlpha = 0.09; ctx.drawImage(img, a.left + 12, a.top + 10, w, h); ctx.restore();
    }
  };
})();

// ---- Sessions ----------------------------------------------------------------
var SBK_SESSIONS = [
  { key: 'fp1', label: 'FP1', title: 'Free Practice 1', kind: 'practice' },
  { key: 'fp2', label: 'FP2', title: 'Free Practice 2', kind: 'practice' },
  { key: 'fp3', label: 'FP3', title: 'Free Practice 3', kind: 'practice' },
  { key: 'sp', label: 'SUPERPOLE', title: 'Superpole', kind: 'practice' },
  { key: 'race1', label: 'RACE 1', title: 'Race 1', kind: 'race', id: 'R1' },
  { key: 'wup', label: 'WARM UP', title: 'Warm Up', kind: 'practice' },
  { key: 'spr', label: 'SUPERPOLE RACE', title: 'Superpole Race', kind: 'race', id: 'SR' },
  { key: 'race2', label: 'RACE 2', title: 'Race 2', kind: 'race', id: 'R2' }
];
// Races, read also by js/race_charts.js, js/event_stats.js and js/fp1_analysis.js
var RACE_SESSIONS = {
  R1: { p: 'r1', key: 'race1', name: 'Race 1', sectors: 'r1-sector-section', sectorCanvas: 'chart-r1-sector-' },
  SR: { p: 'spr', key: 'spr', name: 'Superpole Race', sectors: 'spr-sector-section', sectorCanvas: 'chart-spr-sector-' },
  R2: { p: 'r2', key: 'race2', name: 'Race 2', sectors: 'r2-sector-section', sectorCanvas: 'chart-r2-sector-' }
};
var RACE_RESULTS = {};        // classifications of the races, for js/race_charts.js
var ISO3_TO_2 = { AUS: 'au', PRT: 'pt', NLD: 'nl', HUN: 'hu', CZE: 'cz', ESP: 'es', ITA: 'it', GBR: 'gb', FRA: 'fr',
  IDN: 'id', ARG: 'ar', DEU: 'de', GER: 'de', USA: 'us', JPN: 'jp', THA: 'th', QAT: 'qa', BEL: 'be', AUT: 'at', SVK: 'sk', POL: 'pl', TUR: 'tr', SMR: 'sm' };

var SBK_GP = null;            // current round (calendar entry)
var SBK_YEAR = null;
var SBK_ROUNDS = [];
var SBK_SPEED = {};           // top speed chart of each race: { mode, inst }

// ---- Helpers -----------------------------------------------------------------
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function msStr(ms) {        // race time: 32:49.765
  if (!ms) return '';
  var s = (ms % 60000 / 1000).toFixed(3);
  return Math.floor(ms / 60000) + ':' + (s.length < 6 ? '0' : '') + s;
}
function timeToSec(t) {
  if (!t || t === '-') return null;
  var m = String(t).match(/^(?:(\d+)['':])?(\d+(?:\.\d+)?)$/);
  return m ? (m[1] ? +m[1] * 60 : 0) + parseFloat(m[2]) : null;
}
// Used by the practice charts of js/fp1_analysis.js
function formatLapTime(sec) {
  if (sec === null || isNaN(sec)) return '-';
  var mins = Math.floor(sec / 60), rem = (sec % 60).toFixed(3);
  var remStr = (sec % 60) < 10 ? '0' + rem : rem;
  return mins > 0 ? (mins + "'" + remStr) : (remStr + 's');
}
function formatName(fullName) {
  if (!fullName) return '';
  var parts = fullName.trim().split(' ');
  if (parts.length < 2) return fullName;
  return parts[0][0].toUpperCase() + '. ' + parts.slice(1).join(' ');
}
function normKey(n) { return String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function riderStyle(name, idx) {
  return (typeof getFp1RiderStyle === 'function') ? getFp1RiderStyle(name, idx) : { color: LINE_COLORS[idx % LINE_COLORS.length] };
}
function roundData(name) {
  var g = window[name];
  return (g && SBK_GP && g[SBK_GP.code]) || {};
}
function results(key) { return roundData('STATIC_EVENT_DATA')[key] || []; }
function raceLaps(id) { return roundData('EVENT_RACE_LAPS_DATA')[RACE_SESSIONS[id].key] || null; }
function eachRace(fn) { Object.keys(RACE_SESSIONS).forEach(function (id) { fn(id, RACE_SESSIONS[id]); }); }
// The round data under the names the shared charts use
function shareRaceData() {
  window.EVENT_LAP_CHARTS_DATA = {};
  eachRace(function (id, r) {
    var chart = roundData('EVENT_RACE_CHART_DATA')[r.key];
    EVENT_LAP_CHARTS_DATA[id] = {};
    if (chart) EVENT_LAP_CHARTS_DATA[id][SBK_GP.code] = chart;
    RACE_RESULTS[id] = results(r.key).map(function (x) {
      return { rider: x.rider, pos: x.pos || 'NC', laps: x.laps, time: msStr(x.time_ms), dnf: !x.pos };
    });
  });
}

// ---- Favourites (same storage as the other event pages, series "sbk") -------
function getFavoritesSet() { try { return siteLoadFavs(); } catch (e) { return new Set(); } }
function isRiderFavorite(name) {
  if (!name) return false;
  var favs = getFavoritesSet(), n = name.trim().toLowerCase();
  if (favs.has('sbk:' + name.trim())) return true;
  for (var it of favs) {
    if (!String(it).startsWith('sbk:')) continue;
    if (it.slice(4).toLowerCase() === n) return true;
  }
  return false;
}
function toggleFav(btn, name) {
  var favs = getFavoritesSet(), was = isRiderFavorite(name);
  Array.from(favs).forEach(function (it) { if (String(it).toLowerCase() === ('sbk:' + name).toLowerCase()) favs.delete(it); });
  if (!was) favs.add('sbk:' + name.trim());
  try { siteSaveFavs(favs); } catch (e) { /* private mode */ }
  document.querySelectorAll('tr[data-rider-name]').forEach(function (tr) {
    if (tr.dataset.riderName.toLowerCase() === name.toLowerCase()) {
      tr.classList.toggle('favorite', !was);
      var b = tr.querySelector('.fav-btn');
      if (b) b.classList.toggle('active', !was);
    }
  });
  renderAllPracticeAnalysisSections(SBK_GP.code);
  eachRace(renderRaceSession);
}
// ---- Practice / Superpole analysis (js/fp1_analysis.js) ----------------------
// The FP1, FP2 and FP3 controllers already exist there; Superpole is added here.
PRACTICE_ANALYSIS_CONTROLLERS.sp = createPracticeAnalysisController({
  prefix: 'sp', capPrefix: 'Sp', stintsGlobal: 'EVENT_SP_STINTS_DATA', sectorsGlobal: 'EVENT_SP_SECTORS_DATA',
  weatherKey: 'sp', staticKey: 'sp', degStripId: 'sp-deg-stats-strip',
  titleWithTyres: '⏱ SUPERPOLE - Runs Analysis & Tyre Strategy',
  titleNoTyres: '⏱ SUPERPOLE - Runs Analysis',
  minStorageKey: 'overrevving_sp_analysis_minimized', heatmapStorageKey: 'overrevving_sp_heatmap_mode'
});
['Sp'].forEach(function (cap) {
  var c = PRACTICE_ANALYSIS_CONTROLLERS[cap.toLowerCase()];
  window['toggle' + cap + 'AnalysisMinimize'] = function () { return c.toggleMinimize(); };
  window['set' + cap + 'DensityMode'] = function (m) { return c.setDensityMode(m); };
  window['set' + cap + 'TruePaceK'] = function (k) { return c.setTruePaceK(k); };
  window['set' + cap + 'SectorRiderMode'] = function (m) { return c.setSectorRiderMode(m); };
  window['set' + cap + 'HeatmapMode'] = function (m) { return c.setHeatmapMode(m); };
  window['set' + cap + 'DegFilter'] = function (x) { return c.setDegFilter(x); };
  window['set' + cap + 'SpeedMode'] = function (m) { return c.setSpeedMode(m); };
  window['render' + cap + 'AnalysisSection'] = function (cur) { return c.renderSection(cur); };
});
delete PRACTICE_ANALYSIS_CONTROLLERS.pr;  // no "Practice" session in WorldSBK
function practiceSectionHtml(p, title) {
  var cap = p.charAt(0).toUpperCase() + p.slice(1);
  var strip = p === 'fp1' ? 'deg-stats-strip' : p + '-deg-stats-strip';
  var secCards = [1, 2, 3, 4].map(function (i) {
    return '<div class="sector-card sector-card-t' + i + '"><div class="sector-card-title"><span>Sector ' + i + ' (T' + i + ')</span>' +
      '<span class="sector-card-badge badge-t' + i + '">T' + i + '</span></div><div class="sector-canvas-container"><canvas id="chart-' + p + '-sec-t' + i + '"></canvas></div></div>';
  }).join('');
  return '<div class="sector-section" id="' + p + '-analysis-section" style="display: none;">' +
    '<div class="sector-header"><div><div class="sector-title"><span id="' + p + '-section-title-text">&#x23F1; ' + title + ' Analysis &amp; Stints Strategy</span>' +
    '<span class="fp1-weather-badge" id="' + p + '-section-weather" style="display: none;"></span></div>' +
    '<div class="sector-subtitle" id="' + p + '-section-subtitle">Comparing favorite riders (&#x2605;) &middot; Stints progression, pace degradation, lap times density &amp; fastest lap per run</div></div>' +
    '<button class="win-btn" id="' + p + '-analysis-min-btn" onclick="toggle' + cap + 'AnalysisMinimize()" title="Minimize / Expand">' +
    '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" id="' + p + '-analysis-min-icon"><path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>' +
    '<div class="progression-grid-unified" id="' + p + '-analysis-grid">' +
      '<div class="sector-card" id="' + p + '-stints-card"><div class="sector-card-title"><span id="' + p + '-stints-title">Stints Progression</span>' +
        '<span class="sector-card-badge" id="' + p + '-stints-badge">Run by Run &middot; Laps &amp; Pace</span></div>' +
        '<div class="progression-canvas-container"><canvas id="chart-' + p + '-stints"></canvas><div id="' + p + '-tooltip"></div></div></div>' +
      '<div class="sector-card" id="' + p + '-heatmap-card" style="display: none;"><div class="sector-card-title"><span>Tyre Choices Heatmap</span>' +
        '<div class="fp1-toggle-group"><button type="button" class="fp1-toggle-btn active" id="' + p + '-heatmap-btn-matrix" onclick="set' + cap + 'HeatmapMode(\'matrix\')">Matrix 3&times;3</button>' +
        '<button type="button" class="fp1-toggle-btn" id="' + p + '-heatmap-btn-riders" onclick="set' + cap + 'HeatmapMode(\'riders\')">Riders</button></div></div>' +
        '<div class="progression-canvas-container"><canvas id="chart-' + p + '-heatmap"></canvas><div id="' + p + '-heatmap-tooltip"></div></div></div>' +
      '<div class="sector-card" id="' + p + '-deg-card"><div class="sector-card-title"><span id="' + p + '-deg-title">Pace Degradation</span>' +
        '<div class="fp1-toggle-group" id="' + p + '-deg-filter-group"></div></div>' +
        '<div class="progression-canvas-container" style="height: 258px;"><canvas id="chart-' + p + '-deg"></canvas><div id="' + p + '-deg-tooltip"></div></div>' +
        '<div class="deg-stats-row" id="' + strip + '"></div></div>' +
      '<div class="sector-card" id="' + p + '-density-card"><div class="sector-card-title"><span>Lap Times Range &amp; Density</span>' +
        '<div class="fp1-toggle-group"><button type="button" class="fp1-toggle-btn active" id="' + p + '-density-btn-runs" onclick="set' + cap + 'DensityMode(\'runs\')">Progression</button>' +
        '<button type="button" class="fp1-toggle-btn" id="' + p + '-density-btn-overall" onclick="set' + cap + 'DensityMode(\'overall\')">Overall</button></div></div>' +
        '<div class="progression-canvas-container" style="position: relative; width: 100%; height: 260px;"><canvas id="chart-' + p + '-density" style="width: 100%; height: 100%; display: block;"></canvas></div></div>' +
      '<div class="sector-card" id="' + p + '-truepace-card"><div class="sector-card-title"><span>True Pace &amp; Peak</span>' +
        '<div class="fp1-toggle-group"><button type="button" class="fp1-toggle-btn active" id="' + p + '-truepace-btn-top5" onclick="set' + cap + 'TruePaceK(5)">Top 5</button>' +
        '<button type="button" class="fp1-toggle-btn" id="' + p + '-truepace-btn-top8" onclick="set' + cap + 'TruePaceK(8)">Top 8</button></div></div>' +
        '<div class="progression-canvas-container" style="position: relative; width: 100%; height: 260px;"><canvas id="chart-' + p + '-truepace" style="width: 100%; height: 100%; display: block;"></canvas></div></div>' +
    '</div>' +
    '<div class="fp1-sectors-block" id="' + p + '-sectors-container" style="margin-top: 24px; padding-top: 18px; border-top: 1px solid rgba(255, 255, 255, 0.08);">' +
      '<div class="sector-card-title" style="margin-bottom: 14px; display: flex; align-items: center; justify-content: space-between;">' +
        '<div style="display: flex; align-items: center; gap: 8px;"><span style="font-size: 13px; font-weight: 800; letter-spacing: 0.5px; text-transform: uppercase; color: #fff;">&#x23F1;&#xFE0F; Track Sectors Analysis (T1 &middot; T2 &middot; T3 &middot; T4)</span>' +
        '<span class="sector-card-badge" style="background: rgba(255,255,255,0.06); color: #94a3b8; font-size: 10px; font-weight: 700;">Stints Progression &amp; Split Times</span></div>' +
        '<div class="fp1-toggle-group" id="' + p + '-sector-filter-group">' +
          '<button type="button" class="fp1-toggle-btn active" id="' + p + '-sec-btn-favs" onclick="set' + cap + 'SectorRiderMode(\'favs\')">Favorites (&#x2605;)</button>' +
          '<button type="button" class="fp1-toggle-btn" id="' + p + '-sec-btn-top5" onclick="set' + cap + 'SectorRiderMode(\'top5\')">Top 5</button>' +
          '<button type="button" class="fp1-toggle-btn" id="' + p + '-sec-btn-all" onclick="set' + cap + 'SectorRiderMode(\'all\')">All Riders</button>' +
        '</div></div>' +
      '<div class="sector-grid-1row" id="' + p + '-sector-grid">' + secCards + '</div>' +
    '</div></div>';
}

// ---- Races ---------------------------------------------------------------------
function raceSectionHtml(id) {
  var r = RACE_SESSIONS[id], p = r.p;
  var card = function (title, chart, badge) {
    return '<div class="sector-card" id="' + p + '-' + chart + '-card"><div class="sector-card-title"><span>' + title + '</span>' +
      (badge ? '<span class="sector-card-badge" id="' + p + '-' + chart + '-badge">' + badge + '</span>' : '') + '</div>' +
      '<div class="progression-canvas-container"><canvas id="chart-' + p + '-' + chart + '"></canvas></div></div>';
  };
  return '<div class="sector-section" id="' + p + '-progression-section" style="display: none;">' +
    '<div class="sector-header"><div><div class="sector-title"><span>&#x1F4CA; ' + r.name + ' - Progression, Gap to Leader, Pace Delta, Lap Times Density &amp; Track Sectors</span></div>' +
    '<div class="sector-subtitle">Comparing favorite riders (&#x2605;) &middot; Lap Chart, Gap to Leader, 3-Part Pace Delta, Lap Time Distribution &amp; Sectors T1-T4</div></div>' +
    '<button class="win-btn" onclick="toggleSbkRace(\'' + id + '\')" title="Minimize / Expand"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" id="' + p + '-race-min-icon"><path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>' +
    '<div class="progression-grid-unified" id="' + p + '-progression-grid">' +
      card('Position Progression (Lap Chart)', 'lapchart') +
      card('Gap to Leader', 'gap', 'Seconds &middot; End of Each Lap') +
      card('Pace Delta [3 Part Race]', 'pace', '1/3 &middot; 2/3 &middot; 3/3') +
      card('Lap Times Range &amp; Density', 'density', 'L2 - End &middot; Excludes Lap 1') +
    '</div>' +
    '<div class="laptimes-block" id="' + p + '-laptimes"></div>' +
    '<div class="speed-block" id="' + p + '-speed"></div>' +
    '<div class="ins-man-block" id="' + p + '-manufacturers"></div>' +
    sectorsBlock('rac-sectors-block', r.sectors, true, 'Lap-by-Lap Sector Times &middot; Excludes Lap 1 &amp; Final Lap', '', sectorCards(p + '-sector-grid', r.sectorCanvas)) +
    '</div>';
}

window.toggleSbkRace = function (id) {
  var p = RACE_SESSIONS[id].p, s = document.getElementById(p + '-progression-section');
  if (!s) return;
  var min = s.classList.toggle('minimized');
  try { localStorage.setItem('overrevving_sbk_' + p + '_minimized', min ? '1' : '0'); } catch (e) { /* ignore */ }
  var icon = document.getElementById(p + '-race-min-icon');
  if (icon) icon.innerHTML = min ? '<rect x="2" y="2" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.6" fill="none"/>' : '<path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
  if (!min) renderRaceSession(id);
};

function baseLineOptions(yOpts, tooltipLabel) {
  return {
    responsive: true, maintainAspectRatio: false, animation: { duration: 300 },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: true, position: 'top', labels: { color: '#ccc', font: { family: 'Inter', size: 12 }, boxWidth: 24, padding: 16 } },
      tooltip: { backgroundColor: '#1e1e22', titleColor: '#fff', bodyColor: '#ddd', borderColor: '#3a3a42', borderWidth: 1, padding: 10,
        callbacks: { label: tooltipLabel } }
    },
    layout: { padding: { top: 10, bottom: 6, left: 4, right: 12 } },
    scales: {
      x: { grid: { color: 'rgba(255, 255, 255, 0.06)' }, ticks: { color: '#999', font: { family: 'Inter', size: 11, weight: '600' } } },
      y: Object.assign({ grid: { color: 'rgba(255, 255, 255, 0.06)' } }, yOpts)
    }
  };
}
function lineDataset(name, idx, data) {
  var st = riderStyle(name, idx);
  var ds = { label: getRiderCode(name), data: data, borderColor: st.color, backgroundColor: st.color + '15', borderWidth: 3,
    tension: 0, pointRadius: 3, pointHoverRadius: 6, fill: false, spanGaps: false };
  if (st.borderDash) ds.borderDash = st.borderDash;
  return ds;
}

// All the charts of a race (id = R1, SR, R2)
function renderRaceSession(id) {
  var r = RACE_SESSIONS[id], p = r.p, code = SBK_GP.code, el = document.getElementById(p + '-progression-section');
  if (!el) return;
  if (typeof updateFavoriteHints === 'function') updateFavoriteHints(code);
  renderManufacturersCard(code, id);
  var chart = roundData('EVENT_RACE_CHART_DATA')[r.key], laps = raceLaps(id);
  if (!chart || !laps || !Object.keys(laps).length) { el.style.display = 'none'; return; }
  el.style.display = 'block';
  if (localStorage.getItem('overrevving_sbk_' + p + '_minimized') === '1' && !el.classList.contains('minimized')) { toggleSbkRace(id); return; }
  if (el.classList.contains('minimized')) return;
  var riders = pickRaceRiders(Object.keys(laps), code, r.key);
  var total = chart.totalLaps || 0;
  var labels = []; for (var i = 1; i <= total; i++) labels.push('L' + i);

  // 1. Lap chart
  var maxPos = 2;
  var posSets = riders.map(function (n, i) {
    var d = (chart.riders[n] || []).slice(0, total);
    d.forEach(function (v) { if (v > maxPos) maxPos = v; });
    return lineDataset(n, i, d);
  });
  maxPos = Math.min(maxPos + 1, Object.keys(chart.riders).length || maxPos + 1);
  var pad = Math.min(0.5, Math.max(0.12, (maxPos - 1) * 0.04));
  dropRaceChart(id, 'lap');
  RACE_CHARTS[id].lap = new Chart(document.getElementById('chart-' + p + '-lapchart').getContext('2d'), {
    type: 'line', data: { labels: labels, datasets: posSets }, plugins: [watermarkPlugin],
    options: baseLineOptions({
      reverse: true, min: 1 - pad, max: maxPos + pad,
      afterBuildTicks: function (axis) { var t = []; for (var k = 1; k <= maxPos; k++) t.push({ value: k }); axis.ticks = t; },
      ticks: { autoSkip: false, color: '#999', font: { family: 'Inter', size: 11, weight: '600' }, callback: function (v) { return 'P' + v; } }
    }, function (c) { return c.parsed.y == null ? ' ' + c.dataset.label + ': OUT' : ' ' + c.dataset.label + ': P' + c.parsed.y; })
  });

  // 2. Gap to leader
  var gapSets = riders.map(function (n, i) { return lineDataset(n, i, (chart.gaps[n] || []).slice(0, total)); });
  dropRaceChart(id, 'gap');
  RACE_CHARTS[id].gap = new Chart(document.getElementById('chart-' + p + '-gap').getContext('2d'), {
    type: 'line', data: { labels: labels, datasets: gapSets }, plugins: [watermarkPlugin],
    options: baseLineOptions({ reverse: true, beginAtZero: true,
      ticks: { color: '#999', font: { family: 'Inter', size: 11, weight: '600' }, callback: function (v) { return '+' + Number(v).toFixed(1) + 's'; } }
    }, function (c) { return ' ' + c.dataset.label + ': ' + (c.parsed.y === 0 ? 'Leader' : '+' + c.parsed.y.toFixed(3) + 's'); })
  });

  // 3. Shared charts
  renderPaceSection(id, code);
  renderDensitySection(id, code);
  renderRaceLapTimesBlock(p, laps, riders);
  renderRaceSectors(id, code);
  renderSbkSpeed(id, laps, riders);
}
// Top speed (chart of js/fp1_analysis.js), lap 1 left out
function renderSbkSpeed(id, laps, riders) {
  var r = RACE_SESSIONS[id], p = r.p, host = document.getElementById(p + '-speed');
  var st = SBK_SPEED[id] || (SBK_SPEED[id] = { mode: 'favs', inst: null });
  var towGaps = slipstreamGaps(laps, 'SBK_' + SBK_GP.code, results(r.key));
  var all = Object.keys(laps).map(function (n) {
    return { n: n, st: speedRangeStats([(laps[n] || []).filter(function (l) { return l.lap !== 1; })], towGaps && (towGaps[n] || {})) };
  }).filter(function (x) { return x.st; });
  if (!all.length) { host.innerHTML = ''; return; }
  if (!document.getElementById(p + '-speed-container')) {
    host.innerHTML = speedRangeBlockHtml(p, st.mode, 'sbkSpeedMode_' + id, SPEED_RACE_BADGE,
      'Lap 1 (standing start) and readings under 85% of the rider\'s best (crashes, slow laps) are left out. ' + SPEED_TOW_NOTE);
  }
  document.getElementById(p + '-speed-btn-favs').textContent = racePickMode(Object.keys(laps)) === 'top5' ? 'Top 5' : 'Favorites (★)';
  st.inst = speedRangeDraw(p, st.inst, all, st.mode, riders);
}
eachRace(function (id, r) {
  window['sbkSpeedMode_' + id] = function (m) {
    if (!SBK_SPEED[id]) return;
    SBK_SPEED[id].mode = m;
    speedRangeSetActive(r.p, m);
    renderRaceSession(id);
  };
});

// ---- Result columns ------------------------------------------------------------
function favCell(name) {
  return '<td class="star-col"><button class="fav-btn' + (isRiderFavorite(name) ? ' active' : '') + '" onclick="toggleFav(this, \'' + name.replace(/'/g, "\\'") + '\')" title="Favorite">&#x2605;</button></td>';
}
function posCell(pos, dnf) {
  if (dnf) return '<td class="pos-cell"><span class="pos-dnf">' + dnf + '</span></td>';
  return '<td class="pos-cell"><span class="' + (pos === 1 ? 'pos-1' : pos === 2 ? 'pos-2' : pos === 3 ? 'pos-3' : '') + '">' + pos + '</span></td>';
}
function practiceRows(items) {
  if (!items.length) return '<tr><td colspan="6" style="text-align:center; padding: 24px; color: var(--text-sub);">No session data available yet.</td></tr>';
  var p1 = timeToSec(items[0].time);
  return items.map(function (r, i) {
    var t = timeToSec(r.time);
    var gap = (p1 && t && t - p1 > 0.0001) ? '+' + (t - p1).toFixed(3) : '-';
    return '<tr class="' + (isRiderFavorite(r.rider) ? 'favorite' : '') + '" data-rider-name="' + esc(r.rider) + '">' + favCell(r.rider) +
      posCell(r.pos || i + 1, r.pos && r.time ? null : 'NC') + '<td><div class="rider-name">' + esc(formatName(r.rider)) + '</div></td>' +
      '<td class="laps-cell">' + (r.laps != null ? r.laps : '-') + '</td><td class="time-cell">' + esc(r.time || '-') + '</td><td class="gap-cell">' + gap + '</td></tr>';
  }).join('');
}
function raceRows(id) {
  var key = RACE_SESSIONS[id].key, items = results(key), code = SBK_GP.code;
  if (!items.length) return '<tr><td colspan="7" style="text-align:center; padding: 24px; color: var(--text-sub);">No race data available yet.</td></tr>';
  var grid = {}, st = roundData('EVENT_STATS_DATA')[key];
  ((st && st.riders) || []).forEach(function (x) { if (x.grid) grid[normKey(x.rider)] = x.grid; });
  return items.map(function (r, i) {
    var dnf = r.pos ? null : (r.status && /^(DNS|DSQ|EXC)/i.test(r.status) ? r.status.toUpperCase().slice(0, 3) : r.status === 'Not Started' ? 'DNS' : 'DNF');
    return '<tr class="' + (isRiderFavorite(r.rider) ? 'favorite' : '') + '" data-rider-name="' + esc(r.rider) + '">' + favCell(r.rider) +
      posCell(r.pos, dnf) + '<td><div class="rider-name">' + esc(formatName(r.rider)) + fastestLapTag(code, id, r.rider) + '</div></td>' + gridGainCell(grid, r.rider, r.pos, dnf) +
      raceTimeCells(code, id, RACE_RESULTS[id], RACE_RESULTS[id][i], r.rider, Boolean(dnf)) +
      '<td class="pts-scored" style="' + (dnf ? 'color: #666;' : '') + '">' + (dnf ? '-' : (r.pts != null ? r.pts : 0)) + '</td></tr>';
  }).join('');
}
// Points of the weekend: the races held so far
function pointsRows() {
  var by = {}, list = [];
  SBK_SESSIONS.forEach(function (s) {
    if (s.kind !== 'race') return;
    results(s.key).forEach(function (r) {
      var e = by[r.rider];
      if (!e) { e = by[r.rider] = { rider: r.rider, total: 0, best: 99, race1: '–', spr: '–', race2: '–' }; list.push(e); }
      e.total += r.pts || 0;
      e[s.key] = r.pos ? r.pts || 0 : '–';
      if (r.pos && r.pos < e.best) e.best = r.pos;
    });
  });
  if (!list.length) return '<tr><td colspan="7" style="text-align:center; padding: 24px; color: var(--text-sub);">No race data available yet.</td></tr>';
  list.sort(function (a, b) { return b.total - a.total || a.best - b.best; });
  return list.map(function (e, i) {
    return '<tr class="' + (isRiderFavorite(e.rider) ? 'favorite' : '') + '" data-rider-name="' + esc(e.rider) + '">' + favCell(e.rider) + posCell(i + 1) +
      '<td><div class="rider-name">' + esc(formatName(e.rider)) + '</div></td>' +
      ['race1', 'spr', 'race2'].map(function (k) { return '<td class="gap-cell">' + e[k] + '</td>'; }).join('') +
      '<td class="pts-scored" style="' + (e.total ? '' : 'color: #666;') + '">' + e.total + '</td></tr>';
  }).join('');
}
function pointsColumnHtml() {
  return '<div class="col-card" data-session="points"><div class="col-header gp-header"><div class="col-header-title">&#x1F3C6; ROUND POINTS</div><div class="col-header-sub">R1 + SP + R2</div></div>' +
    '<table class="standings-table" style="table-layout: fixed;"><colgroup><col style="width: 22px;"><col style="width: 24px;"><col style="width: auto;"><col style="width: 38px;"><col style="width: 38px;"><col style="width: 38px;"><col style="width: 44px;"></colgroup>' +
    '<thead><tr><th class="star-col"></th><th style="text-align:center">#</th><th>Rider</th><th style="text-align:right" title="Race 1">R1</th><th style="text-align:right" title="Superpole Race">SP</th><th style="text-align:right" title="Race 2">R2</th><th style="text-align:right">Pts</th></tr></thead>' +
    '<tbody>' + pointsRows() + '</tbody></table></div>';
}
function sessionSub(key) {
  var info = roundData('SESSION_INFO_DATA')[key];
  if (!info || !info.start) return 'Not scheduled';
  var d = new Date(info.start + ':00Z');
  var when = d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }) + ' ' + info.start.slice(11, 16);
  if (info.status === 'FINISHED') return when;
  return (results(key).length ? 'Provisional · ' : 'Not started yet · ') + when;
}
function columnHtml(s) {
  var practice = s.kind === 'practice';
  var head = '<div class="col-header ' + s.key + '-header sbk-' + s.key + '-header"><div class="col-header-title">' + (practice ? '&#x23F1;&#xFE0F; ' : '&#x1F3C1; ') + s.label + '</div>' +
    '<div class="col-header-sub">' + esc(sessionSub(s.key)) + '</div></div>';
  if (practice) {
    return '<div class="col-card" data-session="' + s.key + '">' + head + '<table class="standings-table" style="table-layout: fixed;">' +
      '<colgroup><col style="width: 22px;"><col style="width: 22px;"><col style="width: 130px;"><col style="width: 42px;"><col style="width: 72px;"><col style="width: 62px;"></colgroup>' +
      '<thead><tr><th class="star-col"></th><th style="text-align:center">#</th><th>Rider</th><th style="text-align:center">Laps</th><th style="text-align:right">Time</th><th style="text-align:right">Gap</th></tr></thead>' +
      '<tbody>' + practiceRows(results(s.key)) + '</tbody></table></div>';
  }
  return '<div class="col-card" data-session="' + s.key + '">' + head + '<table class="standings-table" style="table-layout: fixed;">' +
    '<colgroup><col style="width: 22px;"><col style="width: 24px;"><col style="width: auto;"><col style="width: 34px;"><col style="width: 76px;"><col class="bl-col" style="width: 66px;"><col style="width: 40px;"></colgroup>' +
    '<thead><tr><th class="star-col"></th><th style="text-align:center">#</th><th>Rider</th><th style="text-align:center" title="Places gained (▲) or lost (▼) from the grid">±</th><th style="text-align:right" title="Gap to the winner">Gap</th>' +
    '<th class="bl-cell" style="text-align:right" title="Best lap of each rider, fastest of the race in purple">Best lap</th><th style="text-align:right">Pts</th></tr></thead>' +
    '<tbody>' + raceRows(s.id) + '</tbody></table></div>';
}

// Official PDFs of a session (tabs of js/session_tabs.js), drawn by js/event_stats.js
function officialPdfs(key) {
  var sess = roundData('SESSION_INFO_DATA')[key];
  if (!sess || !sess.sid || !results(key).length) return [];
  var base = 'https://resources.worldsbk.com/files/results/' + SBK_YEAR + '/' + SBK_GP.code + '/SBK/' + sess.sid;
  var links = [['📊 Classification', base + '/CLA/Results.pdf'], ['⏱️ Analysis', base + '/LAP/' + (sess.pdf || 'ChronologicalAnalysis.pdf')]];
  if (SBK_SESSIONS.some(function (s) { return s.key === key && s.kind === 'race'; })) links.push(['🏆 Standings', base + '/STD/ChampionshipStandings.pdf']);
  return links;
}

// ---- Page --------------------------------------------------------------------------
function renderPage() {
  var gp = SBK_GP, year = SBK_YEAR, info = roundData('EVENT_SBK_INFO');
  var sess = roundData('SESSION_INFO_DATA');
  window.CURRENT_EVENT_SHORT = gp.code;
  var cc = ISO3_TO_2[(gp.country || info.country || '').toUpperCase()];
  var flag = cc ? '<img src="https://flagcdn.com/w20/' + cc + '.png" srcset="https://flagcdn.com/w40/' + cc + '.png 2x" class="flag-img" alt="">' : '';
  var r1 = results('race1').find(function (r) { return r.pos === 1; });
  var len = info.lengthKm;
  var dist = len && r1 && r1.laps ? (r1.laps * len).toFixed(1) + ' km · ' + r1.laps + ' laps' : '–';
  var days = (info.start && info.end) ? new Date(info.start + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'UTC' }) + '–' +
    new Date(info.end + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : (gp.date || '');
  shareRaceData();

  var main = document.getElementById('event-main');
  main.innerHTML =
    '<div class="hero-card">' +
      eventNavHtml(SBK_ROUNDS.map(function (r) { return { round: r.code, name: r.name, text: 'R' + String(r.round).padStart(2, '0') + ' · ' + r.name }; }), gp.code,
        function (r) { return 'event_sbk.html?year=' + year + '&round=' + r.round; }) +
      '<div class="hero-top"><div>' +
        '<span class="cat-badge">WORLDSBK</span><span class="round-badge">R' + String(gp.round).padStart(2, '0') + ' &middot; ' + year + '</span>' +
        '<h1 class="event-title">' + esc(info.name || gp.name) + '</h1>' +
        '<div class="event-meta"><span class="meta-item">' + flag + ' ' + esc(info.circuit || gp.circuit || '') + '</span>' +
        '<span class="meta-item">📅 ' + esc(days) + '</span>' +
        (window.EVENT_ROUND_UPDATED ? '<span class="meta-item meta-updated">Updated <b>' + esc(window.EVENT_ROUND_UPDATED) + '</b></span>' : '') + '</div>' +
      '</div></div>' +
      '<div class="event-details-grid">' +
        '<div class="detail-item"><span class="detail-label">Circuit Length</span><span class="detail-val">' + (len ? len.toFixed(3) + ' km' : '–') + '</span></div>' +
        '<div class="detail-item"><span class="detail-label">Race 1 Distance</span><span class="detail-val">' + dist + '</span></div>' +
        '<div class="detail-item"><span class="detail-label">Sessions</span><span class="detail-val">FP1-3 &middot; Superpole &middot; Warm Up &middot; 3 races</span></div>' +
        '<div class="detail-item"><span class="detail-label">Category</span><span class="detail-val">FIM Superbike World Championship</span></div>' +
      '</div>' +
    '</div>' +
    '<div class="pdf-bar" id="pdf-bar"></div>' +
    '<div class="grid-wrapper-event"><div class="grid-event-col">' + SBK_SESSIONS.map(columnHtml).join('') + pointsColumnHtml() + '</div></div>' +
    '<div id="race-insights"></div>' +
    practiceSectionHtml('fp1', 'FP1 - Free Practice 1') +
    practiceSectionHtml('fp2', 'FP2 - Free Practice 2') +
    practiceSectionHtml('fp3', 'FP3 - Free Practice 3') +
    practiceSectionHtml('sp', 'SUPERPOLE') +
    Object.keys(RACE_SESSIONS).map(raceSectionHtml).join('');

  setEventPdfs({ year: year, short: gp.code, cls: 'SBK', links: officialPdfs });
  renderAllPracticeAnalysisSections(gp.code);
  eachRace(renderRaceSession);
  if (typeof updateFavoriteHints === 'function') updateFavoriteHints(gp.code);
}

function noData(msg) {
  document.getElementById('event-main').innerHTML = '<p style="text-align:center;padding:40px;color:var(--text-sub)">' + esc(msg) + '</p>';
}

async function initSbkEventPage() {
  var params = new URLSearchParams(location.search);
  var year = params.get('year') || await siteSeasonYear('sbk');
  SBK_YEAR = year;
  var cal = await loadSeasonCalendar(year);
  SBK_ROUNDS = ((cal && cal.series && cal.series.sbk) || []).filter(function (r) { return r.code; });
  if (!SBK_ROUNDS.length) return noData('No WorldSBK calendar available for ' + year + '.');
  var want = String(params.get('round') || '').toUpperCase();
  var gp = SBK_ROUNDS.find(function (r) { return r.code === want || ('R' + r.round) === want || String(r.round) === want; });
  if (!gp) {
    var idx = await loadRoundIndex('sbk', year);
    var withData = new Set((idx && idx.withResults) || []);
    SBK_ROUNDS.forEach(function (r) { if (withData.has(r.code)) gp = r; });
    gp = gp || SBK_ROUNDS[0];
  }
  SBK_GP = gp;
  if (params.get('round') !== gp.code || params.get('year') !== String(year)) {
    params.set('year', year); params.set('round', gp.code);
    history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash);
  }
  await loadEventRoundData('sbk', year, gp.code);
  watchEventRound('sbk', year, gp.code, gp.date, initSbkEventPage);
  await applySeasonRiderStyles(RIDER_STYLES, 'sbk', year);
  var name = (roundData('EVENT_SBK_INFO').name) || gp.name;
  document.title = year + ' WorldSBK R' + String(gp.round).padStart(2, '0') + ' · ' + name + ' · Overrevving';
  if (window.SEO) SEO.update({
    title: 'WorldSBK ' + name + ' ' + year + ': results & analysis · Overrevving',
    description: 'WorldSBK ' + name + ' ' + year + ' at ' + (gp.circuit || '') + ': results, lap charts, sectors, race pace, stints and top speed of every session.',
    event: { name: 'WorldSBK ' + name + ' ' + year, circuit: gp.circuit, location: gp.circuit, country: gp.country || '', dateText: gp.date, superEvent: 'FIM Superbike World Championship ' + year },
    breadcrumb: [['Overrevving', ''], ['WorldSBK', 'category.html?cat=sbk'], [name, null]]
  });
  renderPage();
}

document.addEventListener('DOMContentLoaded', initSbkEventPage);
