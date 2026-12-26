// Event page of MXGP, MX2 and Supercross 450, 250 East and 250 West (event_mx.html?cat=...).
// Data: data/rounds/<year>/<cat>/<CODE>.json, loaded by js/event_round_data.js: classifications from
// .github/scripts/update_offroad.py, every lap from update_offroad_events.py (EVENT_TIMING_DATA), numbers
// from build_round_files.js --offroad. The rest of the page is the one of the other motorcycle classes
// (js/event_page.js, js/race_charts.js, js/race_laptimes.js, js/event_stats.js).
// Only here: the practice charts (no tyres and no top speed to show, so js/fp1_analysis.js is not loaded),
// "Start & Comeback" (gate pick, first crossing, holeshot, laps led) and the points of the Grand Prix.

const IS_MX = EVENT_CLASS.id.startsWith('mx');
// key = session in the round file and tab; race = name in RACE_SESSIONS
const MX_PAGE_SESSIONS = IS_MX ? [
  { key: 'fp', label: 'Free Practice', tab: 'Practice' }, { key: 'tp', label: 'Time Practice', tab: 'Time Practice' },
  { key: 'qr', label: 'Qualifying Race', race: 'QR' }, { key: 'wup', label: 'Warm Up' },
  { key: 'race1', label: 'Race 1', race: 'R1' }, { key: 'race2', label: 'Race 2', race: 'R2', extra: 'points' }
] : [
  { key: 'fp', label: 'Free Practice', tab: 'Practice', optional: true }, { key: 'q', label: 'Qualifying' },
  { key: 'heat1', label: 'Heat 1', race: 'H1' }, { key: 'heat2', label: 'Heat 2', race: 'H2' },
  { key: 'lcq', label: 'Last Chance Qualifier', tab: 'LCQ', race: 'LCQ' },
  { key: 'main1', label: 'Race 1', race: 'M1', triple: true }, { key: 'main2', label: 'Race 2', race: 'M2', triple: true },
  { key: 'main3', label: 'Race 3', race: 'M3', triple: true }, { key: 'race', label: 'Main Event', race: 'MAIN' }
];
const sessionOf = key => MX_PAGE_SESSIONS.find(s => s.key === key);
const PRACTICE = MX_PAGE_SESSIONS.filter(s => !s.race);
// Read also by js/event_page.js, js/race_charts.js and js/event_stats.js
const RACE_SESSIONS = {}, RACE_RESULTS = {};
MX_PAGE_SESSIONS.filter(s => s.race).forEach(s => {
  RACE_SESSIONS[s.race] = { p: s.key, key: s.key, name: s.label, sectors: s.key + '-sector-section', sectorCanvas: `chart-${s.key}-sector-`,
    minKey: `overrevving_mx_${s.key}_minimized` };
  RACE_RESULTS[s.race] = [];
});
// Tabs of js/session_tabs.js
window.EVENT_SESSION_TABS = MX_PAGE_SESSIONS.map(s => ({ id: s.key, label: s.tab || s.label, cards: [s.key, s.extra].filter(Boolean),
  sections: [s.key + (s.race ? '-progression-section' : '-analysis-section')], race: Boolean(s.race) }));
window.EVENT_TAB_NAMES = Object.fromEntries(PRACTICE.map(s => [s.key, s.label]));

const COUNTRY_CODES = { Argentina: 'ar', Australia: 'au', Belgium: 'be', China: 'cn', 'Czech Republic': 'cz', Finland: 'fi', France: 'fr', Germany: 'de',
  Indonesia: 'id', Italy: 'it', Latvia: 'lv', Netherlands: 'nl', Portugal: 'pt', 'South Africa': 'za', Spain: 'es', Sweden: 'se', Switzerland: 'ch',
  Turkiye: 'tr', 'United Kingdom': 'gb', 'United States': 'us' };
let GP = null, GP_FORMAT = '', ROUNDS = [];

function roundData(name) {
  return (window[name] && GP && window[name][GP.code]) || {};
}
const timingOf = key => roundData('EVENT_TIMING_DATA')[key] || null;
const rowsOf = key => roundData('STATIC_EVENT_DATA')[key] || [];
const clockTime = sec => { const m = Math.floor(sec / 60); return m + ':' + (sec - m * 60).toFixed(3).padStart(6, '0'); };

