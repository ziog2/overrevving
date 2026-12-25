#!/usr/bin/env python3
"""
Overrevving - forecast of the F1 Sprint and race, updated after every completed session.

Writes data/forecast/f1/<year>/<NN>.json, read by js/f1_event.js (tab "Forecast") and by
export_f1.py. Every forecast only uses what was known at that moment: the races already run give
the weights, the sessions of the weekend up to that stage give the numbers.

  form    race pace of the driver in the last races, gap to the best (recent races count more)
  car     the same for the two cars of the team
  lap     best lap of the weekend so far, gap to the best (practice, and Sprint Qualifying for the race)
  long    pace of the long runs of practice and of the Sprint, against the field
  quali   gap in the qualifying of that race
  grid    place in that qualifying: penalties given later are not in the data before the race

Each number becomes a place in the field (square root: from 1st to 2nd counts more than from 15th to
16th), and a ridge regression gives the weight of each one. Tried without gain: usual starts of the
driver, circuits, a longer or shorter form.
Wet practice sessions are left out. Chances come from the errors made and the retirements in
the races before.

Usage: build_f1_forecast.py [--all] [--report]. Without --all a GP older than 7 days is not touched.
"""

import collections
import datetime as dt
import glob
import json
import os
import sys

import numpy as np

BASE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.path.join(BASE, "data")
OUT = os.path.join(DATA, "forecast", "f1")
QUALI = {"R": "Q", "S": "SQ"}
FORM_RACES, FORM_DECAY = 8, 0.8
CARRY = 3                 # races of the season before that still count at the start of a season
CAP = 4.0                 # % of the lap: a slower race has other reasons
RIDGE = 5.0
MIN_RACES = 10            # races needed before the first forecast
FROZEN_DAYS = 7
DRAWS = 4000
RECENT = 24               # races for the usual error of a forecast
BEFORE = ("form", "car", "lap", "long")
AFTER = BEFORE + ("quali", "grid")


