#!/usr/bin/env node
// Splits the season-wide event data files (js/<class>_*_data.js, *_sectors.js,
// <class>_event_data.js) into one small JSON file per Grand Prix:
//   data/rounds/<year>/<class>/<SHORT>.json   (e.g. data/rounds/2026/motogp/VAL.json)
//   data/rounds/<year>/<class>/index.json     (rounds with data, latest round)
// The event pages download only the file of the GP being viewed (a few hundred
// KB instead of ~6 MB). The big files stay the scripts' working copy and are no
// longer loaded by the pages.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const season = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'season.json'), 'utf8'));
const YEAR = String(season.year);

const CLASSES = {
  motogp: ['motogp_event_data', 'motogp_fp1_data', 'motogp_fp1_sectors', 'motogp_pr_data', 'motogp_pr_sectors', 'motogp_fp2_data', 'motogp_fp2_sectors', 'motogp_fp3_data', 'motogp_fp3_sectors'],
  moto2: ['moto2_event_data', 'moto2_fp1_data', 'moto2_fp1_sectors', 'moto2_pr_data', 'moto2_pr_sectors', 'moto2_fp2_data', 'moto2_fp2_sectors', 'moto2_fp3_data', 'moto2_fp3_sectors'],
  moto3: ['moto3_event_data', 'moto3_fp1_data', 'moto3_fp1_sectors', 'moto3_pr_data', 'moto3_pr_sectors', 'moto3_fp2_data', 'moto3_fp2_sectors', 'moto3_fp3_data', 'moto3_fp3_sectors'],
};
// Globals keyed by session first, then by GP (EVENT_LAP_CHARTS_DATA.RAC.VAL).
const BY_SESSION = new Set(['EVENT_LAP_CHARTS_DATA']);
// Data that only counts as "results" (used to find the latest GP with data).
const RESULT_GLOBALS = ['STATIC_EVENT_DATA', 'EVENT_FP1_STINTS_DATA'];

function loadGlobals(file) {
  const src = fs.readFileSync(file, 'utf8');
  const names = [...src.matchAll(/^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/gm)].map(m => m[1]);
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(`${src}\n;globalThis.__out = { ${names.join(', ')} };`, ctx, { filename: file });
  return ctx.__out;
}

function hasContent(v) {
  if (Array.isArray(v)) return v.length > 0;
  if (v && typeof v === 'object') return Object.values(v).some(hasContent);
  return v !== undefined && v !== null && v !== '';
}

function writeIfChanged(file, obj) {
  const text = JSON.stringify(obj);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return true;
}


