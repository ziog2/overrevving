#!/usr/bin/env python3
"""
Overrevving - report card of the forecasts: what was forecast and what happened, race by race.

Reads data/forecast/<series>/<year>/ (build_forecast.py, build_f1_forecast.py), where every forecast only
uses what was known at that moment, so the races of the past are marked like the ones to come.
Writes data/forecast_scores/<series>/<year>.json and all.json (forecast.html and export_sqlite.py):

  races    every race: marks of the last forecast before the start, marks of the grid taken as a forecast,
           average error after each session, and rows [name, forecast place, real place (null = not classified),
           forecast pace, real pace] (pace not in F1, which only forecasts places)
  totals   average of the races that count, for each kind of race and all together ("all")
  chances  riders given a chance in a range: how many, average chance given, how many made it
  riders   races, places better (+) or worse (-) than forecast, average distance

Places are counted among the classified riders, as in the "error" of the forecast files.
Wet races are shown but do not count: the forecasts are for a dry race. Cancelled races are left out.

Usage: build_forecast_scores.py (always everything, about a second; files are written only when they change).
"""

import json
import math
import os
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
OUT = os.path.join(DATA, "forecast_scores")
SERIES = ("motogp", "moto2", "moto3", "sbk", "f1")
TARGETS = ("sprint", "race", "race1", "spr", "race2", "S", "R")
CHANCES = {"win": 1, "podium": 3, "top10": 10}
RANGES = (0, 0.1, 0.25, 0.5, 0.75, 1.01)
MIN_CLASSIFIED = 8


def read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def write(path, doc):
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                return 0
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return 1


def mean(values, digits=2):
    values = [v for v in values if v is not None]
    # fsum: the same last digit with every version of Python
    return round(math.fsum(values) / len(values), digits) if values else None


def ranks(names, place):
    """Places among these riders only."""
    return {n: i for i, n in enumerate(sorted(names, key=lambda n: place[n]), 1)}


def marks(order, real):
    """order: riders as forecast, first one first. real: rider -> place, None if not classified."""
    both = [n for n in order if real.get(n)]
    if len(both) < MIN_CLASSIFIED:
        return None
    mine, true = {n: i for i, n in enumerate(both, 1)}, ranks(both, real)
    diff = [abs(mine[n] - true[n]) for n in both]
    return {"places": mean(diff), "within3": mean([d <= 3 for d in diff], 3),
            "podium": sum(1 for n in order[:3] if (real.get(n) or 99) <= 3), "winner": int(real.get(order[0]) == 1)}


def rounds(series, year):
    """File name of the forecast -> name and date of the event, value of ?round= of its page."""
    cal = calendar_io.load_calendar(year)
    if series == "f1":
        doc = read(os.path.join(DATA, "f1", f"{year}_season.json")) or {}
        return {f"{r['round']:02d}": {"name": r["name"], "date": r["date"], "link": str(r["round"])} for r in doc.get("rounds", [])}
    if series == "sbk":
        return {r["code"]: {"name": r["name"], "date": r["date"], "link": r["code"]} for r in cal["series"].get("sbk", []) if r.get("code")}
    dates = {r["round"]: r["date"] for r in cal["series"].get(series) or cal["series"].get("motogp", [])}
    return {r["short"]: {"name": r["location"], "date": dates.get(int(r["round"][1:])), "link": r["round"]} for r in cal.get("motogp_rounds", [])}


def race_day(info, target):
    """The date of an event is its Sunday: Sprints and Race 1 of WorldSBK are the day before."""
    if not info["date"] or target not in ("sprint", "race1", "S"):
        return info["date"]
    return (date.fromisoformat(info["date"]) - timedelta(days=1)).isoformat()


def driver_names(year):
    doc = read(os.path.join(DATA, "f1", f"{year}_season.json")) or {}
    return {d["code"]: f"{d['first']} {d['last']}" for d in doc.get("drivers", [])}


