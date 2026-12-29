#!/usr/bin/env python3
"""
Overrevving - race forecast of MotoGP, Moto2, Moto3 and WorldSBK, computed again after every completed session.

For each rider: race pace and estimated finishing place, in MotoGP also the tyres (front, rear).
Writes data/forecast/<series>/<year>/<GP>.json (read by js/event_forecast.js and by export_sqlite.py):
  targets.<race> = {stages: [{after, riders: [...]}], actual, error}

How it works (everything is learnt from the earlier GPs only, so past forecasts are honest):
  1. Pace. Gap to the average rider (% of the lap) from: fastest laps and long runs of the dry sessions
     so far, form in the previous races (rider and make), Sprint pace (race only) and the tyres.
     FP1 gives the pace only while it is the only dry session: from the next dry one it is left out (asked by
     Andrea, Dec 2026; accuracy practically the same). For the tyres it still counts, see 2.
     The best lap of qualifying is worth a quarter of the fastest-lap signal (QUALIFYING_SHARE, asked by Andrea,
     Dec 2026; it was a half, accuracy practically the same; at zero the places after qualifying get worse).
     The lap time of the average rider comes from the long runs times the usual ratio with the race. In FP1 the long
     runs are often slow and say little: while it is alone, average with what the fastest lap says (Dec 2026, error
     of the pace after FP1: MotoGP 0.57 -> 0.52 s, Moto2 0.58 -> 0.56, Moto3 0.62 -> 0.56, WorldSBK 0.44 -> 0.43).
     Tried for the other sessions without a sure gain: tyre drop in the long runs, temperatures, race tyres, track.
     Long runs are compared at the same tyre age, compound and session. Results on the same track and
     the type of track were tried (Dec 2026, 83 races): they do not make the forecast better.
  2. Tyres. Only the compounds used in this weekend, by the rider and by the others, in the sessions so far.
     Those chosen in other GPs are left out: circuit, temperatures and allocation change every time.
     The earlier GPs only teach how much each session says about the tyres of the race.
     The tyres of qualifying are left out (asked by Andrea, Dec 2026; accuracy practically the same).
  3. Place. Pace first; the grid adds a bonus or a malus only once the qualifying of that race is
     done. From 2027 Sprint and race have their own qualifying: Sprint Qualifying counts as grid for
     the Sprint only (for the race its lap times are still a sign of speed).
     Race only, after qualifying: habits of the rider at the start and in the comebacks after lap 1.
     Tried on the 2025-26 races: average error 2.05 -> 1.93 places after the Sprint; no gain for the Sprint.
  4. Chances of victory, podium and top ten. The race is drawn thousands of times: forecast place plus the usual
     error, and the retirements. The error of a single rider is too wide for this, because the places are then
     put in order again: it is reduced by the share that suited best the chances of the earlier races (Luck).
     2025-26: riders given 25-50% to win used to win 63% of the times in MotoGP and 64% in WorldSBK;
     victory, podium and top ten all fit better in the four classes, on races not yet seen. F1 did not need it.
  Wet sessions never count: session called wet, or 10% or more of the laps on wet or intermediate tyres,
  or lap times more than 3.5% slower than the quickest session.
  Wet races are neither used to learn nor counted in the errors.
  Temperatures are written next to the forecast (weather) but not used: race track minus practice track against
  the error of the pace, 233 races 2025-26: correlation 0.0-0.1, WorldSBK 0.2 (Dec 2026).

Moto2, Moto3 and WorldSBK have the same method without tyres, which their official data does not include.
What changes from one to the other is in SERIES. Average error after qualifying on the 2025-26 races, next to
copying the grid: Moto2 2.7 places (3.0), Moto3 2.6 (3.0), WorldSBK Race 1 1.5 (1.7), Superpole Race 1.9 (2.1),
Race 2 1.7 after the Superpole Race (2.0). Tried without gain (Dec 2026): team instead of make, no make at all,
habits in Moto2 and WorldSBK, WorldSBK Race 1 and Race 2 learnt together (0.02-0.07 places, not worth it).

Usage: build_forecast.py [motogp] [moto2] [moto3] [sbk] [--all] [--report]
GPs of the season in progress until a week after the race, plus missing files; --all rewrites every season.
--report prints the accuracy on the 2025+ races. Files are written only when they change.
"""

