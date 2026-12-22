// WorldSBK event page (event_sbk.html).
// Data: data/rounds/<year>/sbk/<ROUND>.json, written by
// .github/scripts/update_sbk_events.py from the official WorldSBK API and the
// "Chronological Analysis" PDF of every session, loaded by js/event_round_data.js.
// Practice and Superpole analysis reuse js/fp1_analysis.js (same charts as the
// MotoGP / Moto2 / Moto3 pages); the races (Race 1, Superpole Race, Race 2) have
// lap chart, gap to leader, lap times, best sectors and top speed.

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
  { key: 'race1', label: 'RACE 1', title: 'Race 1', kind: 'race', p: 'r1' },
  { key: 'spr', label: 'SUPERPOLE RACE', title: 'Superpole Race', kind: 'race', p: 'spr' },
  { key: 'race2', label: 'RACE 2', title: 'Race 2', kind: 'race', p: 'r2' }
];
var SBK_RACES = SBK_SESSIONS.filter(function (s) { return s.kind === 'race'; });
var ISO3_TO_2 = { AUS: 'au', PRT: 'pt', NLD: 'nl', HUN: 'hu', CZE: 'cz', ESP: 'es', ITA: 'it', GBR: 'gb', FRA: 'fr',
  IDN: 'id', ARG: 'ar', DEU: 'de', GER: 'de', USA: 'us', JPN: 'jp', THA: 'th', QAT: 'qa', BEL: 'be', AUT: 'at', SVK: 'sk', POL: 'pl', TUR: 'tr', SMR: 'sm' };

var SBK_GP = null;            // current round (calendar entry)
var SBK_YEAR = null;
var SBK_ROUNDS = [];
var SBK_RACE_STATE = {};      // per race: { charts: [], speedMode, speedInst }
var SBK_INSIGHT = null;       // race shown in the key numbers bar

// ---- Helpers -----------------------------------------------------------------
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function lapStr(sec) {
  if (sec == null || !isFinite(sec)) return '–';
  var m = Math.floor(sec / 60), s = (sec - m * 60).toFixed(3);
  return (m ? m + "'" + (s.length < 6 ? '0' : '') : '') + s;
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
  SBK_RACES.forEach(function (r) { renderRaceSection(r); });
}
// Riders shown in the race charts: favourites in the race, else the top 3.
function chartRiders(key, pool) {
  var favs = pool.filter(isRiderFavorite);
  if (favs.length) return favs;
  var out = [];
  results(key).forEach(function (r) {
    var m = pool.find(function (k) { return normKey(k) === normKey(r.rider); });
    if (m && out.length < 3 && out.indexOf(m) < 0) out.push(m);
  });
  return out.length ? out : pool.slice(0, 3);
}

