#!/usr/bin/env python3
"""
Overrevving - MotoGP Sprint and race forecast, computed again after every completed session.

For each rider: tyres (front, rear), race pace with those tyres and estimated finishing place.
Writes data/forecast/motogp/<year>/<GP>.json (read by js/event_forecast.js and by export_sqlite.py):
  targets.sprint / targets.race = {stages: [{after, riders: [...]}], actual, error}

How it works (everything is learnt from the earlier GPs only, so past forecasts are honest):
  1. Pace. Gap to the average rider (% of the lap) from: fastest laps and long runs of the dry sessions
     so far, form in the previous races (rider and make), Sprint pace (race only) and the tyres.
     Long runs are compared at the same tyre age, compound and session. Results on the same track and
     the type of track were tried (Dec 2026, 83 races): they do not make the forecast better.
  2. Tyres. Compounds used by the rider and by the others in the sessions so far, plus last races.
  3. Place. Pace first; the grid adds a bonus or a malus only once the qualifying of that race is
     done. From 2027 Sprint and race have their own qualifying: Sprint Qualifying counts as grid for
     the Sprint only (for the race its lap times are still a sign of speed).
     Race only, after qualifying: habits of the rider at the start and in the comebacks after lap 1.
     Tried on the 2025-26 races: average error 2.05 -> 1.93 places after the Sprint; no gain for the Sprint.
  Wet sessions never count: session called wet, or 10% or more of the laps on wet or intermediate tyres.
  Wet races are neither used to learn nor counted in the errors.

Usage: build_forecast.py [--all] [--report]
GPs of the season in progress until a week after the race, plus missing files; --all rewrites every season.
--report prints the accuracy on the 2025+ races. Files are written only when they change.
"""

import json
import os
import re
import sys
import unicodedata
from datetime import date, datetime, timedelta

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
OUT = os.path.join(DATA, "forecast", "motogp")
FIRST_TESTED = 2025           # 2024 is only used to learn
SAME_TRACK = {"AME": "USA", "SLD": "CAT", "EMI": "RSM"}
WET_SHARE = 0.10
ORDER = {2024: ("fp1", "pr", "fp2", "q", "sprint", "wup"), 2027: ("fp1", "fp2", "spq", "fp3", "q", "sprint")}
PRACTICE = ("fp1", "pr", "fp2", "fp3")
# Reliability of a fastest lap as a sign of race speed: soft tyres and full attack count more
LAP_WEIGHT = {"fp1": 1.0, "pr": 2.0, "fp2": 1.0, "fp3": 1.5, "spq": 3.0, "q": 3.0, "wup": 0.7}
# Weight left to the form of the past at every new season. From 2027 850cc bikes and Pirelli tyres:
# it counts less, and the compounds used in the past races do not count at all
NEW_SEASON = 0.5
NEW_RULES = {2027: 0.3}
COMPOUNDS = "SMH"
GRID_LIMIT = 0.25             # the pace decides, the grid corrects: at most a quarter of the weight (best value on 83 races)
MIN_TRAIN = 8                 # dry races needed before the first forecast
PROB_RUNS = 4000
HABIT_RACES = 8               # habits (start, comeback) count fully only after many races...
HABIT_PENALTY = 50.0          # ...and their weight in the forecast is held back


