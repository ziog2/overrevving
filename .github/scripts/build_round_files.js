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

  const outDir = path.join(ROOT, 'data', 'rounds', YEAR, cls);
  const withResults = [];
  for (const [short, data] of Object.entries(perRound)) {
    if (writeIfChanged(path.join(outDir, short + '.json'), { year: Number(YEAR), cls, short, globals: data })) written++;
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
    globals: Object.keys(globals).sort(),
    rounds: Object.keys(perRound).sort(),
    withResults: withResults.sort(),
  })) written++;
  console.log(`✓ ${cls}: ${Object.keys(perRound).length} file per GP in data/rounds/${YEAR}/${cls}`);
}
console.log(written ? `${written} file aggiornati.` : 'Nessun file per GP cambiato.');