// ---- Repairs applied to every GP file -------------------------------------
// 1. Rider names: the PDFs and the API spell some names differently
//    ("Deniz öncü" / "Deniz Öncü", "Casey O'gorman", "Be??at Fernandez").
//    The pages join results, laps and colours by name, so one spelling is kept.
const PARTICLES = new Set(['de', 'di', 'da', 'del', 'della', 'dos', 'van', 'der', 'den', 'von', 'la', 'le']);
function canonName(n) {
  let out = n.split(' ').map((w, i) => {
    if (!w) return w;
    if (i > 0 && PARTICLES.has(w)) return w;
    w = w.charAt(0).toLocaleUpperCase() + w.slice(1);
    return w.replace(/^(O|D|Mc)'([a-zà-ÿ])/, (m, p, c) => `${p}'${c.toLocaleUpperCase()}`);
  }).join(' ');
  return out;
}
function collectNames(obj, out) {
  if (Array.isArray(obj)) { obj.forEach(v => collectNames(v, out)); return; }
  if (!obj || typeof obj !== 'object') return;
  for (const [k, v] of Object.entries(obj)) {
    if ((k === 'rider' || k === 'name') && typeof v === 'string') out.add(v);
    collectNames(v, out);
  }
}
function buildRenameMap(names) {
  const good = [...names].filter(n => !n.includes('?') && !n.includes('�'));
  const map = {};
  for (const n of names) {
    let c = n;
    if (/[?�]/.test(n)) {
      const re = new RegExp('^' + n.split(/[?�]+/).map(x => x.replace(/[.*+^${}()|[\]\\]/g, '\\$&')).join('.') + '$');
      const hits = [...new Set(good.filter(g => re.test(g)).map(canonName))];
      if (hits.length === 1) c = hits[0];
    } else {
      c = canonName(n);
      // Surname cut short in a PDF ("Kgopotso Mononyan", "Zonta Vd Goorbe"): use
      // the full name when exactly one other rider has it with 1-4 more letters.
      const w = c.split(' '), lastW = w[w.length - 1];
      if (w.length > 1 && lastW.length >= 4) {
        const longer = [...new Set(good.map(canonName).filter(g => {
          const gw = g.split(' ');
          return gw.length === w.length && gw.slice(0, -1).join(' ') === w.slice(0, -1).join(' ') &&
            gw[gw.length - 1].length - lastW.length >= 1 && gw[gw.length - 1].length - lastW.length <= 4 &&
            gw[gw.length - 1].startsWith(lastW);
        }))];
        if (longer.length === 1) c = longer[0];
      }
    }
    if (c !== n) map[n] = c;
  }
  return map;
}
function renameDeep(obj, map) {
  if (Array.isArray(obj)) return obj.map(v => renameDeep(v, map));
  if (!obj || typeof obj !== 'object') return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const nk = map[k] || k;
    const nv = ((k === 'rider' || k === 'name') && typeof v === 'string' && map[v]) ? map[v] : renameDeep(v, map);
    if (nk in out && out[nk] && typeof out[nk] === 'object' && !Array.isArray(out[nk])) continue; // keep first
    out[nk] = nv;
  }
  return out;
}
// 2. Practice stints: rebuild "flying" and the fastest lap of each run from the
//    sector data, leaving out in-laps (where the pit entry comes before the
//    finish line the in-lap is shorter and was taken as the best lap), then
//    classify each run as PACE / TA / OTHER (js/stint_classifier.js) and store
//    it as runs[].stintType for the charts and the database.
const StintClassifier = require(path.join(ROOT, 'js', 'stint_classifier.js'));
function fmtLap(sec) {
  const m = Math.floor(sec / 60);
  const s = (sec - m * 60).toFixed(3).padStart(6, '0');
  return `${m}'${s}`;
}
function repairStints(data, short) {
  for (const s of ['FP1', 'PR', 'FP2', 'FP3']) {
    const st = data[`EVENT_${s}_STINTS_DATA`] && data[`EVENT_${s}_STINTS_DATA`][short];
    const se = data[`EVENT_${s}_SECTORS_DATA`] && data[`EVENT_${s}_SECTORS_DATA`][short];
    if (!st) continue;
    for (const [rider, rd] of Object.entries(st)) {
      const runs = rd && rd.runs;
      if (!Array.isArray(runs) || !runs.length) continue;
      // The sector data has the same runs; match them by position, and only
      // when the lap count agrees (lap numbers can be shifted by a lap the PDF
      // left out).
      const secRuns = (se && se[rider] && se[rider].runs) || [];
      const sameRuns = secRuns.length === runs.length;
      // Otherwise (e.g. all laps in one block) by lap number, but only when the
      // sector laps are exactly laps 1..N of the stints.
      const byLap = {};
      let nSec = 0;
      for (const run of secRuns) for (const l of (run.laps || [])) { if (l && l.lap > 0) { byLap[l.lap] = l; nSec++; } }
      const nStint = runs.reduce((t, r) => t + (r.lapsCount || 0), 0);
      const byNumber = nSec === nStint && Object.keys(byLap).length === nSec && !!byLap[nSec];
      const lapsOf = r => {
        const i = runs.indexOf(r);
        let laps = sameRuns && secRuns[i] && secRuns[i].laps;
        if (!(Array.isArray(laps) && laps.length === r.lapsCount)) {
          laps = null;
          if (byNumber && r.startLap > 0 && r.endLap >= r.startLap) {
            laps = [];
            for (let n = r.startLap; n <= r.endLap; n++) laps.push(byLap[n]);
          }
        }
        return laps && laps.every(l => l && l.sec > 0) ? laps : null;
      };
      runs.forEach(r => {
        const laps = lapsOf(r);
        if (!laps) return;
        const valid = laps.filter(l => !l.pit);
        if (!valid.length) return;
        const min = Math.min(...valid.map(l => l.sec));
        r.flying = valid.filter(l => l.sec <= min * 1.15 && l.sec < 240).map(l => Math.round(l.sec * 1000) / 1000).sort((a, b) => a - b);
        const best = valid.find(l => l.sec === min);
        r.fastestSec = Math.round(min * 1000) / 1000;
        r.fastest = best.time || fmtLap(min);
      });
      // Same runs the charts draw (lapsCount > 0), in order.
      const shown = runs.filter(r => r.lapsCount > 0);
      const typed = StintClassifier.classifyRuns(shown.map(r => ({ ...r, stintType: undefined })), {
        session: s.toLowerCase(),
        sectorLaps: (_, i) => lapsOf(shown[i]),
      });
      shown.forEach((r, i) => { r.stintType = typed[i].stintType; });
    }
  }
}

// 3. Race statistics (EVENT_STATS_DATA): computed once here so the event page and
//    the database (export_sqlite.py) use the same numbers.
//    Per race / sprint: KPI (fastest lap, top speed, laps, winning margin), per rider
//    grid, positions gained, lap-1 gain, best lap, top speed, average pace and
//    consistency on clean laps, plus manufacturer and team-mate comparisons.
const normName = n => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
function loadTeams() {
  const out = {};
  try {
    const st = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'standings_latest.json'), 'utf8'));
    for (const cls of Object.keys(CLASSES)) {
      out[cls] = {};
      for (const r of (st[cls] || [])) {
        if (r && r.name) out[cls][normName(r.name)] = { team: r.team || '', manufacturer: r.manufacturer || '', number: r.number != null ? String(r.number) : '' };
      }
    }
  } catch (e) { /* no standings yet: stats without teams */ }
  return out;
}
const TEAMS = loadTeams();
function lapSec(t) {
  if (typeof t === 'number') return t;
  const m = String(t || '').trim().match(/^(?:(\d+)[':])?(\d+(?:\.\d+)?)$/);
  return m ? (Number(m[1] || 0) * 60 + Number(m[2])) : null;
}
function totalSec(t) {
  const parts = String(t || '').trim().split(':');
  if (!parts.length || parts.some(x => x === '' || isNaN(Number(x)))) return null;
  return parts.reduce((acc, x) => acc * 60 + Number(x), 0);
}
const r3 = v => (v == null || !isFinite(v)) ? null : Math.round(v * 1000) / 1000;
function computeSessionStats(cls, results, grid, laps, lapChart, weather) {
  if (!Array.isArray(results) || !results.length) return null;
  const teams = TEAMS[cls] || {};
  const gridPos = {};
  (grid || []).forEach(g => { if (g && g.rider && typeof g.pos === 'number') gridPos[normName(g.rider)] = g.pos; });
  const lapsBy = {};
  Object.entries(laps || {}).forEach(([k, v]) => { lapsBy[normName(k)] = v; });
  const chartBy = {};
  Object.entries((lapChart && lapChart.riders) || {}).forEach(([k, v]) => { chartBy[normName(k)] = v; });
  const riders = results.map(r => {
    const key = normName(r.rider);
    const t = teams[key] || (cls === 'sbk' || OFFROAD.includes(cls) ? { team: r.team, manufacturer: r.manufacturer, number: String(r.number || '') } : {});
    const rl = (lapsBy[key] || []).map(l => ({ lap: l.lap, sec: lapSec(l.time), speed: typeof l.speed === 'number' ? l.speed : null, cancelled: l.cancelled })).filter(l => l.sec > 0);
    let best = null, top = null;
    rl.forEach(l => {
      if (l.lap > 1 && !l.cancelled && (!best || l.sec < best.sec)) best = l;
      if (l.speed && (l.lap > 1 || cls !== 'sbk') && (!top || l.speed > top.speed)) top = l;
    });
    // Clean laps: no lap 1, no last lap, nothing slower than 107% of the rider's median.
    const lastLap = rl.length ? Math.max(...rl.map(l => l.lap)) : 0;
    let clean = rl.filter(l => l.lap > 1 && l.lap < lastLap).map(l => l.sec).sort((a, b) => a - b);
    if (clean.length) {
      const med = clean[Math.floor(clean.length / 2)];
      clean = clean.filter(x => x <= med * 1.07);
    }
    const avg = clean.length ? clean.reduce((a, b) => a + b, 0) / clean.length : null;
    const sd = clean.length > 1 ? Math.sqrt(clean.reduce((a, b) => a + (b - avg) * (b - avg), 0) / (clean.length - 1)) : null;
    const classified = r.status === 'INSTND' && typeof r.pos === 'number';
    const g = gridPos[key] != null ? gridPos[key] : null;
    const chart = chartBy[key];
    const lap1 = Array.isArray(chart) && typeof chart[0] === 'number' ? chart[0] : null;
    return {
      rider: r.rider, number: t.number || '', team: t.team || '', manufacturer: t.manufacturer || '',
      pos: classified ? r.pos : null, status: r.status || '', laps: r.laps || 0, time: r.time || '', pts: r.pts || 0,
      grid: g, gained: (classified && g != null) ? g - r.pos : null,
      lap1Pos: lap1, lap1Gain: (lap1 != null && g != null) ? g - lap1 : null,
      bestLap: best ? r3(best.sec) : null, bestLapNo: best ? best.lap : null,
      topSpeed: top ? top.speed : null, topSpeedLap: top ? top.lap : null,
      avgPace: r3(avg), paceStd: r3(sd), cleanLaps: clean.length,
    };
  });
  const fin = riders.filter(r => r.pos != null).sort((a, b) => a.pos - b.pos);
  const pick = (arr, f, dir) => arr.filter(r => r[f] != null).sort((a, b) => dir * (a[f] - b[f]))[0] || null;
  const fl = pick(riders, 'bestLap', 1), ts = pick(riders, 'topSpeed', -1), mg = pick(riders, 'gained', -1);
  let margin = null;
  if (fin.length > 1 && fin[0].laps === fin[1].laps) {
    const a = totalSec(fin[0].time), b = totalSec(fin[1].time);
    if (a != null && b != null && b > a) margin = r3(b - a);
  }
  // Manufacturers: riders with at least half the race distance.
  const minLaps = fin.length ? Math.ceil((fin[0].laps || 0) / 2) : 0;
  const byMan = {};
  riders.forEach(r => {
    if (!r.manufacturer) return;
    const m = byMan[r.manufacturer] = byMan[r.manufacturer] || { manufacturer: r.manufacturer, riders: 0, finishers: 0, bestPos: null, points: 0, bestLap: null, topSpeed: null, paces: [] };
    m.riders++;
    if (r.pos != null) { m.finishers++; if (m.bestPos == null || r.pos < m.bestPos) m.bestPos = r.pos; }
    m.points += Number(r.pts) || 0;
    if (r.bestLap != null && (m.bestLap == null || r.bestLap < m.bestLap)) m.bestLap = r.bestLap;
    if (r.topSpeed != null && (m.topSpeed == null || r.topSpeed > m.topSpeed)) m.topSpeed = r.topSpeed;
    if (r.avgPace != null && r.laps >= minLaps) m.paces.push(r.avgPace);
  });
  const manufacturers = Object.values(byMan).map(m => {
    const avgPace = m.paces.length ? r3(m.paces.reduce((a, b) => a + b, 0) / m.paces.length) : null;
    const { paces, ...rest } = m;
    return { ...rest, points: Math.round(m.points * 10) / 10, avgPace };
  }).sort((a, b) => (a.bestPos == null) - (b.bestPos == null) || (a.bestPos - b.bestPos) || (b.points - a.points));
  // Team-mates: teams with exactly two riders in this race.
  const byTeam = {};
  riders.forEach(r => { if (r.team) (byTeam[r.team] = byTeam[r.team] || []).push(r); });
  const teammates = Object.entries(byTeam).filter(([, rs]) => rs.length === 2).map(([team, rs]) => {
    const [a, b] = rs.slice().sort((x, y) => (x.pos == null) - (y.pos == null) || (x.pos - y.pos) || ((x.grid || 99) - (y.grid || 99)));
    return {
      team, manufacturer: a.manufacturer,
      riderA: a.rider, riderB: b.rider, posA: a.pos, posB: b.pos, gridA: a.grid, gridB: b.grid,
      paceDelta: (a.avgPace != null && b.avgPace != null) ? r3(b.avgPace - a.avgPace) : null,
      bestLapDelta: (a.bestLap != null && b.bestLap != null) ? r3(b.bestLap - a.bestLap) : null,
    };
  }).sort((x, y) => (x.posA == null) - (y.posA == null) || (x.posA - y.posA));
  return {
    kpi: {
      winner: fin[0] ? fin[0].rider : null,
      laps: fin[0] ? fin[0].laps : (lapChart && lapChart.totalLaps) || null,
      margin,
      fastestLap: fl ? { rider: fl.rider, sec: fl.bestLap, lap: fl.bestLapNo } : null,
      topSpeed: ts ? { rider: ts.rider, kmh: ts.topSpeed, lap: ts.topSpeedLap } : null,
      mostGained: (mg && mg.gained > 0) ? { rider: mg.rider, gained: mg.gained, grid: mg.grid, pos: mg.pos } : null,
      starters: riders.filter(r => r.status !== 'NOTSTARTED').length,
      finishers: fin.length,
      weather: weather || '',
    },
    riders, manufacturers, teammates,
  };
}
// 4. Lap charts (position at the end of every lap) missing for a race or sprint:
//    worked out from the lap times, like update_event_data.py does when the
//    LapChart PDF cannot be read (e.g. some past seasons).
function chartFromLaps(allLaps, without = []) {
  const laps = Object.fromEntries(Object.entries(allLaps).filter(([rider]) => !without.includes(rider)));
  let total = 0;
  for (const ls of Object.values(laps)) for (const l of (ls || [])) if (l && l.lap > total) total = l.lap;
  if (!total) return null;
  const cum = {};
  for (const [rider, ls] of Object.entries(laps)) {
    let t = 0, alive = true;
    cum[rider] = [];
    for (let n = 1; n <= total; n++) {
      const l = (ls || []).find(x => x && x.lap === n);
      const sec = l ? lapSec(l.time) : null;
      if (alive && sec > 0) { t += sec; cum[rider].push(t); } else { alive = false; cum[rider].push(null); }
    }
  }
  const riders = {};
  Object.keys(cum).forEach(r => { riders[r] = new Array(total).fill(null); });
  for (let i = 0; i < total; i++) {
    Object.keys(cum).filter(r => cum[r][i] != null).sort((a, b) => cum[a][i] - cum[b][i])
      .forEach((r, p) => { riders[r][i] = p + 1; });
  }
  return { totalLaps: total, riders };
}
// Lap 1 of a few riders comes without its first sectors (missing in the PDF), so they would lead the
// lap chart: the rest of the race time in the classification gives the real lap 1. Where that is
// not possible the rider is left out of the chart.
function repairFirstLaps(data, short) {
  for (const [sess, lapsGlobal, key] of [['RAC', 'EVENT_LAPS_DATA', 'race'], ['SPR', 'EVENT_SPR_LAPS_DATA', 'sprint']]) {
    const laps = data[lapsGlobal] && data[lapsGlobal][short];
    const results = data.STATIC_EVENT_DATA && data.STATIC_EVENT_DATA[short] && data.STATIC_EVENT_DATA[short][key];
    if (!laps || !Array.isArray(results)) continue;
    const first = Object.values(laps).map(ls => ls && ls[0] && ls[0].lap === 1 ? lapSec(ls[0].time) : null).filter(v => v > 0).sort((a, b) => a - b);
    const usual = first[Math.floor(first.length / 2)];
    const wrong = [], unknown = [];
    for (const [rider, ls] of Object.entries(laps)) {
      const res = results.find(r => r && normName(r.rider) === normName(rider));
      const one = ls && ls[0] && ls[0].lap === 1 ? lapSec(ls[0].time) : null;
      if (!res || !(one > 0) || one > usual * 0.95) continue;
      const missing = res.laps === ls.length ? totalSec(res.time) - ls.reduce((t, l) => t + lapSec(l.time), 0) : 0;
      if (missing > 1 && one + missing > usual * 0.95) wrong.push([ls[0], one + missing]);
      else unknown.push(rider);
    }
    if (!wrong.length && !unknown.length) continue;
    const chart = data.EVENT_LAP_CHARTS_DATA && data.EVENT_LAP_CHARTS_DATA[sess];
    const computed = chart && chart[short] && JSON.stringify(sorted(chart[short].riders)) === JSON.stringify(sorted(chartFromLaps(laps).riders));
    wrong.forEach(([lap, sec]) => { lap.time = fmtLap(sec); });
    if (!computed) continue; // official chart: already right
    chart[short] = chartFromLaps(laps, unknown);
    const stats = data.EVENT_STATS_DATA && data.EVENT_STATS_DATA[short] && data.EVENT_STATS_DATA[short][key];
    if (stats) stats.riders.forEach(r => {
      const name = Object.keys(chart[short].riders).find(n => normName(n) === normName(r.rider));
      if (r.lap1Pos == null) return;
      r.lap1Pos = name ? chart[short].riders[name][0] : null;
      r.lap1Gain = r.grid && r.lap1Pos ? r.grid - r.lap1Pos : null;
    });
  }
}
const sorted = o => Object.keys(o).sort().map(k => [k, o[k]]);
function fillLapCharts(data, short) {
  for (const [sess, lapsGlobal] of [['RAC', 'EVENT_LAPS_DATA'], ['SPR', 'EVENT_SPR_LAPS_DATA']]) {
    const laps = data[lapsGlobal] && data[lapsGlobal][short];
    const charts = data.EVENT_LAP_CHARTS_DATA || {};
    const have = charts[sess] && charts[sess][short];
    if (!laps || !Object.keys(laps).length || (have && have.riders && Object.keys(have.riders).length)) continue;
    const chart = chartFromLaps(laps);
    if (!chart) continue;
    charts[sess] = { ...(charts[sess] || {}), [short]: chart };
    data.EVENT_LAP_CHARTS_DATA = charts;
  }
}
function addRoundStats(cls, data, short) {
  const st = data.STATIC_EVENT_DATA && data.STATIC_EVENT_DATA[short];
  if (!st) return;
  const w = (data.SESSION_WEATHER_DATA && data.SESSION_WEATHER_DATA[short]) || {};
  const charts = data.EVENT_LAP_CHARTS_DATA || {};
  const out = {};
  const race = computeSessionStats(cls, st.race, st.grid, data.EVENT_LAPS_DATA && data.EVENT_LAPS_DATA[short],
    charts.RAC && charts.RAC[short], w.race);
  if (race) out.race = race;
  // From 2027 the Sprint has its own grid, set by Friday's Sprint Qualifying (spq)
  const sprint = computeSessionStats(cls, st.sprint, (st.spq || []).length ? st.spq : st.grid, data.EVENT_SPR_LAPS_DATA && data.EVENT_SPR_LAPS_DATA[short],
    charts.SPR && charts.SPR[short], w.sprint);
  if (sprint) out.sprint = sprint;
  if (Object.keys(out).length) data.EVENT_STATS_DATA = { [short]: out };
}

// 5. Best sectors and ideal lap (sum of the rider's four best sectors) of every session
//    with lap times, plus the key numbers of the practice sessions, qualifying and warm up
//    (EVENT_PRACTICE_STATS_DATA). Race and sprint keep theirs in EVENT_STATS_DATA.
//    Out: lap 1 of the races, laps that end in the pits, laps whose sectors do not add up.
const TIMES = ['t1', 't2', 't3', 't4'];
// A lap cut short (retirement, red flag) has its missing sectors filled with equal parts of
// the time left, or one sector far too quick: sectorFloor = 95% of the 4th best rider.
const complete = l => l.sec > 0 && TIMES.every(k => l[k] > 0) && Math.abs(TIMES.reduce((a, k) => a + l[k], 0) - l.sec) < 0.02 &&
  Math.abs(l.t3 - l.t4) > 0.0015;
function sectorFloor(lapsOfRiders) {
  return TIMES.map(k => {
    const best = lapsOfRiders.map(ls => Math.min(...ls.filter(complete).map(l => l[k]))).filter(isFinite).sort((a, b) => a - b);
    return best.length ? best[Math.min(3, best.length - 1)] * 0.95 : 0;
  });
}
const fullLap = (l, floor) => complete(l) && TIMES.every((k, i) => l[k] >= floor[i]);
function bestSectors(laps, floor) {
  const ok = laps.filter(l => fullLap(l, floor));
  if (!ok.length) return null;
  const sectors = TIMES.map(k => r3(Math.min(...ok.map(l => l[k]))));
  return { sectors, ideal: r3(sectors.reduce((a, b) => a + b, 0)) };
}
function addIdealLaps(stats, lapsByRider) {
  if (!stats || !lapsByRider) return;
  const by = {};
  Object.entries(lapsByRider).forEach(([k, v]) => {
    by[normName(k)] = (v || []).filter(l => l && l.lap > 1 && !l.cancelled).map(l => ({ ...l, sec: lapSec(l.time) }));
  });
  const floor = sectorFloor(Object.values(by));
  // Laps with a stop in the middle (crash, red flag) are no lap times either
  const times = Object.values(by).flat().map(l => l.sec).filter(v => v > 0).sort((a, b) => a - b);
  const limit = 1.5 * times[Math.floor(times.length / 2)];
  const good = l => l.sec <= limit && fullLap(l, floor);
  let fixed = false;
  for (const rider of stats.riders) {
    const laps = by[normName(rider.rider)] || [];
    const best = bestSectors(laps.filter(good), floor);
    if (best) Object.assign(rider, best);
    const top = laps.find(l => l.lap === rider.bestLapNo);
    if (!top || good(top)) continue;
    const full = laps.filter(good).sort((a, b) => a.sec - b.sec)[0];
    if (!full && TIMES.every(k => top[k] > 0)) { rider.bestLap = null; rider.bestLapNo = null; fixed = true; }
    if (full && full.sec > top.sec) { rider.bestLap = r3(full.sec); rider.bestLapNo = full.lap; fixed = true; }
  }
  if (!fixed) return;
  const of = {};
  stats.riders.forEach(r => { of[r.rider] = r.bestLap; });
  const fl = stats.riders.filter(r => r.bestLap != null).sort((a, b) => a.bestLap - b.bestLap)[0];
  stats.kpi.fastestLap = fl ? { rider: fl.rider, sec: fl.bestLap, lap: fl.bestLapNo } : null;
  stats.manufacturers.forEach(m => {
    const v = stats.riders.filter(r => r.manufacturer === m.manufacturer && r.bestLap != null).map(r => r.bestLap);
    m.bestLap = v.length ? Math.min(...v) : null;
  });
  stats.teammates.forEach(t => {
    t.bestLapDelta = of[t.riderA] != null && of[t.riderB] != null ? r3(of[t.riderB] - of[t.riderA]) : null;
  });
}
const isNum = v => typeof v === 'number' && isFinite(v);
function practiceStats(results, sectors, weather) {
  const list = (Array.isArray(results) ? results : []).filter(r => r && r.rider);
  if (!list.length) return null;
  const by = {};
  Object.entries(sectors || {}).forEach(([k, v]) => { by[normName(k)] = v; });
  const flying = d => ((d && d.runs) || []).flatMap(run => run.laps || []).filter(l => !l.pit && !l.cancelled && l.sec > 0 && l.sec < 240);
  const floor = sectorFloor(Object.values(by).map(flying));
  const riders = list.map(r => {
    const runs = (by[normName(r.rider)] || {}).runs || [];
    // Speed trap without the out-lap of each run, as in the Top Speed chart
    const speeds = runs.flatMap(run => (run.laps || []).slice(1)).map(l => l.speed).filter(v => isNum(v) && v > 0);
    return {
      rider: r.rider, pos: isNum(r.pos) ? r.pos : null, laps: r.laps || 0, bestLap: r3(totalSec(r.time)),
      ...(bestSectors(flying(by[normName(r.rider)]), floor) || {}), ...(speeds.length ? { topSpeed: Math.max(...speeds) } : r.top_speed > 0 ? { topSpeed: r.top_speed } : {}),
    };
  });
  const timed = riders.filter(r => r.bestLap > 0).sort((a, b) => a.bestLap - b.bestLap);
  const top = (f, dir) => riders.filter(r => r[f] != null).sort((a, b) => dir * (a[f] - b[f]))[0] || null;
  const ideal = top('ideal', 1), speed = top('topSpeed', -1), laps = top('laps', -1);
  return {
    kpi: {
      fastest: timed[0] ? { rider: timed[0].rider, sec: timed[0].bestLap } : null,
      margin: timed.length > 1 ? r3(timed[1].bestLap - timed[0].bestLap) : null,
      second: timed.length > 1 ? timed[1].rider : null,
      ideal: ideal ? { rider: ideal.rider, sec: ideal.ideal } : null,
      topSpeed: speed ? { rider: speed.rider, kmh: speed.topSpeed } : null,
      mostLaps: laps && laps.laps ? { rider: laps.rider, laps: laps.laps } : null,
      within1s: timed.length ? timed.filter(r => r.bestLap - timed[0].bestLap <= 1).length : null,
      riders: riders.length, weather: weather || '',
    },
    riders,
  };
}
function addPracticeStats(data, short) {
  const st = data.STATIC_EVENT_DATA && data.STATIC_EVENT_DATA[short];
  if (!st) return;
  const w = (data.SESSION_WEATHER_DATA && data.SESSION_WEATHER_DATA[short]) || {};
  const races = (data.EVENT_STATS_DATA && data.EVENT_STATS_DATA[short]) || {};
  addIdealLaps(races.race, data.EVENT_LAPS_DATA && data.EVENT_LAPS_DATA[short]);
  addIdealLaps(races.sprint, data.EVENT_SPR_LAPS_DATA && data.EVENT_SPR_LAPS_DATA[short]);
  const out = {};
  for (const s of ['fp1', 'pr', 'fp2', 'spq', 'fp3', 'q1', 'q2', 'wup']) {
    const sec = data[`EVENT_${s.toUpperCase()}_SECTORS_DATA`];
    const stats = practiceStats(st[s], sec && sec[short], w[s]);
    if (stats) out[s] = stats;
  }
  if (Object.keys(out).length) data.EVENT_PRACTICE_STATS_DATA = { [short]: out };
}

// 6. WorldSBK (files written by update_sbk_events.py): the same numbers for Race 1, Superpole Race,
//    Race 2 and every other session. "--sbk" does only this and is called by that script.
const SBK_STATUS = { Classified: 'INSTND', Retired: 'OUTSTND', 'Not Started': 'NOTSTARTED' };
function addSbkStats(data, short) {
  const st = (data.STATIC_EVENT_DATA && data.STATIC_EVENT_DATA[short]) || {};
  const laps = (data.EVENT_RACE_LAPS_DATA && data.EVENT_RACE_LAPS_DATA[short]) || {};
  const charts = (data.EVENT_RACE_CHART_DATA && data.EVENT_RACE_CHART_DATA[short]) || {};
  // Superpole = grid of Race 1 and of the Superpole Race. Race 2: the first nine of the
  // Superpole Race, then the others in Superpole order.
  const grid = (st.sp || []).filter(r => isNum(r.pos));
  const first9 = (st.spr || []).filter(r => isNum(r.pos) && r.pos <= 9).sort((a, b) => a.pos - b.pos);
  const ahead = new Set(first9.map(r => r.rider));
  const grid2 = first9.length ? first9.concat(grid.filter(r => !ahead.has(r.rider))).map((r, i) => ({ rider: r.rider, pos: i + 1 })) : grid;
  const races = {}, practice = {}, w = (data.SESSION_WEATHER_DATA && data.SESSION_WEATHER_DATA[short]) || {};
  for (const [key, g] of [['race1', grid], ['spr', grid], ['race2', grid2]]) {
    const rows = (st[key] || []).map(r => ({ ...r, status: SBK_STATUS[r.status] || r.status, time: r.time_ms ? `${Math.floor(r.time_ms / 60000)}:${(r.time_ms % 60000 / 1000).toFixed(3).padStart(6, '0')}` : '' }));
    const stats = computeSessionStats('sbk', rows, g, laps[key], charts[key], w[key]);
    if (!stats) continue;
    addIdealLaps(stats, laps[key]);
    races[key] = stats;
  }
  for (const s of ['fp1', 'fp2', 'fp3', 'sp', 'wup']) {
    const sec = data[`EVENT_${s.toUpperCase()}_SECTORS_DATA`];
    const stats = practiceStats((st[s] || []).map(r => ({ ...r, time: String(r.time || '').replace("'", ':') })), sec && sec[short], w[s]);
    if (stats) practice[s] = stats;
  }
  data.EVENT_STATS_DATA = { [short]: races };
  data.EVENT_PRACTICE_STATS_DATA = { [short]: practice };
}
function writeSbkStats() {
  const base = path.join(ROOT, 'data', 'rounds');
  let n = 0;
  for (const year of fs.readdirSync(base)) {
    const dir = path.join(base, year, 'sbk');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      const file = path.join(dir, f), text = fs.readFileSync(file, 'utf8'), doc = JSON.parse(text);
      if (f === 'index.json') doc.globals = [...new Set([...doc.globals, 'EVENT_STATS_DATA', 'EVENT_PRACTICE_STATS_DATA'])].sort();
      else addSbkStats(doc.globals, doc.short);
      if (JSON.stringify(JSON.parse(text)) === JSON.stringify(doc)) continue;
      fs.writeFileSync(file, JSON.stringify(doc));
      n++;
    }
  }
  return n;
}

// 7. MXGP, MX2 and Supercross (files written by update_offroad.py and update_offroad_events.py): the same
//    numbers from EVENT_TIMING_DATA, plus what only these races have: gate pick, order at the first
//    crossing of the line, holeshot, laps led, and the points of the weekend. "--offroad" does only this.
//    A track has 4 sectors in motocross and 6-9 splits in Supercross: all of them count for the ideal lap.
const OFFROAD = ['mxgp', 'mx2', 'sx450', 'sx250e', 'sx250w'];
const OFFROAD_RACES = ['qr', 'race1', 'race2', 'heat1', 'heat2', 'lcq', 'main1', 'main2', 'main3', 'race'];
const raceTime = sec => { const m = Math.floor(sec / 60); return `${m}:${(sec - m * 60).toFixed(3).padStart(6, '0')}`; };
const median = list => { const s = list.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };
// Best splits and their sum. laps = { rider: [[sec, split 1, ...], ...] }
function splitStats(laps) {
  const all = Object.values(laps).flat(), n = Math.max(0, ...all.map(l => l.length - 1));
  const limit = 1.5 * (median(all.map(l => l[0]).filter(v => v > 0)) || 0);
  const adds = l => l[0] > 0 && l[0] <= limit && l.length - 1 === n && l.slice(1).every(v => v > 0) && Math.abs(l.slice(1).reduce((a, b) => a + b, 0) - l[0]) < 0.05;
  const full = Object.fromEntries(Object.entries(laps).map(([r, ls]) => [r, ls.filter(adds)]));
  // A split far too quick (cut track, wrong reading): below 95% of the fourth best rider
  const floor = Array.from({ length: n }, (_, k) => {
    const best = Object.values(full).filter(ls => ls.length).map(ls => Math.min(...ls.map(l => l[k + 1]))).sort((a, b) => a - b);
    return best.length ? best[Math.min(3, best.length - 1)] * 0.95 : 0;
  });
  const out = {};
  for (const [rider, ls] of Object.entries(full)) {
    const ok = ls.filter(l => floor.every((f, k) => l[k + 1] >= f));
    if (!ok.length || n < 2) continue;
    const sectors = floor.map((_, k) => r3(Math.min(...ok.map(l => l[k + 1]))));
    out[rider] = { sectors, ideal: r3(sectors.reduce((a, b) => a + b, 0)) };
  }
  return out;
}
function offroadRace(cls, key, rows, gates, timing) {
  const riders = (timing && timing.riders) || {}, overall = key === 'race' && rows.some(r => /^\d+-\d+-\d+$/.test(r.time || ''));
  const list = rows.map(r => {
    const t = riders[r.rider] || {}, laps = t.n || r.laps || (t.laps || []).length;
    const secs = t.total || totalSec(r.time);
    return { ...r, manufacturer: r.bike, laps, time: secs && !overall ? raceTime(secs) : r.time, status: r.status === 'Classified' ? 'INSTND' : 'NOTSTARTED' };
  });
  const laps = {}, chart = { totalLaps: 0, riders: {} };
  for (const [name, t] of Object.entries(riders)) {
    laps[name] = (t.laps || []).map((l, i) => ({ lap: i + 1, time: raceTime(l[0]) }));
    chart.riders[name] = (t.laps || []).map(l => l[1]);
    chart.totalLaps = Math.max(chart.totalLaps, laps[name].length);
  }
  const stats = computeSessionStats(cls, list, gates, laps, chart, '');
  if (!stats) return null;
  const splits = splitStats(Object.fromEntries(Object.entries(riders).map(([n, t]) => [n, (t.laps || []).slice(1).map(l => [l[0], ...l.slice(3)])])));
  stats.riders.forEach(r => {
    const t = riders[r.rider] || {}, start = t.start || r.lap1Pos;
    r.laps = r.laps || 0;
    if (splits[r.rider]) Object.assign(r, splits[r.rider]);
    if (!t.laps) return;
    Object.assign(r, { start: start || null, comeback: start && r.pos ? start - r.pos : null, lapsLed: t.laps.filter(l => l[1] === 1).length,
      bestPos: Math.min(...t.laps.map(l => l[1] || 99)), ...(t.holeshot ? { holeshot: true } : {}) });
  });
  const by = f => stats.riders.filter(f), top = (list, f) => list.sort((a, b) => b[f] - a[f])[0];
  const led = top(by(r => r.lapsLed > 0), 'lapsLed'), back = top(by(r => r.comeback > 0), 'comeback');
  const hole = by(r => r.holeshot)[0] || by(r => r.start === 1)[0];
  Object.assign(stats.kpi, {
    holeshot: hole ? hole.rider : null, ...(hole && hole.holeshot ? { officialHoleshot: true } : {}), mostLed: led ? { rider: led.rider, laps: led.lapsLed } : null,
    comeback: back ? { rider: back.rider, places: back.comeback, from: back.start, pos: back.pos } : null,
  });
  if (timing && timing.names) stats.splitNames = timing.names;
  // Without laps (Supercross 2024) margins and laps are not known
  if (!stats.kpi.margin) { const m = String((rows[1] || {}).time || '').match(/^\+(?:(\d+):)?(\d+\.\d+)$/); if (m) stats.kpi.margin = r3((m[1] || 0) * 60 + Number(m[2])); }
  return stats;
}
function offroadPractice(rows, timing) {
  const riders = (timing && timing.riders) || {};
  const flying = Object.fromEntries(Object.entries(riders).map(([n, t]) => [n, t.runs.flat().filter(l => l[0] > 0)]));
  const stats = practiceStats(rows.map(r => ({ ...r, laps: (flying[r.rider] || []).length || r.laps, time: /^\d+\.\d+$/.test(r.time || '') ? '0:' + r.time : r.time })), null, '');
  if (!stats) return null;
  const splits = splitStats(flying);
  stats.riders.forEach(r => {
    if (splits[r.rider]) Object.assign(r, splits[r.rider]);
    // Average of the best three laps: the speed a rider can repeat, not only the best lap
    const best = (flying[r.rider] || []).map(l => l[0]).filter(v => r.bestLap && v >= r.bestLap - 0.002).sort((a, b) => a - b).slice(0, 3);
    if (best.length === 3) r.best3 = r3(best.reduce((a, b) => a + b, 0) / 3);
  });
  if (timing && timing.names) stats.splitNames = timing.names;
  const ideal = stats.riders.filter(r => r.ideal).sort((a, b) => a.ideal - b.ideal)[0];
  stats.kpi.ideal = ideal ? { rider: ideal.rider, sec: ideal.ideal } : null;
  const steady = stats.riders.filter(r => r.best3).sort((a, b) => a.best3 - b.best3)[0];
  if (steady) stats.kpi.best3 = { rider: steady.rider, sec: steady.best3 };
  return stats;
}
// Grand Prix classification of motocross: points of the two races, the better Race 2 decides a tie;
// the points of the Qualifying Race only count for the championship.
function grandPrix(st) {
  const by = {}, add = key => (st[key] || []).forEach(r => {
    const e = by[r.rider] = by[r.rider] || { rider: r.rider, bike: r.bike, qr: null, race1: null, race2: null, pos1: 99, pos2: 99 };
    e[key] = r.pts || 0;
    if (key === 'race1') e.pos1 = r.pos || 99;
    if (key === 'race2') e.pos2 = r.pos || 99;
  });
  ['race1', 'race2', 'qr'].forEach(add);
  return Object.values(by).filter(e => e.race1 != null || e.race2 != null).map(e => ({ ...e, pts: (e.race1 || 0) + (e.race2 || 0) }))
    .sort((a, b) => b.pts - a.pts || a.pos2 - b.pos2 || a.pos1 - b.pos1).map(({ pos1, pos2, ...e }, i) => ({ pos: i + 1, ...e }));
}
function addOffroadStats(cls, data, short) {
  const st = (data.STATIC_EVENT_DATA && data.STATIC_EVENT_DATA[short]) || {}, timing = (data.EVENT_TIMING_DATA && data.EVENT_TIMING_DATA[short]) || {};
  const races = {}, practice = {};
  for (const [key, rows] of Object.entries(st)) {
    if (!Array.isArray(rows) || !rows.length) continue;
    if (!OFFROAD_RACES.includes(key)) {
      const stats = offroadPractice(rows, timing[key]);
      if (stats) practice[key] = stats;
      continue;
    }
    // Gate pick: Time Practice for the Qualifying Race, Qualifying Race for the two races, lap 0 of the official laps in Supercross
    const gates = cls.startsWith('mx') ? (st[key === 'qr' ? 'tp' : 'qr'] || []) : Object.entries((timing[key] || {}).riders || {}).map(([rider, t]) => ({ rider, pos: t.gate }));
    const stats = offroadRace(cls, key, rows, gates, timing[key]);
    if (stats) races[key] = stats;
  }
  data.EVENT_STATS_DATA = { [short]: races };
  data.EVENT_PRACTICE_STATS_DATA = { [short]: practice };
  if (cls.startsWith('mx')) data.EVENT_GP_POINTS_DATA = { [short]: grandPrix(st) };
}
function writeOffroadStats() {
  const base = path.join(ROOT, 'data', 'rounds');
  let n = 0;
  for (const year of fs.readdirSync(base)) for (const cls of OFFROAD) {
    const dir = path.join(base, year, cls);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter(x => x !== 'index.json')) {
      const file = path.join(dir, f), text = fs.readFileSync(file, 'utf8'), doc = JSON.parse(text);
      addOffroadStats(cls, doc.globals, doc.short);
      if (text === JSON.stringify(doc)) continue;
      fs.writeFileSync(file, JSON.stringify(doc));
      n++;
    }
  }
  return n;
}

// Time of the last real change of a GP file (Rome time, like the other "_updated"
// fields), shown on the event page. Kept as is when the data did not change.
function romeNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
function writeRoundFile(file, obj) {
  let prev = null;
  if (fs.existsSync(file)) { try { prev = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { prev = null; } }
  if (prev && JSON.stringify(prev.globals) === JSON.stringify(obj.globals) && prev.updated) obj.updated = prev.updated;
  else if (!prev || JSON.stringify(prev.globals) !== JSON.stringify(obj.globals)) obj.updated = romeNow();
  return writeIfChanged(file, obj);
}

let written = 0;

if (process.argv.includes('--sbk')) {
  console.log(`WorldSBK: numbers updated in ${writeSbkStats()} files`);
  process.exit(0);
}

if (process.argv.includes('--offroad')) {
  console.log(`MXGP, MX2, Supercross: numbers updated in ${writeOffroadStats()} files`);
  process.exit(0);
}

// "--stats-only": adds the numbers of point 5 to the GP files already written, of every
// season (the past ones have no working copy in js/). "updated" stays as it is.
if (process.argv.includes('--stats-only')) {
  const base = path.join(ROOT, 'data', 'rounds');
  for (const year of fs.readdirSync(base)) for (const cls of Object.keys(CLASSES)) {
    const dir = path.join(base, year, cls);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      const file = path.join(dir, f), doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (f === 'index.json') doc.globals = [...new Set([...doc.globals, 'EVENT_PRACTICE_STATS_DATA'])].sort();
      else { repairFirstLaps(doc.globals, doc.short); addPracticeStats(doc.globals, doc.short); }
      if (writeIfChanged(file, doc)) written++;
    }
  }
  console.log(`${written} file aggiornati.`);
  process.exit(0);
}

for (const [cls, files] of Object.entries(CLASSES)) {
  const globals = {};
  for (const name of files) {
    const file = path.join(ROOT, 'js', name + '.js');
    if (fs.existsSync(file)) Object.assign(globals, loadGlobals(file));
  }

  const perRound = {};
  const slot = short => (perRound[short] = perRound[short] || {});
  for (const [gName, value] of Object.entries(globals)) {
    if (!value || typeof value !== 'object') continue;
    if (BY_SESSION.has(gName)) {
      for (const [sessKey, byShort] of Object.entries(value)) {
        for (const [short, data] of Object.entries(byShort || {})) {
          const r = slot(short);
          r[gName] = r[gName] || {};
          r[gName][sessKey] = { [short]: data };
        }
      }
    } else {
      for (const [short, data] of Object.entries(value)) {
        slot(short)[gName] = { [short]: data };
      }
    }
  }

  const allNames = new Set();
  collectNames(globals, allNames);
  for (const v of Object.values(globals)) if (v && typeof v === 'object') for (const byShort of Object.values(v)) if (byShort && typeof byShort === 'object') Object.keys(byShort).forEach(k => / /.test(k) && allNames.add(k));
  const renameMap = buildRenameMap(allNames);
  if (Object.keys(renameMap).length) console.log(`  ${cls}: names unified`, renameMap);
  for (const [short, data] of Object.entries(perRound)) {
    perRound[short] = renameDeep(data, renameMap);
    repairStints(perRound[short], short);
    repairFirstLaps(perRound[short], short);
    fillLapCharts(perRound[short], short);
    addRoundStats(cls, perRound[short], short);
    addPracticeStats(perRound[short], short);
  }

  const outDir = path.join(ROOT, 'data', 'rounds', YEAR, cls);
  const withResults = [];
  for (const [short, data] of Object.entries(perRound)) {
    if (writeRoundFile(path.join(outDir, short + '.json'), { year: Number(YEAR), cls, short, globals: data })) written++;
    if (RESULT_GLOBALS.some(g => data[g] && hasContent(data[g][short]))) withResults.push(short);
  }
  // Remove files of rounds that no longer exist in the source data.
  if (fs.existsSync(outDir)) {
    for (const f of fs.readdirSync(outDir)) {
      const short = f.replace(/\.json$/, '');
      if (f !== 'index.json' && !perRound[short]) { fs.unlinkSync(path.join(outDir, f)); written++; }
    }
  }
  if (writeIfChanged(path.join(outDir, 'index.json'), {
    year: Number(YEAR),
    cls,
    globals: [...new Set([...Object.keys(globals), 'EVENT_STATS_DATA', 'EVENT_PRACTICE_STATS_DATA'])].sort(),
    rounds: Object.keys(perRound).sort(),
    withResults: withResults.sort(),
  })) written++;
  console.log(`✓ ${cls}: ${Object.keys(perRound).length} file per GP in data/rounds/${YEAR}/${cls}`);
}
console.log(written ? `${written} file aggiornati.` : 'Nessun file per GP cambiato.');
