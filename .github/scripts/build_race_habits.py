#!/usr/bin/env python3
"""
Overrevving - habits of the riders and manufacturers of MotoGP, Moto2, Moto3 and WorldSBK in the races, and how they go together.

Writes data/race_habits/<series>/<year>.json (riders and makes) and all.json (the numbers of all the
seasons together), read by practice.html and by export_sqlite.py. Dry races only (rules of
build_forecast.py). Runs after build_practice_methods.py, whose habits are used for the pairs.
  start        places gained on lap 1, beyond what grid and pace explain
  passing      % of the laps started less than 0.5s behind a rider that end ahead of that rider
  passed       % of the laps started less than 0.5s ahead of a rider that end behind that rider
  comeback     places gained after lap 1, beyond what the place at the end of lap 1 and pace explain
  race_quali   gap in qualifying minus gap in race pace, % of the lap (+ = stronger in the race)
  late         pace of the last quarter against the rest of the race, next to the others (+ = drops less)
  steady       usual variation between a lap and the average one, seconds
  traffic      % of the laps started less than 0.8s behind another rider
  speed        best top speed of the race, km/h more or less than the average
  out          % of the races not finished
  pace, finish gap to the average race pace (%) and average place when finishing
all.json:
  repeat    how much a habit repeats from a season to the next (correlation between riders)
  links     pairs of habits that go together: correlation between riders inside a season (r) and at the
            same race pace (alone), kept when the sign is the same in every season. sure = passes a 5%
            false discovery check on all the pairs; the others are only hints (0.3 or more at the same pace)
  facts     pole, first lap and winners; circuits   passing, retirements and pace drop track by track

Usage: build_race_habits.py. Files are written only when they change.
"""

import json
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_forecast as fc  # noqa: E402

OUT = os.path.join(fc.DATA, "race_habits")
METHODS = os.path.join(fc.DATA, "practice_methods")
CLOSE, TRAFFIC = 0.5, 0.8     # seconds
FULL = 16                     # races a season needs to count in the numbers of all the seasons (repeat, links)
METRICS = ("start", "passing", "passed", "comeback", "race_quali", "late", "steady", "traffic", "speed", "out", "pace", "finish")
RATES = ("passing", "passed", "traffic", "out")
PRACTICE = ("laps", "runs", "longest", "pace", "soft", "tested", "progress")
CENTRED = ("start", "comeback", "race_quali", "late", "speed", "pace")
DIGITS = {"start": 1, "comeback": 1, "race_quali": 2, "late": 2, "steady": 2, "pace": 2, "speed": 1, "finish": 1}
# Races or laps needed for a rider in a full season (fewer in a season just started)
NEEDED = {"passing": 40, "passed": 40, "traffic": 100, "out": 10}
# (more, less, smallest difference worth a word)
WORDS = {
    "start": ("gains places at the start ({d} places on lap 1)", "loses places at the start ({d} places on lap 1)", 0.5),
    "passing": ("passes easily when close ({d} points)", "struggles to pass when close ({d} points)", 2.5),
    "passed": ("is passed often ({d} points)", "is hard to pass ({d} points)", 3),
    "comeback": ("moves up after lap 1 ({d} places)", "drops back after lap 1 ({d} places)", 0.5),
    "race_quali": ("is stronger in the race than in qualifying ({d}% of the lap)", "is stronger in qualifying than in the race ({d}% of the lap)", 0.12),
    "late": ("keeps the pace at the end ({d}% of the lap)", "drops at the end ({d}% of the lap)", 0.08),
    "out": ("often does not finish ({d} points)", "nearly always finishes ({d} points)", 7),
}
# Pairs that measure the same thing, or are computed one from the other
SAME = [{"p_laps", "p_runs", "p_longest", "p_pace"}, {"pace", "finish", "race_quali"}, {"finish", "comeback", "start"},
        {"passing", "comeback"}, {"passed", "comeback"}, {"passing", "passed", "traffic"}, {"p_soft", "p_tested"}]


def order_of_laps(event, doc, session):
    """rider -> [(lap, place, seconds behind the rider ahead at the line)], lap by lap; the gap is None for the leader."""
    g = doc["globals"]
    if event.series.id == "sbk":
        chart, times = (((g.get(k) or {}).get(event.short) or {}).get(session) or {} for k in ("EVENT_RACE_CHART_DATA", "EVENT_RACE_LAPS_DATA"))
    else:
        chart = ((g.get("EVENT_LAP_CHARTS_DATA") or {}).get("RAC" if session == "race" else "SPR") or {}).get(event.short) or {}
        times = (g.get("EVENT_LAPS_DATA" if session == "race" else "EVENT_SPR_LAPS_DATA") or {}).get(event.short) or {}
    total, laps = {}, {}
    for name, rows in times.items():
        t, n = 0.0, event.id(name)
        for i, lp in enumerate(rows, 1):
            sec = fc.seconds(lp.get("time"))
            if not sec or lp.get("lap") != i:
                break
            t += sec
            total[n, i] = t
            laps[n, i] = sec
    place = {(event.id(name), i): p for name, ps in (chart.get("riders") or {}).items() for i, p in enumerate(ps, 1) if p and (event.id(name), i) in total}
    at = {(i, p): n for (n, i), p in place.items()}
    return place, at, total, laps