// ---- Riders in the charts ----
function getFp1RiderStyle(name, i) {
  return RIDER_STYLES[name] || { color: LINE_COLORS[(i || 0) % LINE_COLORS.length] };
}
// The subtitle of each section says who is in its charts
function updateFavoriteHints() {
  MX_PAGE_SESSIONS.forEach(s => {
    const el = document.querySelector(`#${s.key}${s.race ? '-progression-section' : '-analysis-section'} .sector-subtitle`);
    if (!el) return;
    const names = rowsOf(s.key).map(r => r.rider);
    const who = racePickMode(names) === 'favs' ? 'Comparing favorite riders (★)'
      : names.some(isRiderFavorite) ? 'Comparing the top 5' : 'No favorite riders yet: showing the top 5 · tap ★ next to a name to pick yours';
    el.textContent = who + ' · ' + el.dataset.what;
  });
}

// ---- Laps in the form of the shared charts ----
// Supercross tracks have 6-9 splits: joined into four sectors of about the same length ("cuts")
function fourSectors(splits, cuts) {
  const ends = [0, ...(cuts || [1, 2, 3].filter(i => i < splits.length)), splits.length], out = {};
  for (let i = 0; i < ends.length - 1; i++) {
    const part = splits.slice(ends[i], ends[i + 1]);
    if (part.every(v => v > 0)) out['t' + (i + 1)] = Math.round(part.reduce((a, b) => a + b, 0) * 1000) / 1000;
  }
  return out;
}
const LAPS_CACHE = {};
function raceLaps(sessionKey) {
  return LAPS_CACHE[sessionKey] || null;
}
function shareRaceData() {
  window.EVENT_LAP_CHARTS_DATA = {};
  MX_PAGE_SESSIONS.filter(s => s.race).forEach(s => {
    const t = timingOf(s.key), chart = { totalLaps: 0, riders: {}, gaps: {} }, laps = {};
    Object.entries((t && t.riders) || {}).forEach(([name, r]) => {
      laps[name] = r.laps.map((l, i) => ({ lap: i + 1, sec: l[0], time: clockTime(l[0]), ...fourSectors(l.slice(3), t.cuts) }));
      chart.riders[name] = r.laps.map(l => l[1]);
      chart.gaps[name] = r.laps.map(l => l[2]);
      chart.totalLaps = Math.max(chart.totalLaps, r.laps.length);
    });
    LAPS_CACHE[s.race] = chart.totalLaps ? laps : null;
    EVENT_LAP_CHARTS_DATA[s.race] = chart.totalLaps ? { [GP.code]: chart } : {};
    RACE_RESULTS[s.race] = raceResults(s);
  });
}

