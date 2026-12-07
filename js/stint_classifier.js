// Practice stint classification: race-pace run, time attack or other.
// One copy shared by the event pages (browser) and build_round_files.js (Node),
// which stores the result in data/rounds/<year>/<class>/<GP>.json as
// runs[].stintType so the database export gets the same value as the charts.
//
//   PACE  a run with a long stretch of steady laps (race simulation, long run)
//   TA    a short push close to the rider's best of the session (1-3 push laps,
//         also push - cool lap - push), or the final short run of Practice (PR),
//         where riders chase the Q2 cut with several fast laps on new tyres
//   OTHER no proper timed lap: out/in laps, practice starts, pit-lane checks
//
// Thresholds are relative to lap length, so they work the same on short and
// long tracks and in every class.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StintClassifier = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NEAR_PB = 1.006;      // run best within 0.6% of the session best -> attack pace
  const PUSH_BAND = 1.008;    // laps within 0.8% of the run best count as push laps
  const STEADY_BAND = 1.015;  // laps within 1.5% of the run median count as steady
  const MAX_LAP = 1.12;       // slower than 112% of the session best: not a timed lap

  // Timed laps of a run, in order: no out-lap (first lap of the run), no in-lap.
  // sectorLaps: the run's laps from the sectors data ({sec, pit}), when known.
  function timedLaps(run, sectorLaps) {
    if (Array.isArray(sectorLaps) && sectorLaps.length) {
      return sectorLaps.slice(1).filter(l => l && !l.pit && l.sec > 0).map(l => l.sec);
    }
    return (run.flying || []).filter(s => s > 0);
  }

  function median(a) {
    const s = a.slice().sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // runs: the rider's runs of one session, in order.
  // opts.session: 'fp1' | 'pr' | 'fp2' | 'test'
  // opts.sectorLaps(run, index): optional, the run's laps in order ({sec, pit}).
  function classifyRuns(runs, opts) {
    if (!runs || !runs.length) return [];
    opts = opts || {};
    const session = String(opts.session || '').toLowerCase();
    const raw = runs.map((r, i) => timedLaps(r, opts.sectorLaps ? opts.sectorLaps(r, i) : null));
    const all = [].concat(...raw);
    const pb = all.length ? Math.min(...all) : 0;
    const n = runs.length;

    return runs.map((r, i) => {
      let type = r.stintType;
      if (type !== 'PACE' && type !== 'TA' && type !== 'OTHER') {
        const fl = pb ? raw[i].filter(s => s <= pb * MAX_LAP) : [];
        type = classifyOne(fl, pb, session === 'pr' && i >= n - 2 && fl.length <= 6);
      }
      return { ...r, stintType: type, isTA: type === 'TA', isOther: type === 'OTHER' };
    });
  }

  function classifyOne(fl, pb, lateQualiRun) {
    const k = fl.length;
    if (!k) return 'OTHER';
    const best = Math.min(...fl);
    const med = median(fl);
    const push = fl.filter(s => s <= best * PUSH_BAND).length;
    const steady = fl.filter(s => s <= med * STEADY_BAND).length;
    if (k >= 6 && steady >= 5 && !lateQualiRun) return 'PACE';
    if (best <= pb * NEAR_PB && (push <= 3 || lateQualiRun)) return 'TA';
    if (k <= 1) return 'OTHER';
    return 'PACE';
  }

  const COLORS = { PACE: '#a855f7', TA: '#ff7a00', OTHER: '#6b7280' };
  const LABELS = { PACE: 'Pace', TA: 'Time Attack', OTHER: 'Other' };

  return { classifyRuns, timedLaps, COLORS, LABELS };
});