import json
import os
import re
import sys
import traceback
import unicodedata
from datetime import date, datetime, timedelta

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
FIRST_TESTED = 2025           # 2024 is only used to learn
SAME_TRACK = {"AME": "USA", "SLD": "CAT", "EMI": "RSM"}
WET_SHARE = 0.10
SLOW = 1.035                  # a session this much slower than the quickest one was not dry
PRACTICE = ("fp1", "pr", "fp2", "fp3")
# Reliability of a fastest lap as a sign of race speed: soft tyres and full attack count more
LAP_WEIGHT = {"fp1": 1.0, "pr": 2.0, "fp2": 1.0, "fp3": 1.5, "wup": 0.7}
QUALIFYING = ("spq", "q", "sp")
QUALIFYING_SHARE = 0.25       # of the fastest-lap signal, all the qualifying sessions together
# Weight left to the form of the past at every new season. From 2027 850cc bikes and Pirelli tyres:
# it counts less
NEW_SEASON = 0.5
NEW_RULES = {2027: 0.3}
LEVEL_FP1 = 2                 # references averaged for the pace of the race while FP1 is the only dry session
COMPOUNDS = "SMH"
MIN_TRAIN = 8                 # dry races needed before the first forecast
PROB_RUNS = 4000
LUCK_RUNS = 1000              # the same while learning
LUCK = tuple(k / 10 for k in range(3, 13))   # shares of the usual error tried for the chances
MIN_LUCK = 5                  # dry races needed before the share is changed from 1
HABIT_RACES = 8               # habits (start, comeback) count fully only after many races...
HABIT_PENALTY = 50.0          # ...and their weight in the forecast is held back


class Series:
    """What differs between the championships.

    order    first season -> sessions before the last race, in order
    grid     the pace decides, the grid corrects: largest share of the weight it can take. Best values on the
             2025-26 races: a quarter (MotoGP, Moto3, WorldSBK), half in Moto2 where the pace is closer
    habits   races where the usual starts and comebacks of the riders make the forecast better
    """

    def __init__(self, id, label, races, order, grid=0.25, habits=(), tyres=False, rounds="motogp_rounds"):
        self.id, self.label, self.races, self.order = id, label, races, order
        self.grid, self.habits, self.tyres, self.rounds = grid, habits, tyres, rounds
        self.out = os.path.join(DATA, "forecast", id)

    def session_order(self, year):
        return self.order[max(y for y in self.order if y <= year)]

    def stages(self, year, race):
        order = self.session_order(year)
        return order[:order.index(race)] if race in order else order

    def before(self, race):
        """Races of the same weekend already run."""
        return self.races[:self.races.index(race)]

    def current(self):
        return calendar_io.series_season(self.id)


SERIES = {s.id: s for s in (
    Series("motogp", "MotoGP", ("sprint", "race"), {2024: ("fp1", "pr", "fp2", "q", "sprint", "wup"), 2027: ("fp1", "fp2", "spq", "fp3", "q", "sprint")}, habits=("race",), tyres=True),
    Series("moto2", "Moto2", ("race",), {2024: ("fp1", "pr", "fp2", "q")}, grid=0.5),
    Series("moto3", "Moto3", ("race",), {2024: ("fp1", "pr", "fp2", "q")}, habits=("race",)),
    Series("sbk", "WorldSBK", ("race1", "spr", "race2"), {2024: ("fp1", "fp2", "fp3", "sp", "race1", "wup", "spr")}, rounds="sbk"),
)}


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
    text = gp["date"].split(" - ")[-1]
    return datetime.strptime(text, "%Y-%m-%d" if text[:4].isdigit() else "%d %b %Y").date()