// ---- Classifications ----
function raceResults(s) {
  const riders = (timingOf(s.key) || {}).riders || {};
  return rowsOf(s.key).map(r => {
    const t = riders[r.rider] || {}, off = r.status !== 'Classified';
    return { ...r, pos: r.pos || 'NC', out: off ? r.status : 'DNF', laps: t.n || r.laps || undefined, time: t.total ? clockTime(t.total) : r.time,
      gapText: /^\+/.test(r.time || '') ? '+' + r.time.slice(1).replace(/^0(?=\d)/, '') : r.time };
  });
}
function gridMapOf(key) {
  const st = roundData('EVENT_STATS_DATA')[key];
  return buildGridPosMap(((st && st.riders) || []).filter(r => r.grid).map(r => ({ rider: r.rider, pos: r.grid })));
}
// Where a rider of a heat or of the LCQ goes next
function nextRace(name) {
  const inMain = rowsOf('main1').concat(rowsOf('race')).some(r => r.rider === name);
  return key => inMain && !(key.startsWith('heat') && rowsOf('lcq').some(r => r.rider === name)) ? 'Main' : key !== 'lcq' && rowsOf('lcq').some(r => r.rider === name) ? 'LCQ' : '–';
}
Object.assign(TH, {
  next: '<th style="text-align:right" title="Next race of the rider: main event or Last Chance Qualifier">To</th>',
  m1: '<th style="text-align:right" title="Finish in Race 1">R1</th>', m2: '<th style="text-align:right" title="Finish in Race 2">R2</th>',
  m3: '<th style="text-align:right" title="Finish in Race 3">R3</th>', gain: TH.gain.replace('from the grid', 'from the gate pick')
});
Object.assign(RESULT_TABLES, {
  heat: { ...RESULT_TABLES.race, head: RESULT_TABLES.race.head.map(h => h === 'pts' ? 'next' : h) },
  grandPrix: { cols: [22, 24, 'auto', 42, 42, 48], head: ['star', 'pos', 'rider', 'r1', 'r2', 'pts'] },
  triple: { cols: [22, 24, 'auto', 38, 38, 38, 44], head: ['star', 'pos', 'rider', 'm1', 'm2', 'm3', 'pts'] }
});
const isTriple = () => GP_FORMAT === 'Triple Crown';
function tripleRows() {
  return rowsOf('race').map(r => {
    const places = String(r.time || '').split('-');
    return resultRow(r.rider, r.pos ? posSpan(r.pos) : `<span class="pos-dnf">${r.status}</span>`,
      [0, 1, 2].map(i => `<td class="gap-cell">${places[i] || '–'}</td>`).join('') + pointsCell(r.pts || 0));
  }).join('');
}
function grandPrixRows() {
  const list = roundData('EVENT_GP_POINTS_DATA');
  return (Array.isArray(list) ? list : []).map(e => resultRow(e.rider, posSpan(e.pos),
    `<td class="gap-cell">${e.race1 ?? '–'}</td><td class="gap-cell">${e.race2 ?? '–'}</td>` + pointsCell(e.pts))).join('');
}
function sessionSub(s) {
  const rows = rowsOf(s.key), t = timingOf(s.key);
  if (!rows.length) return 'Not started yet';
  const laps = s.race && t ? Math.max(...Object.values(t.riders).map(r => r.laps.length)) : 0;
  return `${rows.length} riders${laps ? ' · ' + laps + ' laps' : ''}`;
}
function sessionCard(s) {
  if (!s.race) {
    const st = roundData('EVENT_PRACTICE_STATS_DATA')[s.key], laps = Object.fromEntries(((st && st.riders) || []).map(r => [r.rider, r.laps]));
    const rows = rowsOf(s.key).map(r => ({ ...r, pos: r.pos || 'NC', time: /^\d+\.\d+$/.test(r.time || '') ? '0:' + r.time : r.time, laps: laps[r.rider] || r.laps || '–' }));
    return resultCard(s.key, '&#x23F1;&#xFE0F; ' + s.label.toUpperCase(), sessionSub(s), 'timed', timedRows(rows, true).replace(/>0:(?=\d\d\.)/g, '>') || emptyRow(6, 'No session data available yet.'));
  }
  if (s.key === 'race' && isTriple()) return resultCard('race', '&#x1F3C6; OVERALL', 'Three races', 'triple', tripleRows());
  const heat = /^(heat|lcq)/.test(s.key);
  // Supercross 2024: some classifications are only the order
  if (s.key === 'race' && RACE_RESULTS[s.race].length && !RACE_RESULTS[s.race].some(r => r.time)) {
    return resultCard('race', '&#x1F3C1; MAIN EVENT', sessionSub(s), 'points', RACE_RESULTS[s.race].map(r => resultRow(r.rider, r.pos === 'NC' ? `<span class="pos-dnf">${r.out}</span>` : posSpan(r.pos), pointsCell(r.pts || 0))).join(''));
  }
  const rows = RACE_RESULTS[s.race].map(r => heat ? { ...r, pts: nextRace(r.rider)(s.key) } : s.triple ? { ...r, pts: '–' } : r);
  return resultCard(s.key, '&#x1F3C1; ' + s.label.toUpperCase(), sessionSub(s), heat ? 'heat' : 'race',
    raceRowsHtml(GP.code, s.race, rows, gridMapOf(s.key), () => 0) || emptyRow(7, 'No race data available yet.'));
}

