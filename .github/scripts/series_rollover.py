#!/usr/bin/env python3
"""
Switches each championship to the new year at its own first race weekend.

data/season.json:
  year     season of MotoGP/Moto2/Moto3 (season_rollover.js, first Grand Prix)
  series   season in progress of every championship, e.g. WorldSBK is already
           2027 in February while MotoGP is still 2026
  archive  finished seasons of every championship (season menus)

Runs right after season_rollover.js. When a championship starts its new season
the final standings stay in data/<series>/<old year>.json and its live
standings (data/standings_latest.json) are emptied, so old points are never
saved under the new year. Supercross is not here: its season comes from the
standings page (sx_season).

For tests: ROLLOVER_TODAY=YYYY-MM-DD.
"""
import json
import os
import sys
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
MOTO = ("motogp", "moto2", "moto3")
OTHERS = ("sbk", "mxgp", "mx2", "f1")
SUPERCROSS = ("sx450", "sx250e", "sx250w")
TODAY = os.environ.get("ROLLOVER_TODAY") or date.today().isoformat()


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def has_started(cat, year, events):
    """True from the first day of the first race weekend of `year`."""
    if any(e["series"] == cat and e.get("kind") == "race" and str(e.get("start"))[:4] == str(year)
           and e["start"][:10] <= TODAY for e in events):
        return True
    # Race days (Sunday) in the calendar file: the weekend starts two days before
    rounds = calendar_io.load_calendar(year).get("series", {}).get(cat, [])
    limit = (date.fromisoformat(TODAY) + timedelta(days=2)).isoformat()
    return any(str(year) <= str(r.get("date")) <= limit for r in rounds)


def switch(cat, old, season, standings):
    """Keep the final standings of `old` and empty the live ones."""
    path = os.path.join(DATA, cat, f"{old}.json")
    if standings.get(cat) and not (load(path, {}) or {}).get("riders"):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"season": old, "category": cat, "lastUpdated": standings.get("_updated", ""),
                       "calendar": calendar_io.load_calendar(old).get("series", {}).get(cat, []),
                       "riders": standings[cat], "constructors": standings.get(f"{cat}_constructors", []),
                       "teams": standings.get(f"{cat}_teams", [])}, f, indent=2, ensure_ascii=False)
    for key in (cat, f"{cat}_constructors", f"{cat}_teams"):
        if key in standings:
            standings[key] = []
    archive(season, old, cat)


def archive(season, year, cat):
    cats = season.setdefault("archive", {}).setdefault(str(year), [])
    if cat not in cats:
        cats.append(cat)


def main():
    season = calendar_io.load_season()
    before = json.dumps(season)
    year = int(season["year"])
    series = season.setdefault("series", {})
    standings_path = os.path.join(DATA, "standings_latest.json")
    standings = load(standings_path, {})
    events = (load(os.path.join(DATA, "schedule.json"), {}) or {}).get("events", [])
    switched = False

    for cat in MOTO + OTHERS:
        current = int(series.setdefault(cat, year))
        new = year if cat in MOTO else current + 1
        if new <= current or (cat in OTHERS and not has_started(cat, new, events)):
            continue
        switch(cat, current, season, standings)
        series[cat] = new
        switched = True
        print(f"→ {cat}: stagione {new}")
        if cat == "motogp":
            for sx in SUPERCROSS:
                archive(season, current, sx)

    if switched:
        with open(standings_path, "w", encoding="utf-8") as f:
            json.dump(standings, f, ensure_ascii=False, indent=2)
    if json.dumps(season) != before:
        season["archive"] = dict(sorted(season.get("archive", {}).items()))
        with open(calendar_io.season_path(), "w", encoding="utf-8") as f:
            f.write(json.dumps(season, indent=2) + "\n")
    print("Stagioni in corso:", " ".join(f"{c}={y}" for c, y in series.items()))


if __name__ == "__main__":
    main()