def era(year):
    return max([y for y in NEW_RULES if y <= year], default=0)


# ---------------------------------------------------------------- data of a GP

class Event:
    """What is known of a GP: dry sessions, fastest laps, long runs, tyres, grids and results."""

    def __init__(self, series, year, gp, doc, tyres, makers):
        self.series, self.year, self.short, self.round = series, year, gp["short"], gp["round"]
        self.last_day = last_day(gp)
        self.track = SAME_TRACK.get(self.short, self.short)
        g = (doc or {}).get("globals", {})
        res = g.get("STATIC_EVENT_DATA", {}).get(self.short) or {}
        weather = g.get("SESSION_WEATHER_DATA", {}).get(self.short) or {}
        self.names = {}                          # key -> name shown
        self.tyres = {s: {self.id(n): runs for n, runs in rows.items()} for s, rows in tyres.items()}
        self.makers = {self.id(n): m for n, m in makers.items()}
        live = {s for s, i in (g.get("SESSION_INFO_DATA", {}).get(self.short) or {}).items() if i.get("status") != "FINISHED"}
        self.results = {s: [r for r in rows if r.get("rider")] for s, rows in res.items() if rows and s not in live}
        self.cancelled = {s for s, w in weather.items() if "cancel" in str(w).lower()}
        self.wet = {s for s in set(weather) | set(self.tyres) | set(self.results) if self.is_wet(s, weather.get(s))}

        self.laps = {}                           # session -> rider -> fastest lap
        for s in (*PRACTICE, "spq", "q1", "q2", "grid", "sp", "wup"):
            rows = {self.id(r["rider"]): seconds(r.get("time")) for r in self.results.get(s, [])}
            rows = {n: t for n, t in rows.items() if t and 60 < t < 200}
            if rows and s not in self.wet:
                self.laps[s] = rows
        race_best = {}
        if not series.tyres:                     # no tyres to tell a wet race: the lap times do
            for s in series.races:
                laps = [r["bestLap"] for r in ((g.get("EVENT_STATS_DATA", {}).get(self.short) or {}).get(s) or {}).get("riders") or [] if r.get("bestLap")]
                if laps and s not in self.wet and s not in live:
                    race_best[s] = min(laps)
        # Sessions more than 3.5% slower than the quickest dry one: damp track, out as well
        quickest = {**{s: min(v.values()) for s, v in self.laps.items()}, **race_best}
        best = min(quickest.values(), default=0)
        for s in [s for s, v in quickest.items() if v > best * SLOW]:
            self.laps.pop(s, None)
            self.wet.add(s)
        self.weather = {}                        # session held -> air and track temperature, wet or dry
        for s, text in weather.items():
            temps = [re.search(name + r":\s*(-?\d+)", str(text)) for name in ("Air", "Track")]
            if all(temps) and self.results.get(s) and s not in self.cancelled:
                self.weather[s] = {"air": int(temps[0].group(1)), "track": int(temps[1].group(1))} | ({"wet": True} if s in self.wet else {})
        self.long_laps = {s: self.read_long_runs(g, s) for s in PRACTICE if s in self.laps}
        self.stats = {}
        for s in series.races:
            rows = [] if s in live else ((g.get("EVENT_STATS_DATA", {}).get(self.short) or {}).get(s) or {}).get("riders") or []
            self.stats[s] = {self.id(r["rider"]): r for r in rows if r.get("status") not in ("NOTSTARTED", "NOTONRESTARTGRID")}
            for r in rows:
                if r.get("manufacturer"):
                    self.makers.setdefault(self.id(r["rider"]), r["manufacturer"])
        self.median_pace = {}
        self.pace = {s: self.relative_pace(s) for s in series.races}

    def grid(self, race, sessions):
        """Rider -> place on the grid of a race as known after these sessions, empty before its qualifying."""
        if self.series.id == "sbk":
            grid = self.places("sp") if "sp" in sessions else {}
            if race == "race2" and "spr" in sessions:      # first nine of the Superpole Race, then the Superpole
                first = [self.id(r["rider"]) for r in self.results["spr"] if r.get("pos")][:9]
                grid = {n: i for i, n in enumerate(first + [n for n in grid if n not in first], 1)}
            return grid
        if race == "sprint" and self.year >= 2027:
            return self.places("spq") if "spq" in sessions else {}
        return self.places("grid") if "q" in sessions else {}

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


