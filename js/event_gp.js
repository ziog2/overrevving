// Event page of MotoGP, Moto2 and Moto3 (event.html, event_moto2.html, event_moto3.html).
// One code for the three classes: what differs is in EVENT_CLASS, set in each page
// (id, label, API category, rider colours, Sprint and Warm Up only in MotoGP).
// Data: data/rounds/<year>/<class>/<GP>.json, loaded by js/event_round_data.js.
// Everything in common with WorldSBK (js/event_sbk.js) is in js/event_page.js.

let GP_ROUNDS = [];

// Read also by js/event_page.js, js/race_charts.js, js/event_stats.js and js/fp1_analysis.js. key = session in the GP file and tab
const RACE_SESSIONS = {
  SPR: { p: 'spr', key: 'sprint', name: 'Sprint', sectors: 'spr-sector-section', sectorCanvas: 'chart-spr-sector-', minKey: 'overrevving_spr_progression_minimized' },
  RAC: { p: 'rac', key: 'race', name: 'Race', sectors: 'sector-section', sectorCanvas: 'chart-sector-', minKey: 'overrevving_rac_progression_minimized' }
};
if (!EVENT_CLASS.sprint) delete RACE_SESSIONS.SPR;
const RACE_RESULTS = { SPR: [], RAC: [] };   // classifications shown on the page

function raceLaps(sessionKey, gpShort) {
  const all = sessionKey === 'SPR' ? window.EVENT_SPR_LAPS_DATA : window.EVENT_LAPS_DATA;
  return (all && all[gpShort]) || null;
}

function calculateRacePts(pos) {
  const ptsMap = { 1: 25, 2: 20, 3: 16, 4: 13, 5: 11, 6: 10, 7: 9, 8: 8, 9: 7, 10: 6, 11: 5, 12: 4, 13: 3, 14: 2, 15: 1 };
  return ptsMap[pos] || 0;
}

function calculateSprintPts(pos) {
  const ptsMap = { 1: 12, 2: 9, 3: 7, 4: 6, 5: 5, 6: 4, 7: 3, 8: 2, 9: 1 };
  return ptsMap[pos] || 0;
}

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

function cleanWeather(txt, hasData) {
  if (/^cancell?ed$/i.test(txt || '')) return 'Cancelled';
  if (!txt || !txt.trim() || txt.trim().startsWith('|')) return hasData ? 'Dry | Air: -- | Track: --' : 'Not started yet';
  return txt.replace(/&#xB0;/g, '°').replace(/Â°/g, '°').replace(/Â/g, '').replace(/°C°C/g, '°C');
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
    .map((e, idx) => resultRow(e.name, posSpan(idx + 1), pointsCell(total(e))))
    .join('');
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
    forecastCard(),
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

  const specs = CIRCUIT_SPECS[gp.short] || { length: '4.55 km', corners: '12 (5 left &middot; 7 right)', straight: '1000 m' };
  const hero = heroHtml({
    nav: eventNavHtml(GP_ROUNDS.map(r => ({ round: r.round, name: r.name, label: r.name })), gp.round, r => `${EVENT_CLASS.page}?year=${year}&round=${r.round}`),
    badge: EVENT_CLASS.label.toUpperCase(),
    round: `${gp.round} &middot; ${year}`,
    title: gp.name,
    place: `${flagHtml(gp.countryCode, gp.location)} ${gp.circuit} &middot; ${gp.location}`,
    date: gp.date,
    notice: raceCancelled && hasSprint ? `
          <div style="margin-top: 14px; display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; background: rgba(231, 76, 60, 0.15); border: 1px solid rgba(231, 76, 60, 0.4); border-radius: 8px; color: #ff8585; font-size: 13px;">
            <span>🛑</span>
            <span><strong>Notice:</strong> Sunday Main Race was cancelled due to adverse weather and hazardous wind conditions. Official GP classification & championship points are awarded based on the Sprint Race.</span>
          </div>` : '',
    details: [['Circuit Length', specs.length], ['Corners', specs.corners], ['Longest Straight', specs.straight], ['Category', EVENT_CLASS.label + ' World Championship']]
  });
  document.getElementById('event-main').innerHTML = pageHtml(hero, cards, [
    practiceSection('fp1', 'FP1 - Free Practice 1'),
    practiceSection('pr', 'PR - Practice'),
    practiceSection('fp2', 'FP2 - Free Practice 2'),
    hasSprint ? raceSection('SPR', 'SPR RACE') : '',
    raceSection('RAC', hasSprint ? 'MAIN RACE' : 'RACE')
  ]);

  // Race PDFs: RAC2 where the race was restarted, the Sprint's when the race was cancelled
  const restarted = String(year) === String(EVENT_CLASS.season) && (EVENT_CLASS.rac2Rounds || []).includes(gp.short);
  setEventPdfs({ year, short: gp.short, cls: EVENT_CLASS.label, race: raceCancelled && hasSprint ? 'SPR' : restarted ? 'RAC2' : 'RAC' });
  addNewFormatSessions(year, gp.short, res.fp3, res.spq);
  drawCharts();
}

// ---- Live results (current season): the official API a few minutes before the GP file ----
const API = 'https://api.motogp.pulselive.com/motogp/v1/results';
// Texts of the API go into the page: no characters that HTML would read as code
const apiJson = url => fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
  .then(t => JSON.parse(t, (k, v) => typeof v === 'string' ? v.replace(/[<>"]/g, '') : v));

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
  const year = await siteSeasonYear();
  let round = String(params.get('round') || '').toUpperCase();
  if (/^\d+$/.test(round)) round = 'R' + round.padStart(2, '0');
  const calendar = await loadSeasonCalendar(year);
  GP_ROUNDS = (calendar && calendar.motogp_rounds) || [];
  if (!GP_ROUNDS.length) return pageMessage(`No calendar available for ${year}.`);
  // No round in the link: open the latest GP that already has results
  if (!round) round = ((await latestRoundWithData(EVENT_CLASS.id, year, GP_ROUNDS)) || GP_ROUNDS[0]).round;
  const gp = GP_ROUNDS.find(r => r.round === round || String(r.short || '').toUpperCase() === round) || GP_ROUNDS[0];
  setPageAddress(params, year, gp.round);

  await Promise.all([loadEventRoundData(EVENT_CLASS.id, year, gp.short),
    loadEventForecast(EVENT_CLASS.id, year, gp.short)]);
  watchEventRound(EVENT_CLASS.id, year, gp.short, gp.date, initEventPage);
  // Other seasons: rider colours of that year's teams
  const hasStyles = EVENT_CLASS.id === 'motogp' ? hasMotoGPRiderStyles(year) : String(year) === String(EVENT_CLASS.season);
  if (!hasStyles) await applySeasonRiderStyles(RIDER_STYLES, EVENT_CLASS.id, year);

  setPageTitle({ year, round: gp.round, name: gp.name, circuit: gp.circuit, location: gp.location, country: (gp.countryCode || '').toUpperCase(),
    date: gp.date, contents: 'weather', superEvent: `${EVENT_CLASS.label} World Championship ${year}` });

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
