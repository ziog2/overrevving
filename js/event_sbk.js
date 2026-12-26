// Event page of WorldSBK (event_sbk.html).
// Data: data/rounds/<year>/sbk/<ROUND>.json, written by
// .github/scripts/update_sbk_events.py from the official WorldSBK API and the
// "Chronological Analysis" PDF of every session, loaded by js/event_round_data.js.
// Everything in common with MotoGP, Moto2 and Moto3 (js/event_gp.js) is in js/event_page.js.

const SBK_SESSIONS = [
  { key: 'fp1', label: 'FP1' },
  { key: 'fp2', label: 'FP2' },
  { key: 'fp3', label: 'FP3' },
  { key: 'sp', label: 'SUPERPOLE' },
  { key: 'race1', label: 'RACE 1', race: 'R1' },
  { key: 'wup', label: 'WARM UP' },
  { key: 'spr', label: 'SUPERPOLE RACE', race: 'SR' },
  { key: 'race2', label: 'RACE 2', race: 'R2' }
];
// Read also by js/event_page.js, js/race_charts.js, js/event_stats.js and js/fp1_analysis.js. key = session in the round file and tab
const RACE_SESSIONS = {
  R1: { p: 'r1', key: 'race1', name: 'Race 1', sectors: 'r1-sector-section', sectorCanvas: 'chart-r1-sector-', minKey: 'overrevving_sbk_r1_minimized' },
  SR: { p: 'spr', key: 'spr', name: 'Superpole Race', sectors: 'spr-sector-section', sectorCanvas: 'chart-spr-sector-', minKey: 'overrevving_sbk_spr_minimized' },
  R2: { p: 'r2', key: 'race2', name: 'Race 2', sectors: 'r2-sector-section', sectorCanvas: 'chart-r2-sector-', minKey: 'overrevving_sbk_r2_minimized' }
};
const RACE_RESULTS = { R1: [], SR: [], R2: [] };   // classifications shown on the page
const ISO3_TO_2 = { AUS: 'au', PRT: 'pt', NLD: 'nl', HUN: 'hu', CZE: 'cz', ESP: 'es', ITA: 'it', GBR: 'gb', FRA: 'fr',
  IDN: 'id', ARG: 'ar', DEU: 'de', GER: 'de', USA: 'us', JPN: 'jp', THA: 'th', QAT: 'qa', BEL: 'be', AUT: 'at', SVK: 'sk', POL: 'pl', TUR: 'tr', SMR: 'sm' };

let SBK_GP = null;            // current round (calendar entry)
let SBK_ROUNDS = [];

