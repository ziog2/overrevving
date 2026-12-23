#!/usr/bin/env node
// Automatic switch to the new season.
//
// Runs at the start of the motorsport workflow. Nothing happens until the
// first Grand Prix of the next MotoGP season (from the official API) has
// started. Then, once:
//   1. data/calendars/<new>.json is created: MotoGP/Moto2/Moto3 calendar and
//      GP list from the MotoGP API, F1 from Jolpica. SBK, MXGP, MX2 and SX are
//      left empty to be filled in (no free API with their calendars).
//   2. The season-wide working files of the event pages (js/<class>_*.js and
//      data/<class>_<session>_*.json) are emptied, so the new season does not
//      mix with the old one. The old season stays available in
//      data/rounds/<old>/ and data/calendars/<old>.json.
//   3. The CSV exports of the old season are copied to exports/csv/archive/<old>/.
//   4. data/season.json points to the new season (year + MotoGP season id).
// Any error leaves everything as it is (the switch is retried on the next run).
//
// Loading a past season (backfill_season.sh): ROLLOVER_TARGET_YEAR=<year> makes
// the same switch to that year right away, without archiving CSV files. It is
// only used in a temporary copy of the repository.
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.resolve(__dirname, '..', '..');
const SEASON_FILE = path.join(ROOT, 'data', 'season.json');
const CAT_MOTOGP = 'e8c110ad-64aa-4e8e-8a86-f2f152f6a942';
const API = 'https://api.motogp.pulselive.com/motogp/v1/results';
// Short names used by the calendars (same as SHORT_TO_CAL_NAME in update_event_data.py)
const SHORT_TO_CAL_NAME = {
  THA: 'Thailand', BRA: 'Brazil', USA: 'USA', SPA: 'Spain', FRA: 'France', CAT: 'Catalonia',
  ITA: 'Italy', HUN: 'Hungary', CZE: 'Czechia', NED: 'Netherlands', GER: 'Germany',
  GBR: 'Great Britain', ARA: 'Aragon', RSM: 'San Marino', AUT: 'Austria', JPN: 'Japan',
  INA: 'Indonesia', AUS: 'Australia', MAL: 'Malaysia', QAT: 'Qatar', POR: 'Portugal', VAL: 'Valencia',
  AME: 'Americas', ARG: 'Argentina', EMI: 'Emilia Romagna', SLD: 'Solidarity', IND: 'India',
  KAZ: 'Kazakhstan', FIN: 'Finland',
};
const EVENT_FILES = ['event_data', 'fp1_data', 'fp1_sectors', 'pr_data', 'pr_sectors', 'fp2_data', 'fp2_sectors', 'fp3_data', 'fp3_sectors'];
const CLASSES = ['motogp', 'moto2', 'moto3'];
const BY_SESSION = new Set(['EVENT_LAP_CHARTS_DATA']);

// For tests: ROLLOVER_FIXTURES=<dir> reads API answers from local files, ROLLOVER_TODAY=YYYY-MM-DD.
const FIXTURES = process.env.ROLLOVER_FIXTURES;
const TODAY = process.env.ROLLOVER_TODAY || new Date().toISOString().slice(0, 10);
const TARGET = Number(process.env.ROLLOVER_TARGET_YEAR) || 0;

function getJson(url) {
  if (FIXTURES) {
    const name = url.replace(/^https:\/\//, '').replace(/[^a-z0-9]+/gi, '_') + '.json';
    return Promise.resolve(JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8')));
  }
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Overrevving-SeasonCheck/1.0)' } }, res => {
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`HTTP ${res.statusCode} ${url}`));
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(new Error('Timeout ' + url)); });
  });
}

const isTest = ev => ev.test === true || /\d$/.test(String(ev.short_name || ''));
const titleCase = t => (t === t.toUpperCase() ? t.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : t);
const day = iso => String(iso || '').slice(0, 10);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function dateRange(startIso, endIso) {
  const f = iso => { const [y, m, d] = day(iso).split('-'); return { y, txt: `${d} ${MONTHS[Number(m) - 1]}` }; };
  const s = f(startIso), e = f(endIso || startIso);
  return s.txt === e.txt ? `${e.txt} ${e.y}` : `${s.txt} - ${e.txt} ${e.y}`;
}