// ---- Practice and qualifying ----
const PRACTICE_CHARTS = {};
function practiceSectionHtml(s) {
  const card = (id, title, badge) => `<div class="sector-card"><div class="sector-card-title"><span>${title}</span><span class="sector-card-badge">${badge}</span></div>
    <div class="progression-canvas-container"><canvas id="chart-${s.key}-${id}"></canvas></div></div>`;
  return `<div class="sector-section" id="${s.key}-analysis-section" style="display: none;">
    ${sectionHead(s.key, `&#x23F1; ${s.label} Analysis`, '', s.key + '-analysis-min-btn', s.key + '-analysis-min-icon', `togglePracticeMinimize('${s.key}')`)}
    <div class="progression-grid-unified practice-mx no-heatmap" id="${s.key}-analysis-grid">
      ${card('laps', 'Lap by Lap', 'Fast laps only')}
      ${card('density', 'Lap Times Range &amp; Density', 'Within 107% of the best')}
      ${card('peak', 'True Pace &amp; Peak', 'Best lap &middot; best 3 average')}
      ${card('loss', 'Time Lost by Sector', 'To the best of the session')}
    </div>
  </div>`;
}
function togglePracticeMinimize(key) {
  const min = document.getElementById(key + '-analysis-section').classList.toggle('minimized');
  document.getElementById(key + '-analysis-min-btn').title = min ? 'Expand' : 'Minimize';
  document.getElementById(key + '-analysis-min-icon').innerHTML = min ? '<rect x="2" y="2" width="8" height="8" rx="1" stroke="currentColor" stroke-width="1.6" fill="none"/>' : MIN_ICON;
  if (!min) renderPracticeSection(key);
}
// Same look as the race charts (js/race_charts.js)
function practiceChart(key, id, type, data, { y = {}, x = {}, tip, legend = true, plugins = [] }) {
  const name = key + id;
  if (PRACTICE_CHARTS[name]) PRACTICE_CHARTS[name].destroy();
  PRACTICE_CHARTS[name] = null;
  const canvas = document.getElementById(`chart-${key}-${id}`);
  canvas.closest('.sector-card').style.display = data ? '' : 'none';
  if (!data) return null;
  const tick = { color: '#999', font: { family: 'Inter', size: 11, weight: '600' } };
  return PRACTICE_CHARTS[name] = new Chart(canvas.getContext('2d'), {
    type, data, plugins: [watermarkPlugin, ...plugins],
    options: {
      responsive: true, maintainAspectRatio: false, animation: { duration: 300 }, interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: legend, position: 'top', labels: { color: '#ccc', font: { family: 'Inter', size: 10, weight: '700' }, boxWidth: 12, padding: 10 } },
        tooltip: { backgroundColor: '#1e1e22', titleColor: '#fff', bodyColor: '#ddd', borderColor: '#3a3a42', borderWidth: 1, padding: 10, callbacks: tip }
      },
      scales: { x: { grid: { color: 'rgba(255, 255, 255, 0.06)' }, ...x, ticks: { ...tick, ...(x.ticks || {}) } },
        y: { grid: { color: 'rgba(255, 255, 255, 0.06)' }, ...y, ticks: { ...tick, ...(y.ticks || {}) } } }
    }
  });
}
function renderPracticeSection(key) {
  const section = document.getElementById(key + '-analysis-section'), t = timingOf(key), st = roundData('EVENT_PRACTICE_STATS_DATA')[key];
  if (!section) return;
  const known = new Set(st ? st.riders.map(r => r.rider) : []);  // riders with laps and numbers
  const riders = t && st ? pickRaceRiders(Object.keys(t.riders).filter(n => known.has(n)), GP.code, key) : [];
  section.style.display = riders.length ? 'block' : 'none';
  if (!riders.length || section.classList.contains('minimized')) return;
  renderRiderPicker(section, GP.code, key);
  const numbers = Object.fromEntries(st.riders.map(r => [r.rider, r])), order = st.riders.map(r => r.rider);
  riders.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const style = (n, i) => getFp1RiderStyle(n, i), code = getRiderCode;
  // A lap quicker than the official best is a cut track or an out-lap: never shown
  const fast = (n, share) => t.riders[n].runs.map(run => run.map((l, i) => ({ lap: i + 1, time: l[0] }))
    .filter(l => numbers[n].bestLap && l.time >= numbers[n].bestLap - 0.002 && l.time <= numbers[n].bestLap * share));

  // Lap by lap: Supercross qualifying has two runs, one after the other
  const longest = [];
  riders.forEach(n => t.riders[n].runs.forEach((run, i) => { longest[i] = Math.max(longest[i] || 0, run.length); }));
  const labels = longest.flatMap((count, run) => Array.from({ length: count }, (_, i) => (longest.length > 1 ? `Q${run + 1} ` : '') + 'L' + (i + 1)));
  const lines = riders.map((n, i) => {
    const s = style(n, i), data = new Array(labels.length).fill(null);
    fast(n, 1.15).forEach((laps, run) => laps.forEach(l => { data[longest.slice(0, run).reduce((a, b) => a + b, 0) + l.lap - 1] = l.time; }));
    return { label: code(n), data, borderColor: s.color, backgroundColor: s.color + '15', borderWidth: 2.2, borderDash: s.borderDash, tension: 0, pointRadius: 3.5,
      pointHoverRadius: 6, spanGaps: true };
  });
  practiceChart(key, 'laps', 'line', lines.some(l => l.data.some(v => v)) ? { labels, datasets: lines } : null, {
    y: { ticks: { callback: v => formatLapTime(v).replace(/\d\ds?$/, '') } }, x: { ticks: { maxRotation: 0, autoSkip: true } },
    tip: { label: c => c.parsed.y == null ? '' : ` ${c.dataset.label}: ${formatLapTime(c.parsed.y)}` }
  });

  // Range and density of the fast laps
  const density = riders.map((n, i) => {
    const laps = fast(n, 1.07).flat(), times = laps.map(l => l.time), s = style(n, i);
    return laps.length && { name: n, color: s.color, borderDash: s.borderDash || [], laps, posLabel: 'P' + numbers[n].pos, fastest: Math.min(...times), slowest: Math.max(...times),
      avg: times.reduce((a, b) => a + b, 0) / times.length };
  }).filter(Boolean);
  const chart = practiceChart(key, 'density', 'bar', density.length ? { labels: density.map(r => [r.posLabel, code(r.name)]),
    datasets: [{ data: density.map(r => [r.fastest, r.slowest]), backgroundColor: density.map(r => r.color + '33'), borderWidth: 0, borderRadius: 4, barPercentage: 0.65, categoryPercentage: 0.82 }] } : null, {
    legend: false, plugins: [densityTicksPlugin],
    y: { reverse: true, min: Math.floor((Math.min(...density.map(r => r.fastest)) - 0.6) * 2) / 2, max: Math.ceil((Math.max(...density.map(r => r.slowest)) + 0.6) * 2) / 2,
      ticks: { callback: v => formatLapTime(v).replace(/\d\ds?$/, '') } },
    tip: { title: c => density[c[0].dataIndex].name, label: c => { const r = density[c.dataIndex];
      return [` Best lap: ${formatLapTime(r.fastest)}`, ` Average: ${formatLapTime(r.avg)}`, ` Fast laps: ${r.laps.length}`]; } }
  });
  if (chart) { chart.densityRidersData = density; chart.update('none'); }

  // Best lap and average of the best three, as gap to the best of the session
  const best = Math.min(...st.riders.map(r => r.bestLap || Infinity)), gap = v => v ? Math.round((v - best) * 1000) / 1000 : null;
  const colours = riders.map((n, i) => style(n, i).color);
  const bars = (label, list, alpha) => ({ label, data: list, backgroundColor: colours.map(c => c + alpha), borderColor: colours, borderWidth: 1.5, borderRadius: 4, categoryPercentage: 0.82, barPercentage: 0.9 });
  practiceChart(key, 'peak', 'bar', { labels: riders.map(code), datasets: [bars('Best lap', riders.map(n => gap(numbers[n].bestLap)), 'cc'), bars('Average of the best 3 laps', riders.map(n => gap(numbers[n].best3)), '44')] }, {
    y: { min: 0, ticks: { callback: v => '+' + v.toFixed(1) + 's' } },
    tip: { title: c => riders[c[0].dataIndex], label: c => c.parsed.y == null ? '' : ` ${c.dataset.label}: ${formatLapTime(best + c.parsed.y)} (+${c.parsed.y.toFixed(3)}s)` }
  });

  // Best sectors against the best of the session
  const withSectors = st.riders.filter(r => r.sectors), n = withSectors.length ? withSectors[0].sectors.length : 0;
  const top = Array.from({ length: n }, (_, k) => Math.min(...withSectors.map(r => r.sectors[k])));
  const shown = riders.filter(r => numbers[r].sectors);
  practiceChart(key, 'loss', 'bar', shown.length ? { labels: top.map((_, k) => st.splitNames ? st.splitNames[k] : 'T' + (k + 1)), datasets: shown.map(r => {
    const s = style(r, riders.indexOf(r));
    return { label: code(r), data: numbers[r].sectors.map((v, k) => Math.round((v - top[k]) * 1000) / 1000), backgroundColor: s.color + '99', borderColor: s.color, borderWidth: 1.5, borderRadius: 3,
      categoryPercentage: 0.82, barPercentage: 0.9 };
  }) } : null, {
    y: { min: 0, ticks: { callback: v => '+' + v.toFixed(2) + 's' } }, tip: { label: c => ` ${c.dataset.label}: +${c.parsed.y.toFixed(3)}s` }
  });
  renderIdealLapCard(GP.code, key);
}
// Called by js/event_page.js: star pressed, page drawn
function renderAllPracticeAnalysisSections() {
  if (GP) PRACTICE.forEach(s => renderPracticeSection(s.key));
}
const pickRace = window.setRacePick;
window.setRacePick = mode => { pickRace(mode); renderAllPracticeAnalysisSections(); updateFavoriteHints(); };

// ---- Start and comeback: under the lap times of every race (called by js/event_page.js) ----
function renderRaceSpeedCard(gpShort, sessionKey) {
  const { p, key } = RACE_SESSIONS[sessionKey], host = document.getElementById(p + '-speed');
  const st = roundData('EVENT_STATS_DATA')[key], t = timingOf(key);
  if (!host) return;
  const list = st && t ? st.riders.filter(r => r.start) : [];
  if (!list.length) { host.innerHTML = ''; return; }
  const name = n => { const w = n.split(' '); return w[0][0] + '. ' + w.slice(1).join(' '); };
  const place = v => v ? 'P' + v : '–';
  const move = v => v == null ? '<td class="r muted">–</td>' : `<td class="r ${v > 0 ? 'ins-up' : v < 0 ? 'ins-down' : 'muted'}">${v > 0 ? '▲' + v : v < 0 ? '▼' + -v : '='}</td>`;
  const rows = list.slice().sort((a, b) => a.start - b.start).map(r => `<tr${isRiderFavorite(r.rider) ? ' class="fav-row"' : ''}>
    <td title="${r.rider}">${name(r.rider)}${r.holeshot ? '<span class="hole-tag" title="First out of the first turn">Holeshot</span>' : ''}</td>
    <td class="r">${place(r.grid)}</td><td class="r"><b>${place(r.start)}</b></td>${IS_MX ? `<td class="r">${place(r.lap1Pos)}</td>` : ''}<td class="r">${place(r.bestPos === 99 ? null : r.bestPos)}</td>
    <td class="r">${r.pos ? 'P' + r.pos : 'DNF'}</td>${move(r.comeback)}<td class="r">${r.lapsLed || '–'}</td></tr>`).join('');
  // Who led each lap
  const total = Math.max(...Object.values(t.riders).map(r => r.laps.length)), leaders = [];
  for (let i = 0; i < total; i++) leaders.push((Object.entries(t.riders).find(([, r]) => r.laps[i] && r.laps[i][1] === 1) || [null])[0]);
  const names = [...new Set(leaders.filter(Boolean))].sort((a, b) => leaders.filter(x => x === b).length - leaders.filter(x => x === a).length);
  const colour = n => n ? getFp1RiderStyle(n, names.indexOf(n)).color : '#3a3a42', dashed = n => n && (RIDER_STYLES[n] || {}).borderDash;
  const cross = Object.values(t.riders).map(r => r.t0).filter(Boolean).sort((a, b) => a - b)[0];
  host.innerHTML = `<div class="ins-pair">
    <div class="sector-card"><div class="sector-card-title"><span>Start &amp; Comeback</span><span class="sector-card-badge" title="${IS_MX ? 'Start = order at the first crossing of the finish line' : 'Start = position at the end of lap 1'}">${IS_MX ? 'Start = first time over the line' + (cross ? ', after ' + formatLapTime(cross) : '') : 'Start = end of lap 1'}</span></div>
      <div class="ideal-scroll"><table class="data-table ins-table ideal-table"><thead><tr><th>Rider</th><th class="r" title="${IS_MX ? (key === 'qr' ? 'Place in Time Practice' : 'Place in the Qualifying Race') : 'Order of the choice of the gate'}">Gate pick</th><th class="r">Start</th>${IS_MX ? '<th class="r">Lap 1</th>' : ''}
        <th class="r" title="Best position held at the end of a lap">Best</th><th class="r">Finish</th><th class="r" title="Places gained or lost from the start to the finish">±</th><th class="r" title="Laps led at the finish line">Led</th></tr></thead><tbody>${rows}</tbody></table></div></div>
    <div class="sector-card"><div class="sector-card-title"><span>Race Leaders</span><span class="sector-card-badge">Lap by lap</span></div>
      <div class="lead-strip">${leaders.map((n, i) => `<span class="${dashed(n) ? 'dashed' : ''}" style="--c:${colour(n)}" title="Lap ${i + 1}: ${n || 'rider of the other coast'}">${total <= 24 ? i + 1 : ''}</span>`).join('')}</div>
      <table class="data-table ins-table"><thead><tr><th>Leader</th><th class="r">Laps led</th><th class="r">Share</th><th class="r">Finish</th></tr></thead><tbody>${names.map(n => {
        const led = leaders.filter(x => x === n).length, r = list.find(x => x.rider === n) || {};
        return `<tr><td><i class="lead-dot${dashed(n) ? ' dashed' : ''}" style="--c:${colour(n)}"></i>${name(n)}</td><td class="r"><b>${led}</b></td><td class="r">${Math.round(led / total * 100)}%</td><td class="r">${r.pos ? 'P' + r.pos : 'DNF'}</td></tr>`;
      }).join('')}</tbody></table></div></div>`;
}

// ---- Page ----
const roundLabel = r => 'R' + String(r.round).padStart(2, '0');
function trackLength() {   // the official average speed is the one of the best lap
  const r = ['tp', 'qr', 'race1', 'race2'].flatMap(rowsOf).find(x => x.avg_speed && x.best_lap_s);
  return r ? r.avg_speed * r.best_lap_s / 3600 : null;
}
function pageSessions() {
  const has = s => rowsOf(s.key).length > 0;
  return MX_PAGE_SESSIONS.filter(s => {
    if (s.optional) return has(s);
    if (IS_MX) return true;
    if (s.triple) return isTriple();
    if (s.key.startsWith('heat')) return isTriple() ? has(s) : has(s) || !(s.key === 'heat2' && GP_FORMAT === 'East/West Showdown');
    return true;
  });
}
function heroDetails(len) {
  const main = roundData('EVENT_STATS_DATA')[isTriple() ? 'main1' : IS_MX ? 'race1' : 'race'], laps = main && main.kpi.laps;
  if (IS_MX) return [
    ['Track Length', len ? len.toFixed(2) + ' km' : '–'], ['Race 1 Distance', len && laps ? `${(laps * len).toFixed(1)} km · ${laps} laps` : '30 min + 2 laps'],
    ['Races', 'Qualifying &middot; 2 &times; (30 min + 2 laps)'], ['Category', 'FIM Motocross World Championship']];
  const big = EVENT_CLASS.id === 'sx450', time = isTriple() ? `3 &times; (${big ? 12 : 10} min + 1 lap)` : `${big ? 20 : 15} min + 1 lap`;
  const splits = Math.max(0, ...Object.values(roundData('EVENT_TIMING_DATA')).map(t => t.splits));
  return [['Format', GP_FORMAT || 'Main Event'], [isTriple() ? 'Races' : 'Main Event', time + (laps && !isTriple() ? ` · ${laps} laps` : '')],
    ['Timed Sectors', splits || '–'], ['Category', 'AMA Supercross ' + EVENT_CLASS.className]];
}
function renderMxPage(year) {
  window.CURRENT_EVENT_SHORT = GP.code;
  const triple = isTriple();
  RACE_SESSIONS.MAIN && (RACE_SESSIONS.MAIN.name = triple ? 'Overall' : 'Main Event');
  if (!IS_MX) EVENT_SESSION_TABS.find(t => t.id === 'race').label = triple ? 'Overall' : 'Main Event';
  Object.keys(LAPS_CACHE).forEach(k => delete LAPS_CACHE[k]);
  shareRaceData();
  const len = IS_MX ? trackLength() : null, sessions = pageSessions();
  const hero = heroHtml({
    nav: eventNavHtml(ROUNDS.map(r => ({ round: r.code, name: r.name, text: `${roundLabel(r)} · ${r.name}` })), GP.code, r => `${EVENT_CLASS.page}&year=${year}&round=${r.round}`),
    badge: EVENT_CLASS.label.toUpperCase(), round: `${roundLabel(GP)} &middot; ${year}`, title: GP_TITLE(GP.name),
    place: `${flagHtml(COUNTRY_CODES[(GP.country || (IS_MX ? '' : 'United States')).replace(/^the /i, '')], '')} ${GP.circuit || ''}`,
    date: new Date(GP.date + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }),
    notice: !IS_MX && year < 2025 ? '<div class="event-meta"><span class="meta-item">Lap times of Supercross are published from the 2025 season on: here only the classifications.</span></div>' : '',
    details: heroDetails(len)
  });
  const cards = sessions.map(sessionCard);
  if (IS_MX) cards.push(resultCard('points', '&#x1F3C6; GRAND PRIX CLASSIFICATION', 'Race 1 + Race 2', 'grandPrix', grandPrixRows() || emptyRow(6, 'No race data available yet.')));
  document.getElementById('event-main').innerHTML = pageHtml(hero, cards, sessions.map(s => s.race ? raceSection(s.race, s.label) : practiceSectionHtml(s)));
  sessions.forEach(s => {
    const sub = document.querySelector(`#${s.key}${s.race ? '-progression-section' : '-analysis-section'} .sector-subtitle`), t = timingOf(s.key);
    if (sub) sub.dataset.what = s.race ? 'Lap Chart, Gap to Leader, 3-Part Pace Delta, Lap Time Distribution & Sectors' : 'Fast laps, best lap and pace, sectors & ideal lap';
    if (!s.race || !t) return;
    const laps = Object.values(raceLaps(s.race) || {}).flat(), number = (i, last) => t.names ? t.names[i].slice(1).split('-')[last ? 'pop' : 'shift']() : i + 1;
    [1, 2, 3, 4].forEach(k => {   // which splits are in each sector; no card for a sector without times
      const card = document.querySelector(`#${s.key}-sector-grid .sector-card-t${k}`), ends = [0, ...(t.cuts || [1, 2, 3].filter(i => i < t.splits)), t.splits];
      if (!laps.some(l => l.lap > 1 && l['t' + k])) { card.remove(); return; }
      if (!t.cuts && !t.names) return;
      const from = number(ends[k - 1]), to = number(ends[k] - 1, true);
      card.querySelector('.badge-t' + k).textContent = `Split${String(from) === String(to) ? '' : 's'} ${String(from) === String(to) ? to : from + '-' + to}`;
    });
    if (!document.querySelector(`#${s.key}-sector-grid .sector-card`)) document.getElementById(s.key + '-sector-section').remove();
  });
  setEventPdfs({ year, short: GP.code, cls: EVENT_CLASS.id, links: key => ((timingOf(key) || {}).pdf || []).map(([label, id]) =>
    [`📊 ${label}`, `https://results.supercrosslive.com/results/?p=view_race_result&id=${id}&export=pdf`]) });
  drawCharts();
  updateFavoriteHints();
}
const GP_TITLE = name => IS_MX ? (/^(The )?(Netherlands|Czech Republic)$/.test(name) ? 'Grand Prix of the ' + name.replace(/^The /, '') : 'Grand Prix of ' + name) : name;

