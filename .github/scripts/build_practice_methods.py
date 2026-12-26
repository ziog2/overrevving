#!/usr/bin/env python3
"""
Overrevving - how the riders and manufacturers of MotoGP, Moto2, Moto3 and WorldSBK work in practice before the races.

Writes data/practice_methods/<series>/<year>.json, read by practice.html and by export_sqlite.py.
Free practice sessions only (FP1, Practice, FP2; FP1-FP3 in WorldSBK and in MotoGP from 2027), dry ones (same rule as
build_forecast.py). Every number is an average per session, next to the average of the field in
the same sessions, so missing a GP does not change the comparison:
  laps, runs, longest     laps, runs and longest run in a session
  pace                    % of the laps in race pace runs (js/stint_classifier.js), the rest is time attack
  soft                    % of the laps on the soft rear, long runs (5+ laps) after FP1
  tested                  % of the GPs where the tyres of the race were used before in a long run of practice
  progress                places gained from FP1 to the starting grid
soft and tested only in MotoGP: the tyres of the other championships are not published.
"repeat" = how much a habit repeats: correlation between odd and even GPs (1 = always the same).

Usage: build_practice_methods.py [--all]
Season in progress at every run; past seasons when their file is missing or with --all.
"""

import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_forecast as fc  # noqa: E402

OUT = os.path.join(fc.DATA, "practice_methods")
MIN_GPS = 4                   # GPs needed to describe a rider; fewer only at the start of the season
METRICS = ("laps", "runs", "longest", "pace", "soft", "tested", "progress")
# What a clear difference from the others means (more, less). {d} = size of the difference
WORDS = {
    "laps": ("rides more than the others ({d} laps per session)", "rides less than the others ({d} laps per session)"),
    "runs": ("splits the session into more runs ({d} per session)", "splits the session into fewer runs ({d} per session)"),
    "longest": ("does longer runs ({d} laps on the longest one)", "keeps the runs short ({d} laps on the longest one)"),
    "pace": ("spends more laps on race pace ({d} points)", "puts the single fast lap first ({d} points of race pace laps)"),
    "soft": ("does the long runs on the soft rear more often ({d} points)", "prefers the harder rear tyres in the long runs ({d} points of soft)"),
    "tested": ("tries the race tyres in a long run more often than the others ({d} points)", "often races on tyres not tried in a long run ({d} points)"),
    "progress": ("moves up from FP1 to the grid ({d} places)", "is stronger in FP1 than on the grid ({d} places)"),
}


# Smaller differences than these are not worth a word
CLEAR = {"laps": 0.4, "runs": 0.15, "longest": 0.3, "pace": 4, "soft": 5, "tested": 8, "progress": 1}


def session_rows(event, doc):
    """(session, rider id, laps, runs, longest, pace %, soft %) of the dry practice sessions."""
    out = []
    for s in fc.PRACTICE:
        if s not in event.dry_sessions:
            continue
        stints = doc["globals"].get(f"EVENT_{s.upper()}_STINTS_DATA", {}).get(event.short) or {}
        for name, r in stints.items():
            runs = [x for x in r.get("runs") or [] if (x.get("lapsCount") or 0) > 0]
            laps = sum(x["lapsCount"] for x in runs)
            if laps < 3:
                continue
            typed = [x for x in runs if x.get("stintType") in ("PACE", "TA")]
            total = sum(x["lapsCount"] for x in typed)
            pace = 100 * sum(x["lapsCount"] for x in typed if x["stintType"] == "PACE") / total if total else None
            tyres = [t for t in event.tyres.get(s, {}).get(event.id(name), []) if t[2] >= 5 and t[1] in fc.COMPOUNDS]
            long_laps = sum(t[2] for t in tyres)
            soft = 100 * sum(t[2] for t in tyres if t[1] == "S") / long_laps if long_laps and s != "fp1" else None
            out.append((s, event.id(name), laps, len(runs), max(x["lapsCount"] for x in runs), pace, soft))
    return out


def collect(events):
    """Rows (GP number, session, group, metric, value, average of the field) for riders and makes."""
    rows = []
    for i, (event, doc) in enumerate(events):
        found = session_rows(event, doc)
        for s in {r[0] for r in found}:
            same = [r for r in found if r[0] == s]
            for k, metric in enumerate(("laps", "runs", "longest", "pace", "soft"), 2):
                known = [(r[1], float(r[k])) for r in same if r[k] is not None]
                if len(known) < 8:
                    continue
                mean = float(np.mean([v for _, v in known]))
                rows += [(i, s, n, metric, v, mean) for n, v in known]
        raced = event.race_tyres("race") if event.series.tyres else {}
        if raced and len({r[0] for r in found}) >= 2:
            tried = {n: any((t[0], t[1]) == raced[n] and t[2] >= 5 for s in fc.PRACTICE if s in event.dry_sessions
                            for t in event.tyres.get(s, {}).get(n, [])) for n in raced}
            mean = 100 * float(np.mean(list(tried.values())))
            rows += [(i, "race", n, "tested", 100.0 * v, mean) for n, v in tried.items()]
        quali = "sp" if event.series.id == "sbk" else "q"
        fp1, grid = event.places("fp1") if "fp1" in event.dry_sessions else {}, event.grid("race", (quali,))
        both = [n for n in fp1 if n in grid] if event.dry(quali) else []
        rows += [(i, "grid", n, "progress", float(fp1[n] - grid[n]), 0.0) for n in both]
    return rows


