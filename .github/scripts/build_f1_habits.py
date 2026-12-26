#!/usr/bin/env python3
"""
Overrevving - habits of F1 drivers and teams in Sprint and race, and how they go together.

Writes data/race_habits/f1/<year>.json (drivers and teams) and all.json (all the seasons together),
in the format of build_race_habits.py, whose sums are used; read by f1_habits.html and export_f1.py.
Dry races only. Runs after build_f1_event_stats.py.
  start        places gained on lap 1, beyond what grid and pace explain
  passing      % of the laps started less than 1s behind a car that end ahead of it
  passed       % of the laps started less than 1s ahead of a car that end behind it
  comeback     places gained after lap 1, beyond what the place at the end of lap 1 and pace explain
  race_quali   gap in qualifying minus gap in race pace, % of the lap (+ = stronger in the race)
  late         pace of the last third against the rest of the race, next to the others (+ = drops less)
  steady       usual variation between a clean lap and the average one, seconds
  traffic      % of the laps started less than 1.5s behind another car
  stop         seconds stationary at the pit stops (slow ones count as 6)
  speed        best top speed of the race, km/h more or less than the usual one
  out          % of the races not finished
  pace, finish gap to the average race pace (%) and average place when finishing
Laps under safety car, virtual safety car or red flag and those with a pit stop do not count as passes.

Usage: build_f1_habits.py. Files are written only when they change.
"""

import os

import numpy as np

import build_f1_forecast as f1
import build_race_habits as rh

rh.OUT = os.path.join(f1.DATA, "race_habits", "f1")
rh.METHODS = os.path.join(rh.OUT, "none")          # no practice habits for F1
rh.PRACTICE = ()
rh.METRICS = ("start", "passing", "passed", "comeback", "race_quali", "late", "steady", "traffic", "stop", "speed", "out", "pace", "finish")
rh.DIGITS = {**rh.DIGITS, "stop": 2}
rh.NEEDED = {"passing": 60, "passed": 60, "traffic": 100, "out": 10, "stop": 10}
rh.WORDS = {
    **rh.WORDS,
    "passing": ("passes easily when close ({d} points)", "struggles to pass when close ({d} points)", 2),
    "passed": ("is passed often ({d} points)", "is hard to pass ({d} points)", 2),
    "stop": ("has slow pit stops ({d}s)", "has quick pit stops ({d}s)", 0.15),
}
rh.SAME = rh.SAME + [{"passing", "start"}]
FULL = rh.FULL
CLOSE, TRAFFIC, SLOW = 1.0, 1.5, 6.0


def expected(rows):
    """Place explained by the numbers of the driver: linear fit on all the races."""
    x = np.array([[1.0, *a] for _, a, _ in rows])
    w = np.linalg.lstsq(x, np.array([p for _, _, p in rows], float), rcond=None)[0]
    return lambda a: float(np.dot(w, [1.0, *a]))