def read(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def seconds(t):
    m = re.match(r"(?:(\d+):)?(\d+):(\d+\.\d+)$", str(t or "").replace("'", ":"))
    return int(m[1] or 0) * 3600 + int(m[2]) * 60 + float(m[3]) if m else None


def key(name):
    text = unicodedata.normalize("NFD", str(name or ""))
    return " ".join("".join(c for c in text if not unicodedata.combining(c)).lower().split())


def last_day(gp):
    return datetime.strptime(gp["date"].split(" - ")[-1], "%d %b %Y").date()


def era(year):
    return max([y for y in NEW_RULES if y <= year], default=0)


def session_order(year):
    return ORDER[2027 if year >= 2027 else 2024]


# ---------------------------------------------------------------- data of a GP

class Event:
    """What is known of a GP: dry sessions, fastest laps, long runs, tyres, grids and results."""

    def __init__(self, year, gp, doc, tyres, makers):
        self.year, self.short, self.round = year, gp["short"], gp["round"]
        self.last_day = last_day(gp)
        self.track = SAME_TRACK.get(self.short, self.short)
        g = (doc or {}).get("globals", {})
        res = g.get("STATIC_EVENT_DATA", {}).get(self.short) or {}
        weather = g.get("SESSION_WEATHER_DATA", {}).get(self.short) or {}
        self.names = {}                          # key -> name shown
        self.tyres = {s: {self.id(n): runs for n, runs in rows.items()} for s, rows in tyres.items()}
        self.makers = {self.id(n): m for n, m in makers.items()}
        self.results = {s: [r for r in rows if r.get("rider")] for s, rows in res.items() if rows}
        self.cancelled = {s for s, w in weather.items() if "cancel" in str(w).lower()}
        self.wet = {s for s in set(weather) | set(self.tyres) | set(self.results) if self.is_wet(s, weather.get(s))}

        self.laps = {}                           # session -> rider -> fastest lap
        for s in (*PRACTICE, "spq", "q1", "q2", "grid", "wup"):
            rows = {self.id(r["rider"]): seconds(r.get("time")) for r in self.results.get(s, [])}
            rows = {n: t for n, t in rows.items() if t and 60 < t < 200}
            if rows and s not in self.wet:
                self.laps[s] = rows
        # Sessions more than 3.5% slower than the quickest dry one: damp track, out as well
        best = min((min(v.values()) for v in self.laps.values()), default=0)
        for s in [s for s, v in self.laps.items() if min(v.values()) > best * 1.035]:
            self.laps.pop(s)
            self.wet.add(s)
        self.long_laps = {s: self.read_long_runs(g, s) for s in PRACTICE if s in self.laps}
        self.grid = {"race": self.places("grid"), "sprint": self.places("spq" if year >= 2027 else "grid")}
        self.stats = {}
        for s in ("sprint", "race"):
            rows = ((g.get("EVENT_STATS_DATA", {}).get(self.short) or {}).get(s) or {}).get("riders") or []
            self.stats[s] = {self.id(r["rider"]): r for r in rows if r.get("status") not in ("NOTSTARTED", "NOTONRESTARTGRID")}
            for r in rows:
                if r.get("manufacturer"):
                    self.makers.setdefault(self.id(r["rider"]), r["manufacturer"])
        self.median_pace = {}
        self.pace = {s: self.relative_pace(s) for s in ("sprint", "race")}

    def id(self, name):
        k = key(name)
        self.names.setdefault(k, name)
        return k

    def is_wet(self, s, text):
        rows = [r for runs in self.tyres.get(s, {}).values() for r in runs]
        laps = sum(r[2] for r in rows)
        if laps:
            wet = sum(r[2] for r in rows if r[0] not in COMPOUNDS) / laps
            return wet >= WET_SHARE
        return "wet" in str(text or "").lower()

    def places(self, s):
        return {self.id(r["rider"]): i for i, r in enumerate(self.results.get(s, []), 1)}

    def read_long_runs(self, g, s):
        """Laps of the runs of 5+ laps: (rider, seconds, tyre age, front, rear), slow laps left out."""
        out, best = [], min(self.laps[s].values())
        sectors = g.get(f"EVENT_{s.upper()}_SECTORS_DATA", {}).get(self.short) or {}
        for name, r in sectors.items():
            for run in r.get("runs") or []:
                laps = [(i, lp["sec"]) for i, lp in enumerate(run.get("laps") or [], 1)
                        if i > 1 and not lp.get("pit") and lp.get("sec") and lp["sec"] < best * 1.06]
                if len(run.get("laps") or []) < 5 or len(laps) < 3:
                    continue
                mid = float(np.median([x for _, x in laps]))
                out += [(self.id(name), x, min(i, 15), run.get("front"), run.get("rear")) for i, x in laps if x < mid * 1.012]
        return out

    def relative_pace(self, s):
        """Rider -> gap of the average clean lap to the median rider, % (at least half distance)."""
        rows = self.stats[s]
        if not rows or s in self.wet or s in self.cancelled:
            return {}
        dist = max(r.get("laps") or 0 for r in rows.values())
        pace = {n: r["avgPace"] for n, r in rows.items() if r.get("avgPace") and (r.get("cleanLaps") or 0) >= dist / 2}
        if len(pace) < 8:
            return {}
        self.median_pace[s] = float(np.median(list(pace.values())))
        return {n: float(np.clip((v / self.median_pace[s] - 1) * 100, -3, 3)) for n, v in pace.items()}

    def done(self, s):
        if s == "q":
            return bool(self.results.get("q2") or self.results.get("grid"))
        return bool(self.results.get(s))

    def dry(self, s):
        return s not in self.wet if s != "q" else "q2" not in self.wet and "grid" not in self.wet

    def race_tyres(self, s):
        """First tyres of the riders on slicks, empty for a wet race."""
        if s in self.wet:
            return {}
        return {n: (runs[0][0], runs[0][1]) for n, runs in self.tyres.get(s, {}).items()
                if runs and runs[0][0] in COMPOUNDS and runs[0][1] in COMPOUNDS}


def load_events():
    events = []
    for year in sorted(int(y) for y in os.listdir(os.path.join(DATA, "rounds")) if y.isdigit()):
        ty = read(os.path.join(DATA, "tyres", "motogp", f"{year}.json"), {}) or {}
        gps = calendar_io.load_calendar(year).get("motogp_rounds", [])
        gps.sort(key=last_day)
        for gp in gps:
            doc = read(os.path.join(DATA, "rounds", str(year), "motogp", f"{gp['short']}.json"))
            if doc:
                events.append(Event(year, gp, doc, ty.get("rounds", {}).get(gp["short"], {}), ty.get("makers", {}).get(gp["short"], {})))
    return [e for e in events if any(e.done(s) for s in session_order(e.year))]


# ---------------------------------------------------------------- signs of speed

def relative(values):
    mid = float(np.median(list(values.values())))
    return {n: float(np.clip((v / mid - 1) * 100, -3, 3)) for n, v in values.items()}


def long_run_pace(event, sessions):
    """Rider -> gap (%) in the long runs, at the same session, tyre age and compounds."""
    rows = [(s, *x) for s in sessions for x in event.long_laps.get(s, [])]
    if len(rows) < 60:
        return {}
    riders = sorted({r[1] for r in rows})
    ses = sorted({r[0] for r in rows})
    best = min(r[2] for r in rows)
    n, m = len(riders), len(ses)
    x = np.zeros((len(rows), n + m + 5))
    y = np.array([(r[2] / best - 1) * 100 for r in rows])
    for i, (s, rider, _, age, front, rear) in enumerate(rows):
        x[i, riders.index(rider)] = 1
        x[i, n + ses.index(s)] = 1
        x[i, n + m:] = (age / 5, rear == "S", rear == "H", front == "S", front == "H")
    coef = np.linalg.solve(x.T @ x + np.diag([3.0] * n + [1e-3] * m + [5.0] * 5), x.T @ y)[:n]
    laps = x[:, :n].sum(axis=0)
    mid = float(np.median(coef))
    return {r: float(np.clip(c - mid, -3, 3)) for r, c, k in zip(riders, coef, laps) if k >= 5}


def one_lap_pace(event, sessions):
    total = {}
    for s in sessions:
        laps = event.laps.get("grid" if s == "q" else s) if event.dry(s) else None
        if not laps or len(laps) < 8:
            continue
        for n, v in relative(laps).items():
            a = total.setdefault(n, [0.0, 0.0])
            a[0] += v * LAP_WEIGHT[s]
            a[1] += LAP_WEIGHT[s]
    return {n: a / w for n, (a, w) in total.items()}


def habit_rows(event, target):
    """(rider, what is expected from, value) of a dry race: place at the end of lap 1 from grid and pace,
    final place from place at the end of lap 1 and pace. The rest is the habit of the rider."""
    gap, stats = event.pace[target], event.stats[target]
    start = [(n, (1, r["grid"], r["grid"] ** 2, r["grid"] ** 3, gap[n]), r["lap1Pos"])
             for n, r in stats.items() if n in gap and r.get("lap1Pos") and r.get("grid")]
    done = sorted((n for n, r in stats.items() if finish(r) and r.get("lap1Pos")), key=lambda n: finish(stats[n]))
    lap1 = {n: i for i, n in enumerate(sorted(done, key=lambda n: stats[n]["lap1Pos"]), 1)}
    comeback = [(n, (1, lap1[n], lap1[n] ** 2, gap[n]), i) for i, n in enumerate(done, 1) if n in gap]
    return start, comeback


def expected(rows):
    """Least squares on the rows of habit_rows: returns a function x -> expected place."""
    coef = np.linalg.lstsq(np.array([x for _, x, _ in rows], float), np.array([y for *_, y in rows], float), rcond=None)[0]
    return lambda x: float(np.dot(coef, x))


class History:
    """Form of riders and makes, retirements: updated race by race."""

    def __init__(self):
        self.form, self.make, self.out, self.year = {}, {}, {}, None
        self.habit_rows, self.habit = ([], []), ({}, {})      # start, comeback

    def new_season(self, year):
        if self.year and year != self.year:
            keep = min([NEW_RULES[y] for y in NEW_RULES if self.year < y <= year], default=NEW_SEASON)
            for d in (self.form, self.make):
                for v in d.values():
                    v[0] *= keep
                    v[1] *= keep
        self.year = year

    def rider(self, n):
        a = self.form.get(n)
        return a[0] / (a[1] + 0.6) if a else None

    def maker(self, m):
        a = self.make.get(m)
        return a[0] / a[1] if a and a[1] else None

    def retire(self, n):
        a = self.out.get(n, [0, 0])
        return (a[0] + 0.17 * 12) / (a[1] + 12)

    def habits(self, n):
        """Places usually gained at the start and after lap 1, beyond what grid and pace explain."""
        return [d[n][0] / (d[n][1] + HABIT_RACES) if n in d else 0.0 for d in self.habit]

    def add_habits(self, event, target):
        for rows, seen, new in zip(self.habit_rows, self.habit, habit_rows(event, target)):
            rows.extend(new)
            if len(rows) >= 150:
                usual = expected(rows)
                for n, x, place in new:
                    a = seen.setdefault(n, [0.0, 0.0])
                    a[0], a[1] = a[0] * 0.97 + usual(x) - place, a[1] * 0.97 + 1

    def add(self, event, target):
        self.add_habits(event, target)
        for n, v in event.pace[target].items():
            a = self.form.setdefault(n, [0.0, 0.0])
            a[0], a[1] = a[0] * 0.9 + v, a[1] * 0.9 + 1
        by_make = {}
        for n, v in event.pace[target].items():
            by_make.setdefault(event.makers.get(n), []).append(v)
        for m, v in by_make.items():
            a = self.make.setdefault(m, [0.0, 0.0])
            a[0], a[1] = a[0] * 0.9 + sum(v) / len(v), a[1] * 0.9 + 1
        if target not in event.wet:
            for n, r in event.stats[target].items():
                a = self.out.setdefault(n, [0, 0])
                a[0] += finish(r) is None
                a[1] += 1


def finish(r):
    return r.get("pos") if r.get("status") == "INSTND" else None


def features(event, target, sessions, hist, tyres):
    """Rider -> signs of speed after `sessions`. Missing ones take the rider's form."""
    dry = [s for s in sessions if s in event.dry_sessions]
    lap, runs = one_lap_pace(event, [s for s in dry if s in LAP_WEIGHT]), long_run_pace(event, [s for s in dry if s in PRACTICE])
    sprint = event.pace["sprint"] if target == "race" and "sprint" in dry else {}
    riders = entrants(event, sessions)
    soft = [[(tyres.get(n) or "MM")[i] == "S" for n in riders] for i in (0, 1)]
    out = {}
    for n in riders:
        form = hist.rider(n)
        make = hist.maker(event.makers.get(n))
        known = [v for v in (lap.get(n), runs.get(n)) if v is not None]
        if form is None:
            form = sum(known) / len(known) if known else make if make is not None else 0.4
        f, r = tyres.get(n) or "MM"
        out[n] = [lap.get(n, form), runs.get(n, lap.get(n, form)), form, make if make is not None else form,
                  sprint.get(n, lap.get(n, form)),
                  (r == "S") - float(np.mean(soft[1])), (f == "S") - float(np.mean(soft[0]))]
    return out


def entrants(event, sessions):
    """Riders of the latest session, in its order (the grid when it is out)."""
    for s in reversed(sessions):
        rows = event.places("grid" if s == "q" else s)
        if len(rows) >= 8:
            return list(rows)
    return []


# ---------------------------------------------------------------- models

def ridge(x, y, strength, w=None):
    """Standardised ridge regression: returns a function rows -> values."""
    x, y = np.asarray(x, float), np.asarray(y, float)
    w = np.ones(len(y)) if w is None else np.asarray(w, float)
    mu, sd = np.average(x, axis=0, weights=w), x.std(axis=0) + 1e-6
    z, my = (x - mu) / sd, np.average(y, weights=w)
    coef = np.linalg.solve((z * w[:, None]).T @ z + strength * np.eye(x.shape[1]), (z * w[:, None]).T @ (y - my))
    return lambda rows: my + ((np.asarray(rows, float) - mu) / sd) @ coef


def softmax(z):
    e = np.exp(z - z.max(axis=1, keepdims=True))
    return e / e.sum(axis=1, keepdims=True)


def classifier(x, labels, strength=20.0, steps=25):
    """Multinomial logistic regression (ridge penalty), damped Newton steps."""
    x = np.asarray(x, float)
    mu, sd = x.mean(axis=0), x.std(axis=0) + 0.05
    z = np.c_[(x - mu) / sd, np.ones(len(x))]
    y = np.eye(3)[[COMPOUNDS.index(c) for c in labels]]
    b, pen = np.zeros((z.shape[1], 3)), np.r_[np.full(x.shape[1], strength), 0.5]
    hess = np.linalg.inv(z.T @ z / 2 + np.diag(pen))      # fixed bound of the curvature: always goes down
    for _ in range(steps * 4):
        b -= hess @ (z.T @ (softmax(z @ b) - y) + pen[:, None] * b)
    return lambda rows: softmax(np.c_[(np.asarray(rows, float) - mu) / sd, np.ones(len(rows))] @ b)


def shares(runs, axis, min_laps):
    v = np.zeros(3)
    for r in runs:
        if r[2] >= min_laps and r[axis] in COMPOUNDS:
            v[COMPOUNDS.index(r[axis])] += r[2]
    return v / v.sum() if v.sum() else None


def tyre_features(event, target, sessions, axis, last, here, habit):
    """Compounds used so far, by the rider and by everybody, in race order of importance."""
    groups = (([s for s in sessions if s in PRACTICE][-2:], 5), ([s for s in sessions if s in ("spq", "q")], 1),
              (["sprint"] if target == "race" and "sprint" in sessions else [], 3), (["wup"] if "wup" in sessions else [], 2))
    riders, blocks = entrants(event, sessions), []
    for names, min_laps in groups:
        names = [x for s in names for x in (("q1", "q2") if s == "q" else (s,)) if x not in event.wet]
        own = {n: shares([r for s in names for r in event.tyres.get(s, {}).get(n, [])], axis, min_laps) for n in riders}
        known = [v for v in own.values() if v is not None]
        mean = np.mean(known, axis=0) if known else np.full(3, 1 / 3)
        blocks.append({n: np.r_[own[n] if own[n] is not None else mean, mean] for n in riders})
    return {n: np.r_[tuple(b[n] for b in blocks) + (last, here if here is not None else last, float(here is not None), habit.get(n, np.zeros(3)))]
            for n in riders}


def stage_match(year, target, stage):
    """Stage of the 2024-26 format with the same information, to learn from it."""
    if year < 2027:
        return stage
    if target == "sprint":
        return {"fp1": "fp1", "fp2": "pr", "spq": "q", "fp3": "q", "q": "q"}[stage]
    return {"fp1": "fp1", "fp2": "pr", "spq": "pr", "fp3": "fp2", "q": "q", "sprint": "sprint"}[stage]


def stages_of(year, target):
    order = session_order(year)
    return order[:order.index("sprint")] if target == "sprint" else order


class Target:
    """Everything learnt for the Sprint or for the race, stage by stage."""

    def __init__(self, name):
        self.name = name
        self.pace_rows = {}       # stage -> [(features, gap %, race number)]
        self.place_rows = {}      # stage -> [(expected gap, grid term, place among finishers, race number, habits)]
        self.tyre_rows = {}       # stage, axis -> [(features, compound, era)]
        self.level = []           # (track, stage -> reference -> median race pace / reference, year)
        self.last = {0: [], 1: []}  # compounds shares of the latest dry races
        self.here = {}            # (track, axis) -> shares at the last visit
        self.habit = ({}, {})     # rider -> how far from the others he goes
        self.races = 0

    def tyre_context(self, event):
        now = era(event.year)
        out = []
        for axis in (0, 1):
            last = [v for y, v in self.last[axis] if y == now][-12:]
            y, here = self.here.get((event.track, axis), (None, None))
            out.append((np.mean(last, axis=0) if last else np.full(3, 1 / 3), here if y == now else None, self.habit[axis]))
        return out


def grid_term(place, count):
    """Places on the grid count more at the front: 0 for the average place."""
    return float(np.sqrt(place) - np.mean(np.sqrt(np.arange(1, max(count, 2) + 1))))


def references(event, target, sessions):
    """Lap times of the weekend the race pace is worked out from, best one first: median pace of the Sprint
    (for the race), of the quickest long runs, fastest lap. Only dry sessions."""
    out = {}
    if target == "race" and "sprint" in sessions and "sprint" in event.median_pace:
        out["sprint"] = event.median_pace["sprint"]
    runs = [float(np.median([r[1] for r in event.long_laps[s]])) for s in sessions if len(event.long_laps.get(s, [])) > 40]
    if runs:
        out["long"] = min(runs)
    laps = [min(event.laps[x].values()) for s in sessions for x in (("q1", "q2", "grid") if s == "q" else (s,)) if x in event.laps]
    if laps:
        out["lap"] = min(laps)
    return out


def race_level(event, tg, sessions, match):
    """Expected pace of the median rider, seconds: a reference of the weekend times the usual ratio
    (one third the ratio of the last visit to this track, two thirds the median of the last 22 races)."""
    for name, sec in references(event, tg.name, sessions).items():
        rows = [(t, v[match][name], y) for t, v, y in tg.level if name in v.get(match, {})]
        now = [r for r in rows if era(r[2]) == era(event.year)]
        rows = now if len(now) >= 4 else rows
        if len(rows) >= 4:
            same = [v for t, v, _ in rows if t == event.track]
            usual = float(np.median([v for _, v, _ in rows[-22:]]))
            return sec * ((same[-1] + 2 * usual) / 3 if same else usual)
    return None


def predict(event, tg, hist, stage):
    """Forecast of a target after `stage`: list of riders in expected order, or None without enough data."""
    order = stages_of(event.year, tg.name)
    sessions = [s for s in order[:order.index(stage) + 1] if event.done(s)]
    match = stage_match(event.year, tg.name, stage)
    train = tg.pace_rows.get(match) or []
    riders = entrants(event, sessions)
    if not riders or tg.races < MIN_TRAIN or len(train) < 100:
        return None

    # Tyres
    tyres, sure = {}, {}
    for axis, ctx in enumerate(tg.tyre_context(event)):
        x = tyre_features(event, tg.name, sessions, axis, *ctx)
        rows = tg.tyre_rows.get((match, axis)) or []
        prob = classifier([r[0] for r in rows], [r[1] for r in rows])([x[n] for n in riders])
        for n, p in zip(riders, prob):
            tyres[n] = tyres.get(n, "") + COMPOUNDS[int(p.argmax())]
            sure.setdefault(n, []).append(round(float(p.max()), 2))

    # Pace with those tyres
    age = lambda i: 0.985 ** (tg.races - i)  # noqa: E731 - recent races count a little more
    model = ridge([r[0] for r in train], [r[1] for r in train], 30.0, [age(r[2]) for r in train])
    x = features(event, tg.name, sessions, hist, tyres)
    gap = dict(zip(riders, model([x[n] for n in riders])))

    base = race_level(event, tg, sessions, match)

    # Place: pace first, then the grid once the qualifying of this race is done
    own_quali = "spq" if tg.name == "sprint" and event.year >= 2027 else "q"
    grid = event.grid[tg.name] if own_quali in sessions else {}
    rows = tg.place_rows.get(match) or []
    use = [r for r in rows if r[1] is not None] if grid else rows
    if len(use) < 60:
        return None
    y = np.array([r[2] for r in use], float)
    seen = np.array([r[0] for r in use])
    start = np.array([r[1] if grid else 0.0 for r in use])
    per_grid = 0.0                                     # grid effect, % of the lap for a unit of grid_term
    if grid:
        a, b = np.linalg.lstsq(np.c_[seen, start, np.ones(len(y))], y, rcond=None)[0][:2]
        per_grid = min(b / a, GRID_LIMIT * seen.std() / start.std())
    per_gap, zero = np.polyfit(seen + per_grid * start, y, 1)
    spread = float(np.std(y - zero - per_gap * (seen + per_grid * start)))
    bonus = {n: per_grid * grid_term(grid.get(n, len(grid) + 1), len(grid)) if grid else 0.0 for n in riders}
    score = {n: gap[n] + bonus[n] for n in riders}
    gained = {}                                        # places gained thanks to the habits of the rider
    if grid and tg.name == "race":
        h = np.array([r[4] for r in use])
        left = y - (zero + per_gap * (seen + per_grid * start))
        coef = np.linalg.solve(h.T @ h + HABIT_PENALTY * np.eye(2), h.T @ left)
        gained = {n: -float(np.dot(coef, hist.habits(n))) for n in riders}
        score = {n: score[n] - gained[n] / per_gap for n in riders}

    # Chances: the usual forecast error and the retirement rate, thousands of times
    rng = np.random.default_rng(1)
    place = np.array([zero + per_gap * score[n] for n in riders])
    sim = place + rng.normal(0, spread, (PROB_RUNS, len(riders)))
    sim[rng.random(sim.shape) < np.array([hist.retire(n) for n in riders])] = 99
    rank = sim.argsort(axis=1).argsort(axis=1) + 1

    out = []
    for i, n in enumerate(riders):
        row = {"rider": event.names[n], "tyres": tyres[n], "sure": sure[n], "gap": round(float(gap[n]), 3)}
        if base:
            row["pace"] = round(base * (1 + gap[n] / 100), 3)
        if grid:
            row["grid"] = grid.get(n)
            row["bonus"] = round((base or 100) * bonus[n] / 100, 3)
        if gained:
            row["habit"] = round(gained[n], 2)
        row["win"], row["podium"], row["top10"] = (round(float((rank[:, i] <= k).mean()), 3) for k in (1, 3, 10))
        out.append((score[n], row))
    out.sort(key=lambda t: t[0])
    return [{"pos": i, **r} for i, (_, r) in enumerate(out, 1)]


def learn(event, tg, hist):
    """Adds a finished dry race to what the target knows. Called after its forecasts are done."""
    s = tg.name
    if not event.pace[s]:
        return
    raced = event.race_tyres(s)
    finishers = {n: finish(r) for n, r in event.stats[s].items() if finish(r)}
    rank = {n: i for i, n in enumerate(sorted(finishers, key=finishers.get), 1)}
    grid = event.grid[s]
    ctx = tg.tyre_context(event)
    level = {}
    for stage in stages_of(event.year, s):
        order = stages_of(event.year, s)
        sessions = [x for x in order[:order.index(stage) + 1] if event.done(x)]
        if not entrants(event, sessions):
            continue
        match = stage_match(event.year, s, stage)
        x = features(event, s, sessions, hist, {n: f + r for n, (f, r) in raced.items()})
        rows = tg.pace_rows.setdefault(match, [])
        # Places are learnt from the expected gap, not from the real one: that is what the forecast will have
        if len(rows) >= 100:
            model = ridge([r[0] for r in rows], [r[1] for r in rows], 30.0)
            for n, k in rank.items():
                if n in x:
                    tg.place_rows.setdefault(match, []).append(
                        (float(model([x[n]])[0]), grid_term(grid[n], len(grid)) if n in grid else None, k, tg.races, hist.habits(n)))
        rows += [(x[n], v, tg.races) for n, v in event.pace[s].items() if n in x]
        for axis in (0, 1):
            t = tyre_features(event, s, sessions, axis, *ctx[axis])
            tg.tyre_rows.setdefault((match, axis), []).extend((t[n], raced[n][axis], era(event.year)) for n in raced if n in t)
        level[match] = {k: event.median_pace[s] / v for k, v in references(event, s, sessions).items()}
    tg.level.append((event.track, level, event.year))
    for axis in (0, 1):
        if raced:
            share = np.mean([np.eye(3)[COMPOUNDS.index(t[axis])] for t in raced.values()], axis=0)
            tg.last[axis].append((era(event.year), share))
            tg.here[(event.track, axis)] = (era(event.year), share)
            for n, t in raced.items():
                dev = np.eye(3)[COMPOUNDS.index(t[axis])] - share
                tg.habit[axis][n] = tg.habit[axis].get(n, np.zeros(3)) * 0.8 + dev * 0.2
    tg.races += 1


def actual(event, s):
    """What happened, next to the forecast: place, average pace and tyres."""
    out = {}
    tyres = {n: runs[0][0] + runs[0][1] for n, runs in event.tyres.get(s, {}).items() if runs}
    for n, r in event.stats[s].items():
        row = {"pos": finish(r)}
        if n in event.pace[s]:
            row["pace"] = r["avgPace"]
        if n in tyres:
            row["tyres"] = tyres[n]
        out[event.names[n]] = row
    return out


def errors(rows, real):
    """Accuracy of a forecast: places and pace among the finishers, tyres of everybody."""
    both = [(r, real[r["rider"]]) for r in rows if real.get(r["rider"], {}).get("pos")]
    if len(both) < 8:
        return None
    order = {id(r): i for i, (r, _) in enumerate(both, 1)}
    ranks = {id(r): i for i, (r, _) in enumerate(sorted(both, key=lambda t: t[1]["pos"]), 1)}
    diff = [abs(order[id(r)] - ranks[id(r)]) for r, _ in both]
    top = {r["rider"] for r in rows[:3]}
    podium = {r["rider"] for r, a in both if a["pos"] <= 3}
    pace = [abs(r["pace"] - a["pace"]) for r, a in both if r.get("pace") and a.get("pace")]
    gap = [r["gap"] for r, a in both if a.get("pace")]
    out = {"places": round(float(np.mean(diff)), 2), "within3": round(float(np.mean([d <= 3 for d in diff])), 2), "podium": len(top & podium),
           "winner": next((r["pos"] for r, a in both if a["pos"] == 1), None)}
    if pace and len(gap) > 3:
        out["pace"] = round(float(np.mean(pace)), 3)
    ty = [(r["tyres"], real[r["rider"]]["tyres"]) for r in rows if real.get(r["rider"], {}).get("tyres")]
    if ty:
        out["front"], out["rear"] = (round(float(np.mean([a[i] == b[i] for a, b in ty])), 2) for i in (0, 1))
    return out


def run(events):
    """(event, document) for every GP, in calendar order: each forecast only knows what came before."""
    hist, targets = History(), {s: Target(s) for s in ("sprint", "race")}
    for e in events:
        hist.new_season(e.year)
        e.dry_sessions = {s for s in session_order(e.year) if e.done(s) and e.dry(s)}
        doc = {"season": e.year, "gp": e.short, "round": e.round,
               "wet": [s for s in session_order(e.year) if e.done(s) and s not in e.dry_sessions], "targets": {}}
        for s, tg in targets.items():
            if s == "race" and e.pace["sprint"]:
                learn(e, targets["sprint"], hist)
            stages = []
            for stage in stages_of(e.year, s):
                if e.done(stage) and e.year >= FIRST_TESTED:
                    rows = predict(e, tg, hist, stage)
                    if rows:
                        stages.append({"after": stage, "riders": rows})
            if not stages:
                continue
            t = {"stages": stages}
            if s in e.cancelled:
                t["cancelled"] = True
            elif e.stats[s]:
                t["actual"] = actual(e, s)
                if s in e.wet:
                    t["wet"] = True
                else:
                    for st in stages:
                        st["error"] = errors(st["riders"], t["actual"])
            doc["targets"][s] = t
        yield e, doc
        learn(e, targets["race"], hist)
        for s in ("sprint", "race"):
            hist.add(e, s)


def report(docs):
    print("target stage   n | places within3 podium winner  pace  front  rear")
    for s in ("sprint", "race"):
        for stage in ("fp1", "pr", "fp2", "spq", "fp3", "q", "sprint", "wup"):
            er = [st["error"] for d in docs for st in d["targets"].get(s, {}).get("stages", []) if st["after"] == stage and st.get("error")]
            if er:
                m = lambda k: float(np.mean([x[k] for x in er if x.get(k) is not None]))  # noqa: E731
                print(f"{s:6} {stage:6} {len(er):3} | {m('places'):.2f}   {m('within3'):.2f}   {m('podium'):.2f}   "
                      f"{np.mean([x['winner'] == 1 for x in er]):.2f}   {m('pace'):.3f}  {m('front'):.2f}  {m('rear'):.2f}")


def main():
    docs, written = [], 0
    current, today = int(calendar_io.load_season()["year"]), date.today()
    for e, doc in run(load_events()):
        docs.append(doc)
        path = os.path.join(OUT, str(e.year), f"{e.short}.json")
        closed = e.year != current or e.last_day + timedelta(days=7) < today   # published forecasts stay as they were
        if not doc["targets"] or (closed and os.path.exists(path) and "--all" not in sys.argv):
            continue
        text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
        if os.path.exists(path) and open(path, encoding="utf-8").read() == text:
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        written += 1
    print(f"MotoGP forecast: {written} GP files updated")
    if "--report" in sys.argv:
        report(docs)


if __name__ == "__main__":
    main()