def rounds_of(series, year):
    """Grands Prix or WorldSBK rounds of a season, with the same fields."""
    cal = calendar_io.load_calendar(year)
    if series.rounds == "motogp_rounds":
        return cal.get("motogp_rounds", [])
    return [{**r, "short": r["code"], "round": f"R{r['round']:02}"} for r in cal.get("series", {}).get(series.rounds, []) if r.get("code") and r.get("date")]


def load_events(series):
    events = []
    for year in sorted(int(y) for y in os.listdir(os.path.join(DATA, "rounds")) if y.isdigit()):
        ty = read(os.path.join(DATA, "tyres", series.id, f"{year}.json"), {}) or {}
        gps = sorted(rounds_of(series, year), key=last_day)
        for gp in gps:
            doc = read(os.path.join(DATA, "rounds", str(year), series.id, f"{gp['short']}.json"))
            if doc:
                events.append(Event(series, year, gp, doc, ty.get("rounds", {}).get(gp["short"], {}), ty.get("makers", {}).get(gp["short"], {})))
    return [e for e in events if any(e.done(s) for s in series.session_order(e.year))]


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


def lap_weights(sessions):
    """Session -> weight of its fastest laps: qualifying takes QUALIFYING_SHARE of the total, or all of it
    when there is nothing else."""
    out = {s: LAP_WEIGHT[s] for s in sessions if s not in QUALIFYING}
    quali = [s for s in sessions if s in QUALIFYING]
    others = sum(out.values()) or 1.0
    return out | {s: others * QUALIFYING_SHARE / (1 - QUALIFYING_SHARE) / len(quali) for s in quali}


def one_lap_pace(event, sessions):
    laps = {s: event.laps.get("grid" if s == "q" else s) for s in sessions if event.dry(s)}
    laps = {s: v for s, v in laps.items() if v and len(v) >= 8}
    total = {}
    for s, weight in lap_weights(laps).items():
        for n, v in relative(laps[s]).items():
            a = total.setdefault(n, [0.0, 0.0])
            a[0] += v * weight
            a[1] += weight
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
        self.rides = {}                                       # rider -> make in the latest race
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
        if not event.series.tyres:                            # with tyres the make is already in the tyre file
            self.rides.update(event.makers)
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


def pace_sessions(event, sessions):
    """Dry sessions the pace comes from: FP1 only until another dry session has been held."""
    dry = [s for s in sessions if s in event.dry_sessions]
    return [s for s in dry if s != "fp1"] or dry