def halves(rows, who):
    """Correlation between the habits in odd and in even GPs."""
    a, b = {}, {}
    for i, _, n, _, v, mean in rows:
        (a if i % 2 else b).setdefault(who(n, i), []).append(v - mean)
    both = [k for k in a if k in b and k and len(a[k]) >= 3 and len(b[k]) >= 3]
    if len(both) < 8:
        return None
    x, y = ([float(np.mean(d[k])) for k in both] for d in (a, b))
    return round(float(np.corrcoef(x, y)[0, 1]), 2) if np.std(x) and np.std(y) else None


def describe(values, spread):
    """The three clearest habits in words."""
    diff = sorted(((abs(values[m][0] - values[m][1]) / spread[m], m) for m in values if spread.get(m)), reverse=True)
    out = []
    for z, m in diff[:3]:
        d = values[m][0] - values[m][1]
        size = f"{d:+.1f}" if m in ("laps", "runs", "longest", "progress") else f"{d:+.0f}"
        if z >= 0.8 and abs(d) >= CLEAR[m]:
            out.append(WORDS[m][0 if d > 0 else 1].format(d=size.replace("-", "\u2212")))
    if not out:
        return "Works like the average of the field."
    text = out[0] if len(out) == 1 else ", ".join(out[:-1]) + " and " + out[-1]
    return text[0].upper() + text[1:] + "."


def summarise(rows, who, min_gps):
    """group -> metrics [value, field], plan per session, text."""
    groups = {}
    for r in rows:
        g = who(r[2], r[0])
        if g:
            groups.setdefault(g, []).append(r)
    out = {}
    for g, rs in groups.items():
        gps = len({r[0] for r in rs if r[1] in fc.PRACTICE})
        if gps < min_gps:
            continue
        values = {}
        for m in METRICS:
            v = [(r[4], r[5]) for r in rs if r[3] == m]
            if v:
                values[m] = [round(float(np.mean([a for a, _ in v])), 1), round(float(np.mean([b for _, b in v])), 1)]
        plan = {}
        for s in fc.PRACTICE:
            v = {m: [r[4] for r in rs if r[1] == s and r[3] == m] for m in ("laps", "runs", "longest", "pace")}
            if v["laps"]:
                plan[s] = [round(float(np.mean(v[m])), 1) if v[m] else None for m in v]
        out[g] = {"gps": gps, "values": values, "plan": plan}
    spread = {m: float(np.std([g["values"][m][0] - g["values"][m][1] for g in out.values() if m in g["values"]])) for m in METRICS
              if any(m in g["values"] for g in out.values())}
    for g in out.values():
        g["text"] = describe(g["values"], spread)
    return out


def build(year, events):
    rows = collect(events)
    names, makes, last = {}, {}, {}
    for i, (event, _) in enumerate(events):
        names.update(event.names)
        for n, m in event.makers.items():
            makes[n, i] = last[n] = m
    raced = len({r[0] for r in rows})
    riders = summarise(rows, lambda n, i: n, min(MIN_GPS, max(1, raced)))
    makers = summarise(rows, lambda n, i: makes.get((n, i)), 1)
    field = {}
    for s in fc.PRACTICE:
        v = [[r[4] for r in rows if r[1] == s and r[3] == m] for m in ("laps", "runs", "longest", "pace")]
        if v[0]:
            field[s] = [round(float(np.mean(x)), 1) if x else None for x in v]
    return {
        "season": year, "gps": raced, "wet": sum(s in e.wet and e.done(s) for e, _ in events for s in fc.PRACTICE), "field": field,
        "repeat": {m: halves([r for r in rows if r[3] == m], lambda n, i: n) for m in METRICS},
        "makers": makers,
        "riders": {names[n]: {"maker": last.get(n), **r} for n, r in riders.items()},
    }


def run(series):
    current = series.current()
    events = fc.load_events(series)
    for year in sorted({e.year for e in events}):
        path = os.path.join(OUT, series.id, f"{year}.json")
        if year != current and os.path.exists(path) and "--all" not in sys.argv:
            continue
        season = []
        for e in events:
            if e.year == year:
                e.dry_sessions = {s for s in series.session_order(year) if e.done(s) and e.dry(s)}
                season.append((e, fc.read(os.path.join(fc.DATA, "rounds", str(year), series.id, f"{e.short}.json"))))
        doc = build(year, season)
        text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        if fc.read(path) != json.loads(text):
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                f.write(text)
            print(f"{series.label} practice methods {year}: {len(doc['riders'])} riders, {doc['gps']} GPs")


def main():
    for series in fc.SERIES.values():
        run(series)


if __name__ == "__main__":
    main()