def race_rows(event, doc, session):
    """Rows (rider, metric, value, weight) of a dry race, and its numbers for the circuit."""
    stats, gap = event.stats[session], event.pace[session]
    place, at, total, laps = order_of_laps(event, doc, session)
    dist = max((r.get("laps") or 0 for r in stats.values()), default=0)
    out, close, passes = [], 0, 0
    for (n, i), p in place.items():
        ahead = at.get((i, p - 1))
        if i >= dist or not ahead:
            continue
        behind = total[n, i] - total[ahead, i]
        if behind < 0:
            continue
        out.append((n, "traffic", 100.0 * (behind < TRAFFIC), 1))
        after, other = place.get((n, i + 1)), place.get((ahead, i + 1))
        if behind < CLOSE and after and other:            # both still running: a retirement is not a pass
            out += [(n, "passing", 100.0 * (after < other), 1), (ahead, "passed", 100.0 * (after < other), 1)]
            close += 1
            passes += after < other
    drop = {}
    for n in gap:
        mine = {i: s for (m, i), s in laps.items() if m == n and i > 1}
        mid = float(np.median(list(mine.values()))) if mine else 0
        end = [s for i, s in mine.items() if i > dist * 0.75 and s < mid * 1.03]
        rest = [s for i, s in mine.items() if i <= dist * 0.75 and s < mid * 1.03]
        if len(end) >= 3 and len(rest) >= 3:
            drop[n] = (float(np.median(end)) / float(np.median(rest)) - 1) * 100
    usual = float(np.median(list(drop.values()))) if len(drop) >= 8 else None
    if usual is not None:
        out += [(n, "late", usual - v, 1) for n, v in drop.items()]
    speeds = [r["topSpeed"] for r in stats.values() if r.get("topSpeed")]
    for n, r in stats.items():
        done = fc.finish(r)
        out.append((n, "out", 100.0 * (not done), 1))
        if done:
            out.append((n, "finish", float(done), 1))
        if r.get("topSpeed"):
            out.append((n, "speed", r["topSpeed"] - float(np.median(speeds)), 1))
        if n in gap:
            out.append((n, "pace", gap[n], 1))
            if r.get("paceStd") and done:
                out.append((n, "steady", r["paceStd"], 1))
    quali = {}
    for s in ("q1", "q2", "sp"):
        for n, t in event.laps.get(s, {}).items():
            quali[n] = min(t, quali.get(n, t))
    if len(quali) >= 8 and event.dry("sp" if event.series.id == "sbk" else "q"):
        mid = float(np.median(list(quali.values())))
        both = {n: (t / mid - 1) * 100 - gap[n] for n, t in quali.items() if n in gap}
        usual_gap = float(np.median(list(both.values()))) if both else 0
        out += [(n, "race_quali", float(np.clip(v - usual_gap, -2.5, 2.5)), 1) for n, v in both.items()]
    return out, {"close": close, "passes": int(passes), "drop": usual, "starters": len(stats), "out": sum(not fc.finish(r) for r in stats.values())}


def average(rows, metric, needed):
    v = [r[3] for r in rows if r[2] == metric]
    return float(np.mean(v)) if len(v) >= needed else None


def correlation(x, y):
    x, y = np.asarray(x, float), np.asarray(y, float)
    return float(np.corrcoef(x, y)[0, 1]) if len(x) >= 8 and x.std() and y.std() else None


def describe(values, spread):
    """The three clearest habits in words."""
    found = []
    for m, (more, less, clear) in WORDS.items():
        if m in values and spread.get(m):
            d = values[m][0] - values[m][1]
            if abs(d) >= clear and abs(d) >= 0.8 * spread[m]:
                size = f"{d:+.{0 if m in RATES else DIGITS[m]}f}".replace("-", "\u2212")
                found.append((abs(d) / spread[m], (more if d > 0 else less).format(d=size)))
    text = [t for _, t in sorted(found, reverse=True)[:3]]
    if not text:
        return "Races like the average of the field."
    text = text[0] if len(text) == 1 else ", ".join(text[:-1]) + " and " + text[-1]
    return text[0].upper() + text[1:] + "."