def races_of(series, year):
    folder = os.path.join(DATA, "forecast", series, str(year))
    info = rounds(series, year)
    names = driver_names(year) if series == "f1" else {}
    out = []
    for file in os.listdir(folder):
        gp = file[:-5]
        doc = read(os.path.join(folder, file)) or {}
        for target, t in (doc.get("targets") or {}).items():
            if t.get("cancelled") or not t.get("actual"):
                continue
            event = info.get(gp) or {"name": gp, "date": None, "link": gp}
            who = "code" if series == "f1" else "rider"
            shown = lambda n: names.get(n, n)  # noqa: E731
            real = {shown(n): (r if series == "f1" else r["pos"]) for n, r in t["actual"].items()}
            pace = {} if series == "f1" else {n: r.get("pace") for n, r in t["actual"].items()}
            stages = [(s["after"], s.get("riders") or s.get("drivers")) for s in t["stages"]]
            order = [[shown(r[who]) for r in rows] for _, rows in stages]
            mark = marks(order[-1], real)
            if not mark:
                continue
            last = [{**r, "name": shown(r[who])} for r in stages[-1][1]]
            race = {"gp": gp, **event, "date": race_day(event, target), "target": target, "after": stages[-1][0],
                    "counts": not t.get("wet"), **mark}
            if not t.get("wet"):
                off = [abs(r["pace"] - pace[r["name"]]) for r in last if r.get("pace") and pace.get(r["name"]) and real.get(r["name"])]
                race["pace"] = mean(off, 3)
                tyres = [(r["tyres"], t["actual"][r["name"]].get("tyres")) for r in last if r.get("tyres") and r["name"] in t["actual"]]
                tyres = [(a, b) for a, b in tyres if b]
                if tyres:
                    race["front"], race["rear"] = (mean([a[i] == b[i] for a, b in tyres], 3) for i in (0, 1))
            grid = {r["name"]: r["grid"] for r in last if r.get("grid")}
            if grid:
                # Riders without a place on the grid start last, in forecast order
                race["grid"] = marks(sorted(order[-1], key=lambda n: grid.get(n, 99)), real)
            race["stages"] = [[after, (marks(o, real) or {}).get("places")] for (after, _), o in zip(stages, order)]
            race["rows"] = [[r["name"], r["pos"], real[r["name"]]] + ([r.get("pace"), pace.get(r["name"])] if r.get("pace") else []) for r in last if r["name"] in real]
            race["_last"] = [r for r in last if r["name"] in real]
            out.append(race)
    return sorted(out, key=lambda r: (r["date"] or "", r["gp"], TARGETS.index(r["target"])))


def total(races):
    grid = [r for r in races if r.get("grid")]
    out = {"races": len(races), "places": mean([r["places"] for r in races]), "within3": mean([r["within3"] for r in races], 3),
           "winner": sum(r["winner"] for r in races), "podium": sum(r["podium"] for r in races),
           "pace": mean([r.get("pace") for r in races], 3), "front": mean([r.get("front") for r in races], 3), "rear": mean([r.get("rear") for r in races], 3)}
    if grid:
        out["grid"] = {"races": len(grid), "forecast": mean([r["places"] for r in grid]), "places": mean([r["grid"]["places"] for r in grid]),
                       "winner": sum(r["grid"]["winner"] for r in grid), "podium": sum(r["grid"]["podium"] for r in grid),
                       "better": sum(r["places"] < r["grid"]["places"] for r in grid), "worse": sum(r["places"] > r["grid"]["places"] for r in grid)}
    stages = {}
    for r in races:
        for after, places in r["stages"]:
            stages.setdefault(after, []).append(places)
    # In the order of the weekend: a session is in every list after those that come before it
    longest = {s: max(i for r in races for i, (a, _) in enumerate(r["stages"]) if a == s) for s in stages}
    out["stages"] = [[s, len(stages[s]), mean(stages[s])] for s in sorted(stages, key=longest.get)]
    return {k: v for k, v in out.items() if v is not None}


def totals(races):
    counted = [r for r in races if r["counts"]]
    out = {}
    if counted:
        for t in TARGETS:
            some = [r for r in counted if r["target"] == t]
            if some:
                out[t] = total(some)
        out["all"] = total(counted)
    return out


def chances(races):
    out = {}
    for kind, places in CHANCES.items():
        given = [(r[kind], (dict((n, p) for n, _, p, *_ in race["rows"])[r["name"]] or 99) <= places)
                 for race in races if race["counts"] for r in race["_last"]]
        rows = []
        for lo, hi in zip(RANGES, RANGES[1:]):
            some = [(c, ok) for c, ok in given if lo <= c < hi]
            if some:
                rows.append([round(lo * 100), min(100, round(hi * 100)), len(some), mean([c for c, _ in some], 3), sum(ok for _, ok in some)])
        out[kind] = rows
    return out


def riders(races):
    seen = {}
    for race in races:
        if not race["counts"]:
            continue
        both = {n: (p, real) for n, p, real, *_ in race["rows"] if real}
        mine, true = (ranks(both, {n: v[i] for n, v in both.items()}) for i in (0, 1))
        for n in both:
            seen.setdefault(n, []).append(mine[n] - true[n])
    return [{"name": n, "races": len(d), "better": mean(d), "distance": mean([abs(x) for x in d])}
            for n, d in sorted(seen.items(), key=lambda t: (-sum(t[1]) / len(t[1]), t[0]))]


def main():
    written = 0
    for series in SERIES:
        folder = os.path.join(DATA, "forecast", series)
        every, seasons = [], {}
        for year in sorted(int(y) for y in os.listdir(folder) if y.isdigit()) if os.path.isdir(folder) else ():
            races = races_of(series, year)
            if not races:
                continue
            every += races
            seasons[year] = totals(races)
            doc = {"season": year, "series": series, "totals": seasons[year], "chances": chances(races), "riders": riders(races),
                   "races": [{k: v for k, v in r.items() if k != "_last" and v is not None} for r in races]}
            written += write(os.path.join(OUT, series, f"{year}.json"), doc)
        if every:
            written += write(os.path.join(OUT, series, "all.json"), {"series": series, "seasons": seasons, "totals": totals(every), "chances": chances(every)})
    print(f"Forecast scores: {written} files updated")


if __name__ == "__main__":
    main()