async function initMxEventPage() {
  const params = new URLSearchParams(location.search), cat = EVENT_CLASS.id;
  const year = params.get('year') || await siteSeasonYear(cat);
  const cal = await loadSeasonCalendar(year);
  ROUNDS = ((cal && cal.series && cal.series[cat]) || []).filter(r => r.code);
  if (!ROUNDS.length) return pageMessage(`No ${EVENT_CLASS.label} calendar available for ${year}.`);
  const want = String(params.get('round') || '').toUpperCase();
  let gp = ROUNDS.find(r => r.code === want || 'R' + r.round === want || String(r.round) === want);
  if (!gp) {   // open the latest round that already has results
    const idx = await loadRoundIndex(cat, year), withData = new Set((idx && idx.withResults) || []);
    gp = ROUNDS.filter(r => withData.has(r.code)).pop() || ROUNDS[0];
  }
  GP = gp;
  params.set('cat', cat);
  setPageAddress(params, year, gp.code);
  await loadEventRoundData(cat, year, gp.code);
  GP_FORMAT = rowsOf('main1').length ? 'Triple Crown' : gp.format || '';
  watchEventRound(cat, year, gp.code, gp.date, initMxEventPage);
  await applySeasonRiderStyles(RIDER_STYLES, cat, year);
  setPageTitle({ year, round: roundLabel(gp), name: GP_TITLE(gp.name), circuit: gp.circuit || gp.name, location: gp.circuit, country: gp.country || '', date: gp.date,
    contents: 'starts', superEvent: `${IS_MX ? 'FIM Motocross World Championship' : 'AMA Supercross Championship'} ${year}` });
  renderMxPage(year);
}
document.addEventListener('DOMContentLoaded', initMxEventPage);