def summarise(rows, who, races):
    """group -> races and [value, field] of every habit."""
    for m in CENTRED:                                     # places, gaps: 0 = the average of this season
        mean = average(rows, m, 1) or 0
        rows = [(i, n, k, v - mean if k == m else v) for i, n, k, v in rows]
    share = min(1.0, races / 40)
    field = {m: average(rows, m, 1) for m in METRICS}
    groups, out = {}, {}
    for r in rows:
        g = who(r[1], r[0])
        if g:
            groups.setdefault(g, []).append(r)
    for g, rs in groups.items():
        n = len({r[0] for r in rs if r[2] == "out"})
        if n < max(2, 8 * share):
            continue
        values = {}
        for m in METRICS:
            v = average(rs, m, max(2, NEEDED.get(m, 7) * share))
            if v is not None:
                values[m] = [round(v, DIGITS.get(m, 0)) + 0.0, round(field[m], DIGITS.get(m, 0)) + 0.0]
        out[g] = {"races": n, "values": values}
    spread = {m: float(np.std([g["values"][m][0] for g in out.values() if m in g["values"]])) for m in METRICS if any(m in g["values"] for g in out.values())}
    for g in out.values():
        g["text"] = describe(g["values"], spread)
    return out


# ---------------------------------------------------------------- all the seasons together

def table_of(docs, methods=None):
    """(season, rider) -> metric -> difference from the average rider of that season; practice habits start with p_
    (methods = folder of their files)."""
    raw = {}
    for year, doc in docs.items():
        for n, g in doc["riders"].items():
            for m, v in g["values"].items():
                raw.setdefault((year, n), {})[m] = v[0]
        practice = fc.read(os.path.join(methods, f"{year}.json"), {}) if methods else {}
        for n, g in (practice.get("riders") or {}).items():
            for m, v in g["values"].items():
                raw.setdefault((year, n), {})["p_" + m] = v[0] - v[1]
    out = {}
    for m in METRICS + tuple("p_" + p for p in PRACTICE):
        for year in docs:
            now = {k: v[m] for k, v in raw.items() if k[0] == year and m in v}
            mean = float(np.mean(list(now.values()))) if now else 0
            for k, v in now.items():
                out.setdefault(k, {})[m] = v - mean
    return out


def repeats(table, metric):
    """Same riders in consecutive seasons: correlation, pairs, correlation without the rider who counts most."""
    pairs = [(n, v[metric], table[y + 1, n][metric]) for (y, n), v in table.items() if metric in v and metric in table.get((y + 1, n), {})]
    if len(pairs) < 12:
        return None
    r = correlation(*zip(*[p[1:] for p in pairs]))
    without = [correlation(*zip(*[p[1:] for p in pairs if p[0] != n])) for n in {p[0] for p in pairs}]
    return None if r is None or None in without else [round(r, 2), len(pairs), round(min(without), 2)]


def links(table):
    names = [m for m in METRICS if m != "finish"] + ["p_" + p for p in PRACTICE]      # finish says the same as pace
    found = []
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            if any({a, b} <= s for s in SAME):
                continue
            keys = [k for k, v in table.items() if a in v and b in v and "pace" in v]
            riders = len({n for _, n in keys})
            if riders < 15:
                continue
            x, y, z = ([table[k][m] for k in keys] for m in (a, b, "pace"))
            r = correlation(x, y)
            if r is None:
                continue
            seasons = [correlation(*zip(*[(table[k][a], table[k][b]) for k in keys if k[0] == year])) for year in sorted({k[0] for k in keys})
                       if sum(k[0] == year for k in keys) >= 12]
            alone = None
            if "pace" not in (a, b):
                ra, rb = correlation(x, z), correlation(y, z)
                alone = (r - ra * rb) / math.sqrt((1 - ra ** 2) * (1 - rb ** 2))
            # The same rider in three seasons is not three riders: the check counts the riders
            p = math.erfc(abs(math.atanh(max(-0.999, min(0.999, r if alone is None else alone)))) * math.sqrt(riders - 3) / math.sqrt(2))
            found.append({"a": a, "b": b, "r": round(r, 2), "alone": None if alone is None else round(alone, 2),
                          "seasons": [None if s is None else round(s, 2) for s in seasons], "riders": riders, "p": p})
    found.sort(key=lambda f: f["p"])
    last = max((i for i, f in enumerate(found, 1) if f["p"] <= 0.05 * i / len(found)), default=0)
    for i, f in enumerate(found):
        f["sure"] = i < last
    keep = [f for f in found if len(f["seasons"]) >= 2 and all(s is not None and s * f["r"] > 0 for s in f["seasons"])
            and (f["sure"] or (f["alone"] is not None and f["alone"] * f["r"] > 0 and abs(f["alone"]) >= 0.3))]
    keep.sort(key=lambda f: (not f["sure"], -abs(f["r"])))
    return len(found), [{k: v for k, v in f.items() if k != "p"} for f in keep]