// Same layout as calendar_io.py (one event per line).
function dumpCalendar(doc) {
  const block = (items, indent) => {
    if (!items.length) return '[]';
    const pad = ' '.repeat(indent);
    return '[\n' + items.map(i => pad + '  ' + JSON.stringify(i).replace(/":/g, '": ').replace(/,"/g, ', "')).join(',\n') + '\n' + pad + ']';
  };
  const keys = Object.keys(doc.series);
  return ['{', `  "year": ${doc.year},`, '  "series": {',
    ...keys.map((k, n) => `    ${JSON.stringify(k)}: ${block(doc.series[k], 4)}${n < keys.length - 1 ? ',' : ''}`),
    '  },',
    `  "motogp_rounds": ${block(doc.motogp_rounds, 2)},`,
    `  "motogp_tests": ${block(doc.motogp_tests, 2)}`,
    '}', ''].join('\n');
}

// Replaces the value of every top-level `const NAME = {...}` with an empty object.
function emptyJsGlobals(src) {
  let out = '';
  let pos = 0;
  const re = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*/gm;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index + m[0].length;
    if (start < pos || src[start] !== '{') continue;
    let depth = 0, inStr = null, i = start;
    for (; i < src.length; i++) {
      const c = src[i];
      if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
      if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) break;
    }
    let empty = '{}';
    if (BY_SESSION.has(m[1])) {
      const keys = [...src.slice(start, i + 1).matchAll(/^\s{0,8}"([A-Z0-9_]+)"\s*:\s*\{/gm)].map(k => k[1]);
      const sessKeys = [...new Set(keys)].filter(k => /^(SPR|RAC\d*|FP\d|PR|Q\d|WUP)$/.test(k));
      empty = sessKeys.length ? '{\n' + sessKeys.map(k => `    "${k}": {}`).join(',\n') + '\n}' : '{}';
    }
    out += src.slice(pos, start) + empty;
    pos = i + 1;
    re.lastIndex = pos;
  }
  return out + src.slice(pos);
}

async function main() {
  const season = JSON.parse(fs.readFileSync(SEASON_FILE, 'utf8'));
  const nextYear = TARGET || Number(season.year) + 1;

  const seasons = await getJson(`${API}/seasons`);
  const next = (Array.isArray(seasons) ? seasons : []).find(s => Number(s.year) === nextYear);
  if (!next || !next.id) { console.log(`Stagione ${nextYear} non ancora pubblicata: resta ${season.year}.`); return; }

  const events = await getJson(`${API}/events?seasonUuid=${next.id}&categoryUuid=${CAT_MOTOGP}`);
  // A past season loaded later keeps only the GPs that took place.
  const gps = (Array.isArray(events) ? events : []).filter(ev => !isTest(ev) && ev.date_start && (!TARGET || ev.status === 'FINISHED'))
    .sort((a, b) => day(a.date_start).localeCompare(day(b.date_start)));
  if (!gps.length || (!TARGET && day(gps[0].date_start) > TODAY)) {
    console.log(`Stagione ${nextYear}: primo GP ${gps.length ? day(gps[0].date_start) : 'non in calendario'}, resta ${season.year}.`);
    return;
  }
  const tests = (Array.isArray(events) ? events : []).filter(ev => isTest(ev) && ev.date_start)
    .sort((a, b) => day(a.date_start).localeCompare(day(b.date_start)));

  console.log(`→ Inizia la stagione ${nextYear} (primo GP ${day(gps[0].date_start)}): cambio stagione.`);

  // 1. New calendar file
  const motoSeries = gps.map((ev, i) => ({
    round: i + 1,
    name: SHORT_TO_CAL_NAME[ev.short_name] || (ev.country && ev.country.name) || ev.name,
    date: day(ev.date_end || ev.date_start),
  }));
  let f1 = [];
  try {
    const f1Data = await getJson(`https://api.jolpi.ca/ergast/f1/${nextYear}.json`);
    f1 = ((f1Data.MRData && f1Data.MRData.RaceTable && f1Data.MRData.RaceTable.Races) || []).map(r => ({
      round: Number(r.round),
      name: (r.Circuit && r.Circuit.Location && r.Circuit.Location.country) || String(r.raceName || '').replace(/\s*Grand Prix$/, ''),
      date: r.date,
    }));
  } catch (e) { console.warn('Calendario F1 non disponibile:', e.message); }
  const calendar = {
    year: nextYear,
    series: {
      motogp: motoSeries, moto2: motoSeries, moto3: motoSeries,
      sbk: [], mxgp: [], mx2: [], sx450: [], sx250e: [], sx250w: [], f1,
    },
    motogp_rounds: gps.map((ev, i) => ({
      round: 'R' + String(i + 1).padStart(2, '0'),
      short: ev.short_name,
      countryCode: String((ev.country && ev.country.iso) || '').toLowerCase(),
      name: titleCase(String(ev.sponsored_name || ev.name || '')),
      circuit: (ev.circuit && ev.circuit.name) || '',
      location: (ev.circuit && (ev.circuit.place || ev.circuit.city)) || '',
      date: dateRange(ev.date_start, ev.date_end),
    })),
    motogp_tests: tests.map((ev, i) => ({
      round: 'T' + String(i + 1).padStart(2, '0'),
      code: ev.short_name,
      year: nextYear,
      name: titleCase(String(ev.name || '')),
      date: day(ev.date_start),
      endDate: day(ev.date_end || ev.date_start),
      status: ev.status || '',
    })),
  };
  const calFile = path.join(ROOT, 'data', 'calendars', `${nextYear}.json`);
  // Supercross of the new year (January-May) is already in the calendar of the old season
  if (!TARGET) {
    const oldFile = path.join(ROOT, 'data', 'calendars', `${season.year}.json`);
    const oldSeries = (fs.existsSync(oldFile) && JSON.parse(fs.readFileSync(oldFile, 'utf8')).series) || {};
    for (const id of ['sx450', 'sx250e', 'sx250w']) {
      calendar.series[id] = (oldSeries[id] || []).filter(e => String(e.date).startsWith(String(nextYear)));
    }
  }
  if (!fs.existsSync(calFile)) {
    fs.mkdirSync(path.dirname(calFile), { recursive: true });
    fs.writeFileSync(calFile, dumpCalendar(calendar));
    console.log(`✓ Creato data/calendars/${nextYear}.json (${gps.length} GP, ${f1.length} gare F1)`);
  } else if (!TARGET) {
    // update_offroad.py creates the file early, with the MXGP/MX2/SX calendars:
    // keep what is there and fill in what is missing.
    const ready = JSON.parse(fs.readFileSync(calFile, 'utf8'));
    ready.series = ready.series || {};
    for (const [id, list] of Object.entries(calendar.series)) {
      if (!(ready.series[id] || []).length) ready.series[id] = list;
    }
    for (const key of ['motogp_rounds', 'motogp_tests']) {
      if (!(ready[key] || []).length) ready[key] = calendar[key];
    }
    fs.writeFileSync(calFile, dumpCalendar(ready));
    console.log(`✓ Completato data/calendars/${nextYear}.json (${gps.length} GP, ${f1.length} gare F1)`);
  }

  // 2. Empty the season-wide working files
  for (const cls of CLASSES) {
    for (const name of EVENT_FILES) {
      const file = path.join(ROOT, 'js', `${cls}_${name}.js`);
      if (!fs.existsSync(file)) continue;
      let src = emptyJsGlobals(fs.readFileSync(file, 'utf8'));
      if (name === 'event_data') {
        // update_event_data.py only fills GPs that already have an entry:
        // create an empty one for every GP of the new season.
        // From 2027: FP3 instead of the Practice, Sprint Qualifying, no Warm Up.
        const practice = nextYear >= 2027 ? ['fp1', 'fp2', 'fp3'] : ['fp1', 'pr', 'fp2'];
        const sessions = cls !== 'motogp' ? [...practice, 'q1', 'q2', 'grid', 'race']
          : nextYear >= 2027 ? [...practice, 'spq', 'q1', 'q2', 'grid', 'sprint', 'race']
            : [...practice, 'q1', 'q2', 'grid', 'sprint', 'wup', 'race'];
        const entries = fill => '{\n' + gps.map(ev => `    "${ev.short_name}": ` +
          JSON.stringify(Object.fromEntries(sessions.map(k => [k, fill])))).join(',\n') + '\n}';
        src = src.replace(/const STATIC_EVENT_DATA\s*=\s*\{\}/, 'const STATIC_EVENT_DATA = ' + entries([]))
                 .replace(/const SESSION_WEATHER_DATA\s*=\s*\{\}/, 'const SESSION_WEATHER_DATA = ' + entries(''));
      }
      fs.writeFileSync(file, src);
    }
    for (const sess of ['fp1', 'pr', 'fp2', 'fp3']) {
      for (const kind of ['stints', 'sectors', 'compact']) {
        const file = path.join(ROOT, 'data', `${cls}_${sess}_${kind}.json`);
        if (fs.existsSync(file)) fs.writeFileSync(file, '{}');
      }
    }
  }
  console.log('✓ File di lavoro delle pagine evento svuotati');

  // 3. Archive the old season's CSV exports
  const csvDir = path.join(ROOT, 'exports', 'csv');
  const archDir = path.join(csvDir, 'archive', String(season.year));
  if (!TARGET && fs.existsSync(csvDir)) {
    fs.mkdirSync(archDir, { recursive: true });
    for (const f of fs.readdirSync(csvDir)) {
      if (f.endsWith('.csv') && !f.startsWith('site_')) fs.copyFileSync(path.join(csvDir, f), path.join(archDir, f));
    }
    console.log(`✓ CSV ${season.year} copiati in exports/csv/archive/${season.year}/`);
  }

  // 4. Switch
  // The season that ends joins the archive of seasons in series_rollover.py, which
  // also keeps the season of each championship ("series").
  const archive = { ...(season.archive || {}) };
  delete archive[String(nextYear)];
  const switched = { ...season, year: nextYear, motogp_season_uuid: next.id, archive };
  if (TARGET) delete switched.series;   // temporary copy: every script works on that year
  fs.writeFileSync(SEASON_FILE, JSON.stringify(switched, null, 2) + '\n');
  console.log(`✓ data/season.json → ${nextYear}`);
}

main().catch(err => {
  console.warn('Controllo nuova stagione non riuscito (riprovo al prossimo run):', err.message);
});