def read(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def seconds(text):
    try:
        return sum(float(v) * 60 ** i for i, v in enumerate(reversed(str(text).split(":"))))
    except ValueError:
        return None


def gaps(times):
    """driver -> % slower than the best; nothing with too few drivers."""
    if len(times) < 8:
        return {}
    best = min(times.values())
    return {k: min((v / best - 1) * 100, 2 * CAP) for k, v in times.items()}


def finish(row):
    return row["pos"] if row.get("pos") and row.get("status") != "Retired" else None


class Event:
    """A Grand Prix: numbers of every session, by driver code."""

    def __init__(self, season, info, doc, stats):
        self.year, self.round = season["season"], info["round"]
        self.date, self.circuit = info["date"], info["circuitId"]
        self.order = [c for c in sorted(info["sessions"], key=lambda c: info["sessions"][c])]
        ids = {d["id"]: d["code"] for d in season["drivers"]}
        teams = {d["code"]: d.get("team") for d in season["drivers"]}
        self.doc = {s["code"]: s for s in (doc or {}).get("sessions", [])}
        self.stats = (stats or {}).get("sessions", {})
        self.done, self.wet = set(), []
        self.lap, self.long, self.grid, self.rows, self.pace, self.team = {}, {}, {}, {}, {}, dict(teams)
        results = season["results"].get(str(self.round)) or {}
        for code in self.order:
            s, st = self.doc.get(code), self.stats.get(code) or {}
            rain = bool(((s or {}).get("weather") or {}).get("rain"))
            if code in QUALI:
                rows = st.get("drivers") or []
                if rows:
                    self.done.add(code)
                    self.rows[code] = {r["code"]: r for r in rows}
                    self.team.update({r["code"]: r["tid"] for r in rows if r.get("tid")})
                    self.pace[code] = {k: min(v, CAP) for k, v in gaps({r["code"]: r["pace"] for r in rows if r.get("pace")}).items()}
                    if not rain:
                        self.long[code] = self.pace[code]
                continue
            if code in QUALI.values():
                best, place = {}, {}
                for r in results.get(code) or []:
                    t = [x for x in map(seconds, filter(None, r[3:6])) if x]
                    place[ids.get(r[1])] = r[0]
                    if t:
                        best[ids.get(r[1])] = min(t)
                if not place and s:
                    names = {n: d["c"] for n, d in s["drivers"].items()}
                    for r in s.get("result") or []:
                        t = [x for x in (r["time"] if isinstance(r.get("time"), list) else [r.get("time")]) if isinstance(x, (int, float)) and 0 < x < 300]
                        if r.get("p"):
                            place[names.get(str(r["d"]))] = r["p"]
                        if t:
                            best[names.get(str(r["d"]))] = min(t)
                if len(place) >= 8:
                    self.done.add(code)
                    self.grid[code] = place
                    self.lap[code] = gaps(best)
                continue
            if not s or not s.get("result"):
                continue
            self.done.add(code)
            if rain:
                self.wet.append(code)
                continue
            names = {n: d["c"] for n, d in s["drivers"].items()}
            self.lap[code] = gaps({names[str(r["d"])]: r["time"] for r in s["result"] if isinstance(r.get("time"), (int, float)) and 0 < r["time"] < 300 and str(r["d"]) in names})
            runs = {}
            for x in st.get("stints") or []:
                runs[x["code"]] = min(x["pace"], runs.get(x["code"], 999))
            if len(runs) >= 8:
                mid = float(np.median(list(runs.values())))
                self.long[code] = {k: max(-CAP, min(CAP, (v / mid - 1) * 100)) for k, v in runs.items()}

    def stages(self, target):
        """Stages of the weekend with something to say on that race: '' = before the GP."""
        before = self.order[:self.order.index(target)] if target in self.order else []
        return [""] + [c for c in before if c != "S" or target == "R"]


def load_events():
    out = []
    for path in sorted(glob.glob(os.path.join(DATA, "f1", "2*_season.json"))):
        season = read(path)
        for info in season["rounds"]:
            year, n = season["season"], info["round"]
            doc = None
            for p in glob.glob(os.path.join(DATA, "rounds", str(year), "f1", "*.json")):
                if os.path.basename(p) == f"{n:02d}.json":
                    doc = read(p)
            out.append(Event(season, info, doc, read(os.path.join(DATA, "f1", "stats", str(year), f"{n:02d}.json"))))
    return out


# ---------------------------------------------------------------- what is known before a race

class History:
    """Form of drivers and teams, race after race."""

    def __init__(self):
        self.driver, self.car = collections.defaultdict(list), collections.defaultdict(list)
        self.out, self.year = [], None         # share of retirements, race by race

    def season(self, year):
        if self.year and year != self.year:
            for h in (self.driver, self.car):
                for k in h:
                    h[k] = h[k][-CARRY:]
        self.year = year

    def add(self, event, code):
        pace = event.pace.get(code) or {}
        self.out.append(np.mean([r["status"] == "Retired" for r in event.rows[code].values()]))
        mean = collections.defaultdict(list)
        for k, v in pace.items():
            self.driver[k].append(v)
            mean[event.team.get(k)].append(v)
        for t, v in mean.items():
            self.car[t].append(float(np.mean(v)))

    def retired(self):
        return float(np.mean(self.out[-RECENT:]))

    @staticmethod
    def form(values):
        v = values[-FORM_RACES:][::-1]
        return float(np.average(v, weights=[FORM_DECAY ** i for i in range(len(v))])) if v else None


def numbers(event, target, stage, history, drivers):
    """driver -> metric -> value, with the sessions up to the stage (included)."""
    seen = event.order[:event.order.index(stage) + 1] if stage else []
    quali = QUALI[target]
    out = {}
    for d in drivers:
        laps = [event.lap[c][d] for c in seen if c != quali and d in event.lap.get(c, {})]
        runs = [event.long[c][d] for c in seen if d in event.long.get(c, {})]
        out[d] = {"form": history.form(history.driver.get(d, [])), "car": history.form(history.car.get(event.team.get(d), [])),
                  "lap": min(laps) if laps else None, "long": float(np.mean(runs)) if runs else None}
        if quali in seen:
            out[d].update(quali=event.lap.get(quali, {}).get(d), grid=event.grid.get(quali, {}).get(d))
    return out


def places(values):
    v = np.asarray(values, float)
    return np.array([(v < x).sum() + ((v == x).sum() + 1) / 2 for x in v])


def matrix(rows, names):
    """Places in the field, centred; who has no number counts as a bit behind the middle."""
    cols = []
    for m in names:
        v = [r.get(m) for r in rows]
        known = [x for x in v if x is not None]
        if len(known) < len(v) / 3:
            cols.append(np.zeros(len(v)))
            continue
        fill = float(np.percentile(known, 70))
        p = np.sqrt(places([fill if x is None else x for x in v]))
        cols.append(p - p.mean())
    return np.array(cols).T


def same_stage(event, target, stage):
    """The same moment of another weekend: that session, or the last one before or after qualifying."""
    list_ = event.stages(target)
    if stage in list_:
        return stage
    q = QUALI[target]
    before = [c for c in list_ if c != q]
    return before[-1]


class Model:
    def __init__(self):
        self.past = []            # (event, target, places of the result, {stage: numbers of the drivers})
        self.ready = {}           # matrices already made

    def fit(self, target, stage):
        names = AFTER if stage == QUALI[target] else BEFORE if stage else ("form", "car")
        A, b = [], []
        for i, (event, t, y, known) in enumerate(self.past):
            s = QUALI[t] if stage == QUALI[target] else same_stage(event, t, stage)
            if (i, s, names) not in self.ready:
                self.ready[i, s, names] = matrix(known[s], names)
            A.append(self.ready[i, s, names])
            b.append(y)
        A, b = np.vstack(A), np.concatenate(b)
        w = np.linalg.solve(A.T @ A + RIDGE * np.eye(A.shape[1]), A.T @ b)
        return names, w, float((b - A @ w).std())

    def add(self, event, target, history):
        drivers = [k for k, r in event.rows[target].items() if finish(r)]
        known = {s: numbers(event, target, s, history, drivers) for s in event.stages(target)}
        if len(drivers) >= 8:
            y = np.sqrt(places([finish(event.rows[target][d]) for d in drivers]))
            self.past.append((event, target, y - y.mean(), {s: [k[d] for d in drivers] for s, k in known.items()}))


def forecast(model, history, event, target, stage, drivers, chances=True):
    names, w, sigma = model.fit(target, stage)
    known = numbers(event, target, stage, history, drivers)
    X = matrix([known[d] for d in drivers], names)
    score = X @ w
    if not chances:
        return [{"code": drivers[i], "pos": p} for p, i in enumerate(np.argsort(score, kind="stable"), 1)]
    rng = np.random.default_rng(event.year * 100 + event.round)
    drawn = score + rng.normal(0, sigma, (DRAWS, len(drivers)))
    drawn += 100 * (rng.random(drawn.shape) < history.retired())      # who retires ends last
    order = np.argsort(np.argsort(drawn, axis=1), axis=1)
    out = []
    for p, i in enumerate(np.argsort(score, kind="stable"), 1):
        k = known[drivers[i]]
        out.append({"code": drivers[i], "team": event.team.get(drivers[i]), "pos": p, "win": round(float((order[:, i] == 0).mean()), 3),
                    "podium": round(float((order[:, i] < 3).mean()), 3), "top10": round(float((order[:, i] < 10).mean()), 3),
                    "form": None if k["form"] is None else round(k["form"], 2), "long": None if k["long"] is None else round(k["long"], 2),
                    "lap": None if k["lap"] is None else round(k["lap"], 3), "grid": k.get("grid")})
    return out


def error(rows, real):
    """Average distance in places among the drivers who finished, share within 3 places, winner and podium guessed."""
    mine = [r["code"] for r in rows if real.get(r["code"])]
    if len(mine) < 8:
        return None
    a, b = places([next(r["pos"] for r in rows if r["code"] == c) for c in mine]), places([real[c] for c in mine])
    d = np.abs(a - b)
    first = [r["code"] for r in rows][:3]
    return {"places": round(float(d.mean()), 2), "within3": round(float((d <= 3).mean()), 3), "winner": int(real.get(first[0]) == 1),
            "podium": sum(1 for c in first if (real.get(c) or 99) <= 3)}


def entry(event, last):
    """Who takes part: the drivers of the last session done, or those of the race before."""
    for c in reversed(event.order):
        if c in event.done and c in event.doc:
            codes = [d["c"] for d in event.doc[c]["drivers"].values()]
            if len(codes) >= 16:
                return codes
    return last


def main():
    everything, report = "--all" in sys.argv, "--report" in sys.argv
    today = dt.date.today()
    model, history, last = Model(), History(), []
    scores = collections.defaultdict(list)
    for event in load_events():
        history.season(event.year)
        targets = {}
        old = (today - dt.date.fromisoformat(event.date)).days > FROZEN_DAYS
        path = os.path.join(OUT, str(event.year), f"{event.round:02d}.json")
        wanted = not report and (everything or not old or not os.path.exists(path))
        for target in ("S", "R"):
            if target not in event.order:
                continue
            rows = event.rows.get(target) or {}
            stages, before = [], [c for c in event.stages(target) if c != QUALI[target]]
            if len(model.past) >= MIN_RACES:
                drivers = list(rows) or entry(event, last)
                real = {d: finish(r) for d, r in rows.items()}
                for s in event.stages(target):
                    if s and s not in event.done or not drivers:
                        continue
                    kind = "grid" if s == QUALI[target] else "start" if not s else "last" if s == before[-1] else "early"
                    st = {"after": s, "drivers": forecast(model, history, event, target, s, drivers, wanted)}
                    usual = scores[target, kind][-RECENT:]            # how good it was in the races before
                    if len(usual) >= 5:
                        st["usual"] = {"races": len(usual), "places": round(float(np.mean([u["places"] for u in usual])), 2),
                                       "within3": round(float(np.mean([u["within3"] for u in usual])), 3)}
                    if rows:
                        st["error"] = error(st["drivers"], real)
                        if st["error"]:
                            scores[target, kind].append({"year": event.year, **st["error"]})
                            if s == QUALI[target]:
                                g = event.grid[s]
                                copy = [{"code": d, "pos": p} for p, d in enumerate(sorted(drivers, key=lambda d: g.get(d) or 99), 1)]
                                scores[target, "copying the grid"].append({"year": event.year, **error(copy, real)})
                    stages.append(st)
            if stages:
                targets[target] = {"stages": stages}
                if rows:
                    targets[target]["actual"] = {d: finish(r) for d, r in rows.items()}
                    targets[target]["wet"] = bool((event.stats[target].get("kpi") or {}).get("rain"))
            if rows:
                model.add(event, target, history)
                history.add(event, target)
        if event.rows.get("R"):
            last = list(event.rows["R"])
        if targets and wanted:
            doc = {"season": event.year, "round": event.round, "wet": event.wet, "targets": targets}
            if read(path) != json.loads(json.dumps(doc)):
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, "w", encoding="utf-8") as f:
                    json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
                print(f"F1 forecast: {event.year} round {event.round} updated")
        if not event.done and event.date >= today.isoformat():
            break                                     # only the next GP
    if report:
        for t, s, y in sorted({(*k, e["year"]) for k, v in scores.items() for e in v}):
            e = [x for x in scores[t, s] if x["year"] == y]
            print(f"{t} {s:18s} {y}: {len(e):2d} races, error {np.mean([x['places'] for x in e]):.2f}, within 3 {np.mean([x['within3'] for x in e]):.0%}, "
                  f"winner {np.mean([x['winner'] for x in e]):.0%}, podium {np.mean([x['podium'] for x in e]):.2f}/3")


if __name__ == "__main__":
    main()