def race_rows(event, code):
    """Rows (driver, metric, value) of a dry race, the rows of starts and comebacks, and the numbers of the circuit."""
    st, doc = event.stats[code], event.doc[code]
    drivers, name = event.rows[code], {n: d["c"] for n, d in doc["drivers"].items()}
    out, starts, comebacks, close, passes = [], [], [], 0, 0
    place, gap, speeds = {}, {}, {}
    pit = {(name.get(n), p[0]) for n, ps in doc["pits"].items() for p in ps}
    quiet = {i for _, a, b in st.get("neutral") or [] for i in range(a, b + 2)}
    for n, laps in doc["laps"].items():
        c = name.get(n)
        tops = [lp[7] for lp in laps if lp[7] and lp[7] < 400]
        if len(tops) >= 5:
            speeds[c] = max(tops)
        for lp in laps:
            if lp[9]:
                place[c, lp[0]] = lp[9]
            if isinstance(lp[10], (int, float)):
                gap[c, lp[0]] = lp[10]
    at = {(i, p): c for (c, i), p in place.items()}
    for (c, i), p in place.items():
        ahead = at.get((i, p - 1))
        if not ahead or i + 1 in quiet or i in quiet or (c, i) not in gap or (ahead, i) not in gap:
            continue
        behind = gap[c, i] - gap[ahead, i]
        after, other = place.get((c, i + 1)), place.get((ahead, i + 1))
        if behind < 0 or not after or not other:
            continue
        out.append((c, "traffic", 100.0 * (behind < TRAFFIC)))
        if behind < CLOSE and not {(c, i), (ahead, i), (c, i + 1), (ahead, i + 1)} & pit:
            out += [(c, "passing", 100.0 * (after < other)), (ahead, "passed", 100.0 * (after < other))]
            close += 1
            passes += after < other
    pace = {c: r["pace"] for c, r in drivers.items() if r.get("pace")}
    mid = float(np.median(list(pace.values()))) if len(pace) >= 8 else None
    rel = {c: float(np.clip((v / mid - 1) * 100, -f1.CAP, f1.CAP)) for c, v in pace.items()} if mid else {}
    order = dict(zip(rel, f1.places(list(rel.values()))))
    late = {}
    for c, r in drivers.items():
        done = f1.finish(r)
        out.append((c, "out", 100.0 * (r["status"] == "Retired")))
        if done:
            out.append((c, "finish", float(done)))
        if c in rel:
            out.append((c, "pace", rel[c]))
            if r.get("std") and done:
                out.append((c, "steady", min(r["std"], 3.0)))
            parts = r.get("parts") or []
            if len(parts) == 3 and all(parts):
                late[c] = (parts[2] / ((parts[0] + parts[1]) / 2) - 1) * 100
            first = place.get((c, 1))
            if first and r.get("grid"):
                starts.append((c, (r["grid"], order[c]), first))
            if first and done:
                comebacks.append((c, (first, order[c]), done))
    usual = float(np.median(list(late.values()))) if len(late) >= 8 else None
    if usual is not None:
        out += [(c, "late", float(np.clip(usual - v, -2, 2))) for c, v in late.items()]
    if len(speeds) >= 8:
        m = float(np.median(list(speeds.values())))
        out += [(c, "speed", v - m) for c, v in speeds.items()]
    red = {(str(a), b) for a, b in (x[:2] for x in st.get("redStops") or [])}
    for n, ps in doc["pits"].items():
        out += [(name.get(n), "stop", min(p[2], SLOW)) for p in ps if p[2] and p[2] > 1 and (n, p[0]) not in red]
    quali = event.lap.get(f1.QUALI[code]) or {}
    both = {c: quali[c] - rel[c] for c in rel if c in quali}
    if len(both) >= 8:
        m = float(np.median(list(both.values())))
        out += [(c, "race_quali", float(np.clip(v - m, -2.5, 2.5))) for c, v in both.items()]
    return [r for r in out if r[0]], starts, comebacks, {"close": close, "passes": int(passes), "starters": len(drivers), "drop": usual,
                                                         "out": sum(r["status"] == "Retired" for r in drivers.values())}


def facts_of(races, code):
    c = dict.fromkeys(("races", "pole", "lap1", "lap1_top3", "front_row", "grid_out"), 0)
    for event, k, lap1 in races:
        won = next((r for r in event.rows[k].values() if f1.finish(r) == 1), None)
        if k != code or not won or not won.get("grid") or not lap1.get(won["code"]):
            continue
        first = lap1[won["code"]]
        c["races"] += 1
        c["pole"] += won["grid"] == 1
        c["lap1"] += first == 1
        c["lap1_top3"] += first <= 3
        c["front_row"] += won["grid"] <= 2
        c["grid_out"] += won["grid"] > 6
    return c


