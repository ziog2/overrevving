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
  motogp: ['motogp_event_data', 'motogp_fp1_data', 'motogp_fp1_sectors', 'motogp_pr_data', 'motogp_pr_sectors', 'motogp_fp2_data', 'motogp_fp2_sectors'],
  moto2: ['moto2_event_data', 'moto2_fp1_data', 'moto2_fp1_sectors', 'moto2_pr_data', 'moto2_pr_sectors', 'moto2_fp2_data', 'moto2_fp2_sectors'],
  moto3: ['moto3_event_data', 'moto3_fp1_data', 'moto3_fp1_sectors', 'moto3_pr_data', 'moto3_pr_sectors', 'moto3_fp2_data', 'moto3_fp2_sectors'],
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
  for (const s of ['FP1', 'PR', 'FP2']) {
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
    const t = teams[key] || {};
    const rl = (lapsBy[key] || []).map(l => ({ lap: l.lap, sec: lapSec(l.time), speed: typeof l.speed === 'number' ? l.speed : null })).filter(l => l.sec > 0);
    let best = null, top = null;
    rl.forEach(l => {
      if (l.lap > 1 && (!best || l.sec < best.sec)) best = l;
      if (l.speed && (!top || l.speed > top.speed)) top = l;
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
function fillLapCharts(data, short) {
  for (const [sess, lapsGlobal] of [['RAC', 'EVENT_LAPS_DATA'], ['SPR', 'EVENT_SPR_LAPS_DATA']]) {
    const laps = data[lapsGlobal] && data[lapsGlobal][short];
    const charts = data.EVENT_LAP_CHARTS_DATA || {};
    const have = charts[sess] && charts[sess][short];
    if (!laps || !Object.keys(laps).length || (have && have.riders && Object.keys(have.riders).length)) continue;
    let total = 0;
    for (const ls of Object.values(laps)) for (const l of (ls || [])) if (l && l.lap > total) total = l.lap;
    if (!total) continue;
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
    charts[sess] = { ...(charts[sess] || {}), [short]: { totalLaps: total, riders } };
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
  const sprint = computeSessionStats(cls, st.sprint, st.grid, data.EVENT_SPR_LAPS_DATA && data.EVENT_SPR_LAPS_DATA[short],
    charts.SPR && charts.SPR[short], w.sprint);
  if (sprint) out.sprint = sprint;
  if (Object.keys(out).length) data.EVENT_STATS_DATA = { [short]: out };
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
    fillLapCharts(perRound[short], short);
    addRoundStats(cls, perRound[short], short);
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
    globals: [...new Set([...Object.keys(globals), 'EVENT_STATS_DATA'])].sort(),
    rounds: Object.keys(perRound).sort(),
    withResults: withResults.sort(),
  })) written++;
  console.log(`✓ ${cls}: ${Object.keys(perRound).length} file per GP in data/rounds/${YEAR}/${cls}`);
}
console.log(written ? `${written} file aggiornati.` : 'Nessun file per GP cambiato.');