function roundData(name) {
  return (window[name] && SBK_GP && window[name][SBK_GP.code]) || {};
}
function raceLaps(sessionKey) {
  return roundData('EVENT_RACE_LAPS_DATA')[RACE_SESSIONS[sessionKey].key] || null;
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

// ---- Classifications ----
function raceTime(ms) {        // 32:49.765
  if (!ms) return '';
  const s = (ms % 60000 / 1000).toFixed(3);
  return Math.floor(ms / 60000) + ':' + s.padStart(6, '0');
}
function outLabel(r) {
  if (/^(DNS|DSQ|EXC)/i.test(r.status || '')) return r.status.toUpperCase().slice(0, 3);
  return r.status === 'Not Started' ? 'DNS' : 'DNF';
}
// Results of a session in the form of js/event_page.js: position "NC" for who is not classified
function results(s) {
  const list = roundData('STATIC_EVENT_DATA')[s.key] || [];
  if (s.race) return list.map(r => ({ ...r, pos: r.pos || 'NC', out: outLabel(r), pts: r.pts || 0, time: raceTime(r.time_ms) }));
  return list.map(r => ({ ...r, pos: r.pos && r.time ? r.pos : 'NC', laps: r.laps != null ? r.laps : '-' }));
}
// The races under the names used by the shared charts
function shareRaceData() {
  window.EVENT_LAP_CHARTS_DATA = {};
  SBK_SESSIONS.filter(s => s.race).forEach(s => {
    const chart = roundData('EVENT_RACE_CHART_DATA')[s.key];
    EVENT_LAP_CHARTS_DATA[s.race] = chart ? { [SBK_GP.code]: chart } : {};
    RACE_RESULTS[s.race] = results(s);
  });
}
function gridMapOf(key) {
  const st = roundData('EVENT_STATS_DATA')[key];
  return buildGridPosMap(((st && st.riders) || []).filter(r => r.grid).map(r => ({ rider: r.rider, pos: r.grid })));
}
// Points of the weekend: the races held so far
function roundPointsRows() {
  const map = new Map();
  Object.keys(RACE_RESULTS).forEach(k => RACE_RESULTS[k].forEach(r => {
    if (!map.has(r.rider)) map.set(r.rider, { name: r.rider, total: 0, best: 99, R1: '–', SR: '–', R2: '–' });
    const e = map.get(r.rider);
    e.total += r.pts;
    if (r.pos === 'NC') return;
    e[k] = r.pts;
    e.best = Math.min(e.best, r.pos);
  }));
  return Array.from(map.values())
    .sort((a, b) => b.total - a.total || a.best - b.best)
    .map((e, idx) => resultRow(e.name, posSpan(idx + 1), Object.keys(RACE_RESULTS).map(k => `<td class="gap-cell">${e[k]}</td>`).join('') + pointsCell(e.total)))
    .join('');
}
function sessionSub(s) {
  const info = roundData('SESSION_INFO_DATA')[s.key];
  if (!info || !info.start) return 'Not scheduled';
  const when = new Date(info.start + ':00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }) + ' ' + info.start.slice(11, 16);
  if (info.status === 'FINISHED') return when;
  return (results(s).length ? 'Provisional · ' : 'Not started yet · ') + when;
}
function sessionCard(s) {
  if (!s.race) {
    return resultCard(s.key, '&#x23F1;&#xFE0F; ' + s.label, sessionSub(s), 'timed', timedRows(results(s), true) || emptyRow(6, 'No session data available yet.'));
  }
  return resultCard(s.key, '&#x1F3C1; ' + s.label, sessionSub(s), 'race',
    raceRowsHtml(SBK_GP.code, s.race, RACE_RESULTS[s.race], gridMapOf(s.key), () => 0) || emptyRow(7, 'No race data available yet.'));
}

// ---- Page ----
// Official PDFs of a session (tabs of js/session_tabs.js), drawn by js/event_stats.js
function officialPdfs(year, key) {
  const s = SBK_SESSIONS.find(x => x.key === key), info = roundData('SESSION_INFO_DATA')[key];
  if (!s || !info || !info.sid || !results(s).length) return [];
  const base = `https://resources.worldsbk.com/files/results/${year}/${SBK_GP.code}/SBK/${info.sid}`;
  const links = [['📊 Classification', base + '/CLA/Results.pdf'], ['⏱️ Analysis', base + '/LAP/' + (info.pdf || 'ChronologicalAnalysis.pdf')]];
  if (s.race) links.push(['🏆 Standings', base + '/STD/ChampionshipStandings.pdf']);
  return links;
}
const roundLabel = r => 'R' + String(r.round).padStart(2, '0');

function renderSbkPage(year, gp) {
  const info = roundData('EVENT_SBK_INFO'), len = info.lengthKm;
  window.CURRENT_EVENT_SHORT = gp.code;
  shareRaceData();
  const winner = RACE_RESULTS.R1.find(r => r.pos === 1);
  const day = (iso, opts) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', timeZone: 'UTC', ...opts });
  const country = ISO3_TO_2[(gp.country || info.country || '').toUpperCase()];
  const hero = heroHtml({
    nav: eventNavHtml(SBK_ROUNDS.map(r => ({ round: r.code, name: r.name, text: `${roundLabel(r)} · ${r.name}` })), gp.code, r => `${EVENT_CLASS.page}?year=${year}&round=${r.round}`),
    badge: EVENT_CLASS.label.toUpperCase(),
    round: `${roundLabel(gp)} &middot; ${year}`,
    title: info.name || gp.name,
    place: `${flagHtml(country, '')} ${info.circuit || gp.circuit || ''}`,
    date: info.start && info.end ? day(info.start) + '–' + day(info.end, { month: 'short', year: 'numeric' }) : gp.date || '',
    details: [
      ['Circuit Length', len ? len.toFixed(3) + ' km' : '–'],
      ['Race 1 Distance', len && winner && winner.laps ? `${(winner.laps * len).toFixed(1)} km · ${winner.laps} laps` : '–'],
      ['Sessions', 'FP1-3 &middot; Superpole &middot; Warm Up &middot; 3 races'],
      ['Category', 'FIM Superbike World Championship']
    ]
  });
  const cards = [forecastCard()].concat(SBK_SESSIONS.map(sessionCard));
  cards.push(resultCard('points', '&#x1F3C6; ROUND POINTS', 'R1 + SP + R2', 'roundPoints', roundPointsRows() || emptyRow(7, 'No race data available yet.')));
  document.getElementById('event-main').innerHTML = pageHtml(hero, cards, [
    practiceSection('fp1', 'FP1 - Free Practice 1'),
    practiceSection('fp2', 'FP2 - Free Practice 2'),
    practiceSection('fp3', 'FP3 - Free Practice 3'),
    practiceSection('sp', 'SUPERPOLE'),
    ...Object.keys(RACE_SESSIONS).map(k => raceSection(k, RACE_SESSIONS[k].name))
  ]);
  setEventPdfs({ year, short: gp.code, cls: 'SBK', links: key => officialPdfs(year, key) });
  drawCharts();
}

async function initSbkEventPage() {
  const params = new URLSearchParams(location.search);
  const year = params.get('year') || await siteSeasonYear('sbk');
  const cal = await loadSeasonCalendar(year);
  SBK_ROUNDS = ((cal && cal.series && cal.series.sbk) || []).filter(r => r.code);
  if (!SBK_ROUNDS.length) return pageMessage(`No WorldSBK calendar available for ${year}.`);
  const want = String(params.get('round') || '').toUpperCase();
  let gp = SBK_ROUNDS.find(r => r.code === want || 'R' + r.round === want || String(r.round) === want);
  if (!gp) {   // open the latest round that already has results
    const idx = await loadRoundIndex('sbk', year);
    const withData = new Set((idx && idx.withResults) || []);
    gp = SBK_ROUNDS.filter(r => withData.has(r.code)).pop() || SBK_ROUNDS[0];
  }
  SBK_GP = gp;
  setPageAddress(params, year, gp.code);
  await Promise.all([loadEventRoundData('sbk', year, gp.code), loadEventForecast('sbk', year, gp.code)]);
  watchEventRound('sbk', year, gp.code, gp.date, initSbkEventPage);
  await applySeasonRiderStyles(RIDER_STYLES, 'sbk', year);
  setPageTitle({ year, round: roundLabel(gp), name: roundData('EVENT_SBK_INFO').name || gp.name, circuit: gp.circuit || '', location: gp.circuit, country: gp.country || '',
    date: gp.date, contents: 'top speed', superEvent: 'FIM Superbike World Championship ' + year });
  renderSbkPage(year, gp);
}

document.addEventListener('DOMContentLoaded', initSbkEventPage);