def facts_of(races, session):
    """Pole, first lap and winner, in the dry races where all of them are known."""
    c = dict.fromkeys(("races", "pole", "lap1", "lap1_top3", "front_row", "grid_out"), 0)
    for event, s in races:
        if s != session:
            continue
        won = next((r for r in event.stats[s].values() if fc.finish(r) == 1), None)
        if not won or not won.get("grid") or not won.get("lap1Pos"):
            continue
        c["races"] += 1
        c["pole"] += won["grid"] == 1
        c["lap1"] += won["lap1Pos"] == 1
        c["lap1_top3"] += won["lap1Pos"] <= 3
        c["front_row"] += won["grid"] <= 3
        c["grid_out"] += won["grid"] > 6
    return c


def write(series, name, doc):
    path = os.path.join(OUT, series, name)
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    if fc.read(path) == json.loads(text):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"Race habits: {series}/{name} updated")


def run(series):
    races, rows, tracks = [], [], {}
    makes, names, starts, comebacks = {}, {}, [], []
    for event in fc.load_events(series):
        doc = fc.read(os.path.join(fc.DATA, "rounds", str(event.year), series.id, f"{event.short}.json"))
        names.update(event.names)
        for s in series.races:
            if not event.pace[s]:
                continue
            i = len(races)
            races.append((event, s))
            found, track = race_rows(event, doc, s)
            rows += [(i, *r[:3]) for r in found]
            for n, m in event.makers.items():
                makes[n, i] = m
            a, b = fc.habit_rows(event, s)
            starts += [(i, r) for r in a]
            comebacks += [(i, r) for r in b]
            t = tracks.setdefault(event.track, {"races": 0, "close": 0, "passes": 0, "starters": 0, "out": 0, "drop": []})
            t["races"] += 1
            for k in ("close", "passes", "starters", "out"):
                t[k] += track[k]
            if s != "sprint" and s != "spr" and track["drop"] is not None:
                t["drop"].append(track["drop"])
    for metric, data in (("start", starts), ("comeback", comebacks)):
        if len(data) >= 60:
            usual = fc.expected([r for _, r in data])
            rows += [(i, n, metric, usual(x) - place) for i, (n, x, place) in data]
    docs = {}
    for year in sorted({e.year for e, _ in races}):
        ids = {i for i, (e, _) in enumerate(races) if e.year == year}
        mine = [r for r in rows if r[0] in ids]
        last = {n: m for (n, i), m in sorted(makes.items(), key=lambda t: t[0][1]) if i in ids}
        riders = summarise(mine, lambda n, i: n, len(ids))
        docs[year] = {"season": year, "races": len(ids), "makers": summarise(mine, lambda n, i: makes.get((n, i)), len(ids)),
                      "riders": {names[n]: {"maker": last.get(n), **g} for n, g in riders.items()},
                      "facts": {s: facts_of([races[i] for i in ids], s) for s in series.races}}
        write(series.id, f"{year}.json", docs[year])
    circuit = {fc.SAME_TRACK.get(gp["short"], gp["short"]): gp["circuit"] for year in docs for gp in fc.rounds_of(series, year)}
    table = table_of({y: d for y, d in docs.items() if d["races"] >= FULL}, os.path.join(METHODS, series.id))
    tested, kept = links(table)
    # First and last race of the weekend won by the same rider
    won = {(e.year, e.short, s): next((n for n, r in e.stats[s].items() if fc.finish(r) == 1), None) for e, s in races}
    one, two = series.races[0], series.races[-1]
    same = [won[y, gp, one] == w for (y, gp, s), w in won.items() if one != two and s == two and (y, gp, one) in won]
    write(series.id, "all.json", {
        "seasons": list(docs), "races": len(races), "facts": {s: facts_of(races, s) for s in series.races},
        "same_winner": [sum(same), len(same)],
        "repeat": {m: repeats(table, m) for m in METRICS + tuple("p_" + p for p in PRACTICE)},
        "tested": tested, "links": kept,
        "circuits": {k: {"name": circuit.get(k, k), "races": t["races"], "passing": round(100 * t["passes"] / t["close"], 1) if t["close"] >= 100 else None,
                         "out": round(100 * t["out"] / t["starters"], 1),
                         "drop": round(float(np.mean(t["drop"])), 2) if t["drop"] else None} for k, t in tracks.items()},
    })


def main():
    for series in fc.SERIES.values():
        run(series)


if __name__ == "__main__":
    main()