def main():
    races, rows, tracks, teams, starts, comebacks = [], [], {}, {}, [], []
    names, colours, circuit = {}, {}, {}
    for path in sorted(os.listdir(os.path.join(f1.DATA, "f1"))):
        if path.endswith("_season.json"):
            season = f1.read(os.path.join(f1.DATA, "f1", path))
            names.update({d["code"]: f"{d['first']} {d['last']}" for d in season["drivers"]})
            colours[season["season"]] = {t["id"]: [t["name"], t.get("col")] for t in season["teams"]}
            circuit.update({r["circuitId"]: r["circuit"] for r in season["rounds"]})
    for event in f1.load_events():
        for code in ("S", "R"):
            st = event.stats.get(code) or {}
            if code not in event.rows or code not in event.doc or (st.get("kpi") or {}).get("rain"):
                continue
            i = len(races)
            found, a, b, track = race_rows(event, code)
            lap1 = {event.doc[code]["drivers"][n]["c"]: lp[9] for n, laps in event.doc[code]["laps"].items() for lp in laps if lp[0] == 1 and lp[9]}
            races.append((event, code, lap1))
            rows += [(i, *r) for r in found]
            starts += [(i, *r) for r in a]
            comebacks += [(i, *r) for r in b]
            for c, r in event.rows[code].items():
                teams[c, i] = r.get("tid")
            t = tracks.setdefault(event.circuit, {"races": 0, "close": 0, "passes": 0, "starters": 0, "out": 0, "drop": []})
            t["races"] += 1
            for k in ("close", "passes", "starters", "out"):
                t[k] += track[k]
            if code == "R" and track["drop"] is not None:
                t["drop"].append(track["drop"])
    for metric, data in (("start", starts), ("comeback", comebacks)):
        if len(data) >= 60:
            usual = expected([r[1:] for r in data])
            rows += [(i, c, metric, usual(a) - p) for i, c, a, p in data]
    docs = {}
    for year in sorted({e.year for e, _, _ in races}):
        ids = {i for i, r in enumerate(races) if r[0].year == year}
        mine = [r for r in rows if r[0] in ids]
        last = {c: t for (c, i), t in sorted(teams.items(), key=lambda x: x[0][1]) if i in ids}
        riders = rh.summarise(mine, lambda c, i: c, len(ids))
        label = {t: v[0] for t, v in colours[year].items()}
        docs[year] = {
            "season": year, "races": len(ids), "colours": {v[0]: [t, v[1]] for t, v in colours[year].items()},
            "makers": {label.get(t, t): g for t, g in rh.summarise(mine, lambda c, i: teams.get((c, i)), len(ids)).items()},
            "riders": {names.get(c, c): {"maker": label.get(last.get(c)), "code": c, **g} for c, g in riders.items()},
            "facts": {s: facts_of([races[i] for i in ids], k) for s, k in (("sprint", "S"), ("race", "R"))}}
        for g in list(docs[year]["riders"].values()):
            g["values"].pop("stop", None)               # work of the team, not of the driver
            g["text"] = rh.describe(g["values"], spread(docs[year]["riders"]))
        rh.write(f"{year}.json", docs[year])
    table = rh.table_of({y: d for y, d in docs.items() if d["races"] >= FULL})
    tested, kept = rh.links(table)
    team_table = rh.table_of({y: {"riders": {d["colours"][n][0]: g for n, g in d["makers"].items() if n in d["colours"]}} for y, d in docs.items() if d["races"] >= FULL})
    won = {(e.year, e.round, k): next((c for c, r in e.rows[k].items() if f1.finish(r) == 1), None) for e, k, _ in races}
    both = [(won[y, n, "S"], w) for (y, n, k), w in won.items() if k == "R" and won.get((y, n, "S"))]
    rh.write("all.json", {
        "seasons": list(docs), "races": len(races), "facts": {s: facts_of(races, k) for s, k in (("sprint", "S"), ("race", "R"))},
        "same_winner": [sum(a == b for a, b in both), len(both)],
        "repeat": {m: rh.repeats(team_table if m == "stop" else table, m) for m in rh.METRICS},
        "tested": tested, "links": kept,
        "circuits": {k: {"name": circuit.get(k, k), "races": t["races"], "passing": round(100 * t["passes"] / t["close"], 1) if t["close"] >= 100 else None,
                         "out": round(100 * t["out"] / t["starters"], 1),
                         "drop": round(float(np.mean(t["drop"])), 2) if t["drop"] else None} for k, t in tracks.items()},
    })


def spread(groups):
    return {m: float(np.std([g["values"][m][0] for g in groups.values() if m in g["values"]])) for m in rh.METRICS if any(m in g["values"] for g in groups.values())}


if __name__ == "__main__":
    main()