def features(event, target, sessions, hist, tyres):
    """Rider -> signs of speed after `sessions`. Missing ones take the rider's form."""
    dry = pace_sessions(event, sessions)
    lap, runs = one_lap_pace(event, [s for s in dry if s in LAP_WEIGHT or s in QUALIFYING]), long_run_pace(event, [s for s in dry if s in PRACTICE])
    raced = {}                                                # pace in the races of the weekend already run
    for s in event.series.before(target):
        for n, v in (event.pace[s] if s in dry else {}).items():
            raced.setdefault(n, []).append(v)
    raced = {n: sum(v) / len(v) for n, v in raced.items()}
    riders = entrants(event, sessions)
    soft = [[(tyres.get(n) or "MM")[i] == "S" for n in riders] for i in (0, 1)]
    out = {}
    for n in riders:
        form = hist.rider(n)
        make = hist.maker(event.makers.get(n) or hist.rides.get(n))
        known = [v for v in (lap.get(n), runs.get(n)) if v is not None]
        if form is None:
            form = sum(known) / len(known) if known else make if make is not None else 0.4
        f, r = tyres.get(n) or "MM"
        out[n] = [lap.get(n, form), runs.get(n, lap.get(n, form)), form, make if make is not None else form,
                  raced.get(n, lap.get(n, form)),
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


def tyre_features(event, target, sessions, axis):
    """Compounds used so far in this weekend, by the rider and by everybody, qualifying left out."""
    groups = (([s for s in sessions if s in PRACTICE][-2:], 5),
              ([s for s in event.series.before(target) if s in sessions], 3), (["wup"] if "wup" in sessions else [], 2))
    riders, blocks = entrants(event, sessions), []
    for names, min_laps in groups:
        names = [s for s in names if s not in event.wet]
        own = {n: shares([r for s in names for r in event.tyres.get(s, {}).get(n, [])], axis, min_laps) for n in riders}
        known = [v for v in own.values() if v is not None]
        mean = np.mean(known, axis=0) if known else np.full(3, 1 / 3)
        blocks.append({n: np.r_[own[n] if own[n] is not None else mean, mean] for n in riders})
    return {n: np.concatenate([b[n] for b in blocks]) for n in riders}


def stage_match(series, year, target, stage):
    """MotoGP: stage of the 2024-26 format with the same information, to learn from it."""
    if year < 2027 or series.id != "motogp":
        return stage
    if target == "sprint":
        return {"fp1": "fp1", "fp2": "pr", "spq": "q", "fp3": "q", "q": "q"}[stage]
    return {"fp1": "fp1", "fp2": "pr", "spq": "pr", "fp3": "fp2", "q": "q", "sprint": "sprint"}[stage]


class Target:
    """Everything learnt for the Sprint or for the race, stage by stage."""

    def __init__(self, name):
        self.name = name
        self.pace_rows = {}       # stage -> [(features, gap %, race number)]
        self.place_rows = {}      # stage -> [(expected gap, grid term, place among finishers, race number, habits)]
        self.tyre_rows = {}       # stage, axis -> [(features, compound)]
        self.level = []           # (track, stage -> reference -> median race pace / reference, year)
        self.races = 0


def grid_term(place, count):
    """Places on the grid count more at the front: 0 for the average place."""
    return float(np.sqrt(place) - np.mean(np.sqrt(np.arange(1, max(count, 2) + 1))))


def references(event, target, sessions):
    """Lap times of the weekend the race pace is worked out from, best one first: median pace of the races
    already run, of the quickest long runs, fastest lap. Only the sessions of pace_sessions."""
    out, sessions = {}, pace_sessions(event, sessions)
    for s in event.series.before(target):
        if s in sessions and s in event.median_pace:
            out[s] = event.median_pace[s]
    runs = [float(np.median([r[1] for r in event.long_laps[s]])) for s in sessions if len(event.long_laps.get(s, [])) > 40]
    if runs:
        out["long"] = min(runs)
    laps = [min(event.laps[x].values()) for s in sessions for x in (("q1", "q2", "grid") if s == "q" else (s,)) if x in event.laps]
    if laps:
        out["lap"] = min(laps)
    return out


def race_level(event, tg, sessions, match):
    """Expected pace of the median rider, seconds: a reference of the weekend times the usual ratio
    (one third the ratio of the last visit to this track, two thirds the median of the last 22 races).
    With FP1 alone: average of what the long runs and the fastest lap say (LEVEL_FP1)."""
    levels, alone = [], pace_sessions(event, sessions) == ["fp1"]
    for name, sec in references(event, tg.name, sessions).items():
        rows = [(t, v[match][name], y) for t, v, y in tg.level if name in v.get(match, {})]
        now = [r for r in rows if era(r[2]) == era(event.year)]
        rows = now if len(now) >= 4 else rows
        if len(rows) >= 4:
            same = [v for t, v, _ in rows if t == event.track]
            usual = float(np.median([v for _, v, _ in rows[-22:]]))
            levels.append(sec * ((same[-1] + 2 * usual) / 3 if same else usual))
            if len(levels) == (LEVEL_FP1 if alone else 1):
                break
    return float(np.exp(np.mean(np.log(levels)))) if levels else None


def draw(place, error, retire, runs):
    """Finishing places (runs x riders) of races drawn at random: expected place, error, chance of retiring."""
    rng = np.random.default_rng(1)
    sim = place + rng.normal(0, error, (runs, len(place)))
    sim[rng.random(sim.shape) < retire] = 99
    return sim.argsort(axis=1).argsort(axis=1) + 1


class Luck:
    """How much of the usual error counts in the chances: learnt from those of the earlier races of the
    championship, by how well they fit what happened (log loss of victory, podium and top ten)."""

    def __init__(self):
        self.loss, self.races, self.waiting = np.zeros(len(LUCK)), 0, []

    def share(self):
        return LUCK[int(self.loss.argmin())] if self.races >= MIN_LUCK else 1.0

    def learn(self, event, s):
        """The forecasts just made for a race, against its result."""
        waiting, self.waiting = self.waiting, []
        if not waiting or not event.pace[s]:
            return
        losses = []
        for riders, place, error, retire in waiting:
            ran = [i for i, n in enumerate(riders) if n in event.stats[s]]
            real = np.array([finish(event.stats[s][riders[i]]) or 99 for i in ran])
            row = []
            for k in LUCK:
                rank, loss = draw(place, k * error, retire, LUCK_RUNS)[:, ran], 0.0
                for top in (1, 3, 10):
                    p = np.clip((rank <= top).mean(axis=0), 0.002, 0.998)
                    loss -= float(np.log(np.where(real <= top, p, 1 - p)).sum())
                row.append(loss)
            losses.append(row)
        self.loss += np.mean(losses, axis=0)
        self.races += 1


def predict(event, tg, hist, stage, luck):
    """Forecast of a target after `stage`: list of riders in expected order, or None without enough data."""
    order = event.series.stages(event.year, tg.name)
    sessions = [s for s in order[:order.index(stage) + 1] if event.done(s)]
    match = stage_match(event.series, event.year, tg.name, stage)
    train = tg.pace_rows.get(match) or []
    riders = entrants(event, sessions)
    if not riders or tg.races < MIN_TRAIN or len(train) < 100:
        return None

    # Tyres
    tyres, sure = {}, {}
    for axis in (0, 1) if event.series.tyres else ():
        x = tyre_features(event, tg.name, sessions, axis)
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
    grid = event.grid(tg.name, sessions)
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
        per_grid = min(b / a, event.series.grid * seen.std() / start.std())
    per_gap, zero = np.polyfit(seen + per_grid * start, y, 1)
    spread = float(np.std(y - zero - per_gap * (seen + per_grid * start)))
    bonus = {n: per_grid * grid_term(grid.get(n, len(grid) + 1), len(grid)) if grid else 0.0 for n in riders}
    score = {n: gap[n] + bonus[n] for n in riders}
    gained = {}                                        # places gained thanks to the habits of the rider
    if grid and tg.name in event.series.habits:
        h = np.array([r[4] for r in use])
        left = y - (zero + per_gap * (seen + per_grid * start))
        coef = np.linalg.solve(h.T @ h + HABIT_PENALTY * np.eye(2), h.T @ left)
        gained = {n: -float(np.dot(coef, hist.habits(n))) for n in riders}
        score = {n: score[n] - gained[n] / per_gap for n in riders}

    # Chances: the usual forecast error and the retirement rate, thousands of times
    place, retire = np.array([zero + per_gap * score[n] for n in riders]), np.array([hist.retire(n) for n in riders])
    rank = draw(place, luck.share() * spread, retire, PROB_RUNS)
    luck.waiting.append((riders, place, spread, retire))

    out = []
    for i, n in enumerate(riders):
        row = {"rider": event.names[n], "gap": round(float(gap[n]), 3)}
        if n in tyres:
            row = {"rider": row["rider"], "tyres": tyres[n], "sure": sure[n], "gap": row["gap"]}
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
    level = {}
    order = event.series.stages(event.year, s)
    for stage in order:
        sessions = [x for x in order[:order.index(stage) + 1] if event.done(x)]
        if not entrants(event, sessions):
            continue
        match, grid = stage_match(event.series, event.year, s, stage), event.grid(s, sessions)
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
        for axis in (0, 1) if event.series.tyres else ():
            t = tyre_features(event, s, sessions, axis)
            tg.tyre_rows.setdefault((match, axis), []).extend((t[n], raced[n][axis]) for n in raced if n in t)
        level[match] = {k: event.median_pace[s] / v for k, v in references(event, s, sessions).items()}
    tg.level.append((event.track, level, event.year))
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


def run(series, events):
    """(event, document) for every GP, in calendar order: each forecast only knows what came before."""
    hist, luck, targets = History(), Luck(), {s: Target(s) for s in series.races}
    for e in events:
        hist.new_season(e.year)
        order = series.session_order(e.year)
        e.dry_sessions = {s for s in order if e.done(s) and e.dry(s)}
        doc = {"season": e.year, "gp": e.short, "round": e.round,
               "wet": [s for s in order if e.done(s) and s not in e.dry_sessions],
               "weather": {s: e.weather[k] for s, k in ((s, "q2" if s == "q" else s) for s in (*order, *series.races)) if k in e.weather},
               "targets": {}}
        for s, tg in targets.items():
            stages = []
            for stage in series.stages(e.year, s):
                if e.done(stage):
                    rows = predict(e, tg, hist, stage, luck)
                    if rows and e.year >= FIRST_TESTED:   # those of 2024 only teach the chances
                        stages.append({"after": stage, "riders": rows})
            learn(e, tg, hist)
            luck.learn(e, s)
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
        for s in series.races:
            hist.add(e, s)


def report(series, docs):
    print(f"{series.label}\ntarget stage   n | places within3 podium winner  pace" + ("  front  rear" if series.tyres else ""))
    for s in series.races:
        for stage in dict.fromkeys(x for order in series.order.values() for x in order):
            er = [st["error"] for d in docs for st in d["targets"].get(s, {}).get("stages", []) if st["after"] == stage and st.get("error")]
            if er:
                m = lambda k: float(np.mean([x[k] for x in er if x.get(k) is not None]))  # noqa: E731
                print(f"{s:6} {stage:6} {len(er):3} | {m('places'):.2f}   {m('within3'):.2f}   {m('podium'):.2f}   "
                      f"{np.mean([x['winner'] == 1 for x in er]):.2f}   {m('pace'):.3f}" + (f"  {m('front'):.2f}  {m('rear'):.2f}" if series.tyres else ""))


def build(series):
    docs, written = [], 0
    current, today = series.current(), date.today()
    for e, doc in run(series, load_events(series)):
        docs.append(doc)
        path = os.path.join(series.out, str(e.year), f"{e.short}.json")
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
    print(f"{series.label} forecast: {written} GP files updated")
    if "--report" in sys.argv:
        report(series, docs)


def main():
    chosen = [a for a in sys.argv[1:] if a in SERIES]
    failed = False
    for series in SERIES.values():
        if chosen and series.id not in chosen:
            continue
        try:
            build(series)
        except Exception:                                      # a championship with bad data does not stop the others
            traceback.print_exc()
            failed = True
    sys.exit(failed)


if __name__ == "__main__":
    main()