// ---- Practice / Superpole analysis (js/fp1_analysis.js) ----------------------
// fp1 and fp2 controllers already exist there; FP3 and Superpole are added here.
PRACTICE_ANALYSIS_CONTROLLERS.fp3 = createPracticeAnalysisController({
  prefix: 'fp3', capPrefix: 'Fp3', stintsGlobal: 'EVENT_FP3_STINTS_DATA', sectorsGlobal: 'EVENT_FP3_SECTORS_DATA',
  weatherKey: 'fp3', staticKey: 'fp3', degStripId: 'fp3-deg-stats-strip',
  titleWithTyres: '⏱ FP3 - Free Practice 3 Analysis & Tyre Strategy',
  titleNoTyres: '⏱ FP3 - Free Practice 3 Analysis & Stints Strategy',
  minStorageKey: 'overrevving_fp3_analysis_minimized', heatmapStorageKey: 'overrevving_fp3_heatmap_mode'
});
PRACTICE_ANALYSIS_CONTROLLERS.sp = createPracticeAnalysisController({
  prefix: 'sp', capPrefix: 'Sp', stintsGlobal: 'EVENT_SP_STINTS_DATA', sectorsGlobal: 'EVENT_SP_SECTORS_DATA',
  weatherKey: 'sp', staticKey: 'sp', degStripId: 'sp-deg-stats-strip',
  titleWithTyres: '⏱ SUPERPOLE - Runs Analysis & Tyre Strategy',
  titleNoTyres: '⏱ SUPERPOLE - Runs Analysis',
  minStorageKey: 'overrevving_sp_analysis_minimized', heatmapStorageKey: 'overrevving_sp_heatmap_mode'
});
['Fp3', 'Sp'].forEach(function (cap) {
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
window.renderAllPracticeAnalysisSections = function (cur) {
  cur = cur || window.CURRENT_EVENT_SHORT;
  ['fp1', 'fp2', 'fp3', 'sp'].forEach(function (k) { PRACTICE_ANALYSIS_CONTROLLERS[k].renderSection(cur); });
};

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
function raceSectionHtml(r) {
  var p = r.p;
  return '<div class="sector-section" id="' + p + '-race-section" style="display: none;">' +
    '<div class="sector-header"><div><div class="sector-title"><span>&#x1F4CA; ' + r.label + ' - Progression, Gap to Leader, Lap Times &amp; Sectors</span></div>' +
    '<div class="sector-subtitle">Comparing favorite riders (&#x2605;) &middot; Lap Chart, Gap to Leader, Lap Times &amp; Best Sectors &middot; Positions from the official crossing times</div></div>' +
    '<button class="win-btn" onclick="toggleSbkRace(\'' + p + '\')" title="Minimize / Expand"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg" id="' + p + '-race-min-icon"><path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>' +
    '<div class="progression-grid-unified sbk-race-grid">' +
      '<div class="sector-card"><div class="sector-card-title"><span>Position Progression (Lap Chart)</span></div><div class="progression-canvas-container"><canvas id="chart-' + p + '-lapchart"></canvas></div></div>' +
      '<div class="sector-card"><div class="sector-card-title"><span>Gap to Leader</span><span class="sector-card-badge">Seconds &middot; End of Each Lap</span></div><div class="progression-canvas-container"><canvas id="chart-' + p + '-gap"></canvas></div></div>' +
      '<div class="sector-card"><div class="sector-card-title"><span>Lap Times</span><span class="sector-card-badge">Excludes Lap 1 &amp; Pit Laps</span></div><div class="progression-canvas-container"><canvas id="chart-' + p + '-laps"></canvas></div></div>' +
      '<div class="sector-card"><div class="sector-card-title"><span>Best Sectors &amp; Ideal Lap</span><span class="sector-card-badge">Best of Each Sector &middot; All Laps</span></div><div class="sbk-sector-table" id="' + p + '-sectors"></div></div>' +
    '</div>' +
    '<div class="speed-block" id="' + p + '-speed"></div>' +
    '</div>';
}

window.toggleSbkRace = function (p) {
  var s = document.getElementById(p + '-race-section');
  if (!s) return;
  var min = s.classList.toggle('minimized');
  try { localStorage.setItem('overrevving_sbk_' + p + '_minimized', min ? '1' : '0'); } catch (e) { /* ignore */ }
  var icon = document.getElementById(p + '-race-min-icon');
  if (icon) icon.innerHTML = min ? '<rect x="2" y="2" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.6" fill="none"/>' : '<path d="M2 6H10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
  if (!min) renderRaceSection(SBK_RACES.find(function (r) { return r.p === p; }));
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
  var ds = { label: formatName(name), data: data, borderColor: st.color, backgroundColor: st.color + '15', borderWidth: 3,
    tension: 0, pointRadius: 3, pointHoverRadius: 6, fill: false, spanGaps: false };
  if (st.borderDash) ds.borderDash = st.borderDash;
  return ds;
}

function renderRaceSection(r) {
  if (!r) return;
  var p = r.p, el = document.getElementById(p + '-race-section');
  if (!el) return;
  var chart = roundData('EVENT_RACE_CHART_DATA')[r.key];
  var laps = roundData('EVENT_RACE_LAPS_DATA')[r.key];
  var st = SBK_RACE_STATE[p] || (SBK_RACE_STATE[p] = { charts: [], speedMode: 'favs', speedInst: null });
  st.charts.forEach(function (c) { try { c.destroy(); } catch (e) { /* ignore */ } });
  st.charts = [];
  if (!chart || !laps || !Object.keys(laps).length) { el.style.display = 'none'; return; }
  el.style.display = 'block';
  if (localStorage.getItem('overrevving_sbk_' + p + '_minimized') === '1' && !el.classList.contains('minimized')) { toggleSbkRace(p); return; }
  if (el.classList.contains('minimized')) return;
  if (typeof updateFavoriteHints === 'function') updateFavoriteHints(SBK_GP.code);
  var pool = Object.keys(laps);
  var riders = chartRiders(r.key, pool);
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
  st.charts.push(new Chart(document.getElementById('chart-' + p + '-lapchart').getContext('2d'), {
    type: 'line', data: { labels: labels, datasets: posSets }, plugins: [watermarkPlugin],
    options: baseLineOptions({
      reverse: true, min: 1 - pad, max: maxPos + pad,
      afterBuildTicks: function (axis) { var t = []; for (var k = 1; k <= maxPos; k++) t.push({ value: k }); axis.ticks = t; },
      ticks: { autoSkip: false, color: '#999', font: { family: 'Inter', size: 11, weight: '600' }, callback: function (v) { return 'P' + v; } }
    }, function (c) { return c.parsed.y == null ? ' ' + c.dataset.label + ': OUT' : ' ' + c.dataset.label + ': P' + c.parsed.y; })
  }));

  // 2. Gap to leader
  var gapSets = riders.map(function (n, i) { return lineDataset(n, i, (chart.gaps[n] || []).slice(0, total)); });
  st.charts.push(new Chart(document.getElementById('chart-' + p + '-gap').getContext('2d'), {
    type: 'line', data: { labels: labels, datasets: gapSets }, plugins: [watermarkPlugin],
    options: baseLineOptions({ reverse: true, beginAtZero: true,
      ticks: { color: '#999', font: { family: 'Inter', size: 11, weight: '600' }, callback: function (v) { return '+' + Number(v).toFixed(1) + 's'; } }
    }, function (c) { return ' ' + c.dataset.label + ': ' + (c.parsed.y === 0 ? 'Leader' : '+' + c.parsed.y.toFixed(3) + 's'); })
  }));

  // 3. Lap times (no lap 1, no pit laps, nothing slower than 107% of the rider's median)
  var lapSets = riders.map(function (n, i) {
    var rows = laps[n] || [];
    var secs = rows.filter(function (l) { return l.lap > 1 && !l.pit; }).map(function (l) { return l.sec; }).sort(function (a, b) { return a - b; });
    var med = secs.length ? secs[secs.length >> 1] : 0;
    var d = labels.map(function (_, k) {
      var l = rows.find(function (x) { return x.lap === k + 1; });
      return l && l.lap > 1 && !l.pit && l.sec <= med * 1.07 ? l.sec : null;
    });
    return lineDataset(n, i, d);
  });
  st.charts.push(new Chart(document.getElementById('chart-' + p + '-laps').getContext('2d'), {
    type: 'line', data: { labels: labels, datasets: lapSets }, plugins: [watermarkPlugin],
    options: baseLineOptions({ ticks: { color: '#999', font: { family: 'Inter', size: 11, weight: '600' }, callback: function (v) { return lapStr(v); } } },
      function (c) { return c.parsed.y == null ? '' : ' ' + c.dataset.label + ': ' + lapStr(c.parsed.y); })
  }));

  // 4. Best sectors and ideal lap
  var rowsHtml = '', best = [Infinity, Infinity, Infinity, Infinity];
  var secRows = riders.map(function (n) {
    var bs = [Infinity, Infinity, Infinity, Infinity], bl = Infinity;
    (laps[n] || []).forEach(function (l) {
      ['t1', 't2', 't3', 't4'].forEach(function (t, k) { if (l[t] > 0 && l.lap > 1 && !l.pit && l[t] < bs[k]) bs[k] = l[t]; });
      if (!l.cancelled && l.sec < bl) bl = l.sec;
    });
    return { n: n, bs: bs, bl: bl };
  });
  Object.keys(laps).forEach(function (n) {
    (laps[n] || []).forEach(function (l) {
      ['t1', 't2', 't3', 't4'].forEach(function (t, k) { if (l[t] > 0 && l.lap > 1 && !l.pit && l[t] < best[k]) best[k] = l[t]; });
    });
  });
  secRows.forEach(function (x, i) {
    var ideal = x.bs.every(isFinite) ? x.bs.reduce(function (a, b) { return a + b; }, 0) : null;
    var st2 = riderStyle(x.n, i);
    rowsHtml += '<tr><td><span class="sbk-dot" style="background:' + st2.color + '"></span>' + esc(formatName(x.n)) + '</td>' +
      x.bs.map(function (v, k) { return '<td class="r' + (v === best[k] ? ' best' : '') + '">' + (isFinite(v) ? v.toFixed(3) : '–') + '</td>'; }).join('') +
      '<td class="r">' + lapStr(isFinite(x.bl) ? x.bl : null) + '</td><td class="r"><b>' + lapStr(ideal) + '</b></td></tr>';
  });
  document.getElementById(p + '-sectors').innerHTML = '<div class="ins-scroll"><table class="data-table ins-table"><thead><tr><th>Rider</th><th class="r">T1</th><th class="r">T2</th><th class="r">T3</th><th class="r">T4</th><th class="r">Best lap</th><th class="r" title="Sum of the rider\'s best four sectors">Ideal</th></tr></thead><tbody>' +
    rowsHtml + '</tbody></table></div><div class="sbk-note">Purple = best of the race in that sector (laps after the start, no pit laps).</div>';

  // 5. Top speed (shared chart of js/fp1_analysis.js), lap 1 left out
  var host = document.getElementById(p + '-speed');
  var all = Object.keys(laps).map(function (n) {
    return { n: n, st: speedRangeStats([(laps[n] || []).filter(function (l) { return l.lap !== 1; })]) };
  }).filter(function (x) { return x.st; });
  if (!all.length) { host.innerHTML = ''; return; }
  if (!document.getElementById(p + '-speed-container')) {
    host.innerHTML = speedRangeBlockHtml(p, st.speedMode, 'sbkSpeedMode_' + p, 'Min &ndash; Max Range &middot; Avg on Top 5 Laps &middot; Excludes Lap 1',
      'Lap 1 (standing start) and readings under 85% of the rider\'s best (crashes, slow laps) are left out');
  }
  st.speedInst = speedRangeDraw(p, st.speedInst, all, st.speedMode, riders);
}
SBK_RACES.forEach(function (r) {
  window['sbkSpeedMode_' + r.p] = function (m) {
    var st = SBK_RACE_STATE[r.p];
    if (!st) return;
    st.speedMode = m;
    speedRangeSetActive(r.p, m);
    renderRaceSection(r);
  };
});

// ---- Key numbers of the races --------------------------------------------------
function insightsHtml() {
  var stats = roundData('EVENT_STATS_DATA');
  var avail = SBK_RACES.filter(function (r) { return stats[r.key] && stats[r.key].kpi && stats[r.key].kpi.winner; });
  if (!avail.length) return '';
  if (!SBK_INSIGHT || !avail.some(function (r) { return r.key === SBK_INSIGHT; })) SBK_INSIGHT = avail[avail.length - 1].key;
  var cur = SBK_RACES.find(function (r) { return r.key === SBK_INSIGHT; });
  var k = stats[SBK_INSIGHT].kpi;
  var items = [];
  if (k.winner) items.push(['Winner', formatName(k.winner), k.margin != null ? 'by ' + k.margin.toFixed(3) + 's' : '']);
  if (k.fastestLap) items.push(['Fastest lap', lapStr(k.fastestLap.sec), formatName(k.fastestLap.rider) + ' · lap ' + k.fastestLap.lap]);
  if (k.topSpeed) items.push(['Top speed', k.topSpeed.kmh.toFixed(1) + ' km/h', formatName(k.topSpeed.rider) + ' · lap ' + k.topSpeed.lap]);
  if (k.mostGained) items.push(['Most places gained', '+' + k.mostGained.gained, formatName(k.mostGained.rider) + ' · P' + k.mostGained.grid + ' → P' + k.mostGained.pos]);
  if (k.laps) items.push(['Laps', k.laps, k.finishers + ' of ' + k.starters + ' finished']);
  var toggle = avail.length > 1 ? '<div class="fp1-toggle-group">' + avail.map(function (r) {
    return '<button type="button" class="fp1-toggle-btn' + (r.key === SBK_INSIGHT ? ' active' : '') + '" onclick="setSbkInsight(\'' + r.key + '\')">' + esc(r.title) + '</button>';
  }).join('') + '</div>' : '';
  return '<div class="ins-kpi-bar" id="insights-section"><div class="ins-kpi-head"><span class="ins-kpi-title">&#x1F3C1; ' + esc(cur.title) + ' &middot; key numbers</span>' + toggle + '</div>' +
    '<div class="kpis ins-kpis">' + items.map(function (x) {
      return '<div class="kpi"><div class="kpi-label">' + esc(x[0]) + '</div><div class="kpi-value" title="' + esc(x[1]) + '">' + esc(x[1]) + '</div><div class="kpi-sub">' + esc(x[2]) + '</div></div>';
    }).join('') + '</div></div>';
}
window.setSbkInsight = function (key) {
  SBK_INSIGHT = key;
  document.getElementById('race-insights').innerHTML = insightsHtml();
};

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
      posCell(r.pos || i + 1, r.pos ? null : 'NC') + '<td><div class="rider-name">' + esc(formatName(r.rider)) + '</div></td>' +
      '<td class="laps-cell">' + (r.laps != null ? r.laps : '-') + '</td><td class="time-cell">' + esc(r.time || '-') + '</td><td class="gap-cell">' + gap + '</td></tr>';
  }).join('');
}
function raceRows(key) {
  var items = results(key);
  if (!items.length) return '<tr><td colspan="5" style="text-align:center; padding: 24px; color: var(--text-sub);">No race data available yet.</td></tr>';
  var st = roundData('EVENT_STATS_DATA')[key];
  var grid = {};
  Object.keys((st && st.grid) || {}).forEach(function (n) { grid[normKey(n)] = st.grid[n]; });
  return items.map(function (r) {
    var dnf = r.pos ? null : (r.status && /^(DNS|DSQ|EXC)/i.test(r.status) ? r.status.toUpperCase().slice(0, 3) : 'DNF');
    var g = grid[normKey(r.rider)], gain = '<td class="gain-cell"></td>';
    if (!dnf && g) {
      var d = g - r.pos;
      gain = d > 0 ? '<td class="gain-cell ins-up" title="Grid P' + g + '">▲' + d + '</td>' : d < 0 ? '<td class="gain-cell ins-down" title="Grid P' + g + '">▼' + (-d) + '</td>' : '<td class="gain-cell muted" title="Grid P' + g + '">=</td>';
    }
    return '<tr class="' + (isRiderFavorite(r.rider) ? 'favorite' : '') + '" data-rider-name="' + esc(r.rider) + '">' + favCell(r.rider) +
      posCell(r.pos, dnf) + '<td><div class="rider-name">' + esc(formatName(r.rider)) + '</div></td>' + gain +
      '<td class="pts-scored" style="' + (dnf ? 'color: #666;' : '') + '">' + (dnf ? '-' : (r.pts != null ? r.pts : 0)) + '</td></tr>';
  }).join('');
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
    '<colgroup><col style="width: 22px;"><col style="width: 24px;"><col style="width: 180px;"><col style="width: 34px;"><col style="width: 65px;"></colgroup>' +
    '<thead><tr><th class="star-col"></th><th style="text-align:center">#</th><th>Rider</th><th style="text-align:center" title="Places gained (▲) or lost (▼) from the grid">±</th><th style="text-align:right">Pts</th></tr></thead>' +
    '<tbody>' + raceRows(s.key) + '</tbody></table></div>';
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
  var pdfBase = 'https://resources.worldsbk.com/files/results/' + year + '/' + gp.code + '/SBK/';
  var pdfLinks = SBK_RACES.filter(function (r) { return sess[r.key] && sess[r.key].sid; }).map(function (r) {
    var b = pdfBase + sess[r.key].sid;
    return '<a href="' + b + '/CLA/Results.pdf" target="_blank" rel="noopener" class="pdf-btn">📊 ' + r.title + ' Results</a>' +
      '<a href="' + b + '/LAP/' + (sess[r.key].pdf || 'ChronologicalAnalysis.pdf') + '" target="_blank" rel="noopener" class="pdf-btn">⏱️ ' + r.title + ' Analysis</a>';
  }).join('');
  var last = SBK_RACES.slice().reverse().find(function (r) { return sess[r.key] && sess[r.key].sid && sess[r.key].status === 'FINISHED'; });
  if (last) pdfLinks += '<a href="' + pdfBase + sess[last.key].sid + '/STD/ChampionshipStandings.pdf" target="_blank" rel="noopener" class="pdf-btn">🏆 Standings</a>';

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
        '<div class="detail-item"><span class="detail-label">Sessions</span><span class="detail-val">FP1-3 &middot; Superpole &middot; 3 races</span></div>' +
        '<div class="detail-item"><span class="detail-label">Category</span><span class="detail-val">FIM Superbike World Championship</span></div>' +
      '</div>' +
    '</div>' +
    (pdfLinks ? '<div class="pdf-bar"><div class="pdf-title">📄 Official WorldSBK PDF Documents:</div><div class="pdf-links">' + pdfLinks + '</div></div>' : '') +
    '<div class="grid-wrapper-event"><div class="grid-event-col">' + SBK_SESSIONS.map(columnHtml).join('') + '</div></div>' +
    '<div id="race-insights">' + insightsHtml() + '</div>' +
    practiceSectionHtml('fp1', 'FP1 - Free Practice 1') +
    practiceSectionHtml('fp2', 'FP2 - Free Practice 2') +
    practiceSectionHtml('fp3', 'FP3 - Free Practice 3') +
    practiceSectionHtml('sp', 'SUPERPOLE') +
    SBK_RACES.map(raceSectionHtml).join('');

  renderAllPracticeAnalysisSections(gp.code);
  SBK_RACES.forEach(renderRaceSection);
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
