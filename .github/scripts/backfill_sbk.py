#!/usr/bin/env python3
"""
Loads past WorldSBK seasons from the official WorldSBK API
(api.wsbk.pulselive.com: free, no key), with the same code that updates the
season in progress (update_series.update_sbk).

    python3 .github/scripts/backfill_sbk.py 2025 2024

For every year it writes:
  data/sbk/results_<year>.json   every classified rider of Race 1, Superpole
                                 Race and Race 2 of every round
  data/sbk/<year>.json           final standings (riders with points per round,
                                 constructors, teams) shown by category.html
  data/calendars/<year>.json     series "sbk" (the other series are kept)
  data/grid/<year>/sbk.json      "Season at a glance"
and adds "sbk" to the season in data/season.json "archive" (season selector).
The season in progress and its files are not touched.
"""
import json
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
import update_series  # noqa: E402
import build_results_grid  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR


def write(path, obj, indent=2):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=indent)
        f.write("\n")


def load_year(year):
    standings = {}
    # Full reload: results already stored are fetched again
    old = os.path.join(BASE_DIR, "data", "sbk", f"results_{year}.json")
    if os.path.exists(old):
        os.remove(old)
    cal = calendar_io.load_calendar(year)
    cal.setdefault("series", {})
    if not update_sbk_checked(standings, cal, year):
        return False
    calendar_io.save_calendar(cal)

    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d") + " · Final standings"
    write(os.path.join(BASE_DIR, "data", "sbk", f"{year}.json"), {
        "season": year, "category": "sbk", "lastUpdated": stamp,
        "calendar": cal["series"].get("sbk", []),
        "riders": standings.get("sbk", []),
        "constructors": standings.get("sbk_constructors", []),
        "teams": standings.get("sbk_teams", []),
    })

    grid = build_results_grid.build_sbk(year, standings.get("sbk", []))
    if grid:
        path = os.path.join(BASE_DIR, "data", "grid", str(year), "sbk.json")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(json.dumps({"season": year, "category": "sbk", **grid},
                               ensure_ascii=False, separators=(",", ":")) + "\n")

    season = calendar_io.load_season()
    cats = season.setdefault("archive", {}).setdefault(str(year), [])
    if "sbk" not in cats:
        cats.append("sbk")
    season["archive"] = dict(sorted(season["archive"].items()))
    with open(calendar_io.season_path(), "w", encoding="utf-8") as f:
        f.write(json.dumps(season, indent=2) + "\n")

    results = update_series.load_json(os.path.join(BASE_DIR, "data", "sbk", f"results_{year}.json"), {})
    rounds = results.get("rounds", {})
    incomplete = [c for c, e in rounds.items() if not e.get("complete")]
    riders = standings.get("sbk", [])
    print(f"✓ SBK {year}: {len(cal['series'].get('sbk', []))} rounds in the calendar, "
          f"{len(rounds)} with results ({len(incomplete)} incomplete: {', '.join(incomplete) or '-'}), "
          f"{len(riders)} riders, champion {riders[0]['name'] if riders else '-'} ({riders[0]['pts'] if riders else 0} pts)")
    # Points per round are worked out from the race results; the totals are the
    # official ones. A difference means a penalty or a result changed later.
    for r in riders:
        if sum(r["history"]) != r["pts"]:
            print(f"   ⚠ {r['name']}: official {r['pts']} pts, sum of the races {sum(r['history']):g}")
    return True


def update_sbk_checked(standings, cal, year):
    try:
        return update_series.update_sbk(standings, cal, year)
    except Exception as e:  # noqa: BLE001
        print(f"⚠ SBK {year}: {e}")
        return False


def main():
    years = [int(y) for y in sys.argv[1:]]
    current = int(calendar_io.load_season()["year"])
    failed = []
    for year in years:
        if year >= current:
            print(f"Season {year} is not a past season (season in progress: {current}).")
            failed.append(year)
            continue
        if not load_year(year):
            failed.append(year)
    if failed:
        print("Seasons not loaded:", " ".join(map(str, failed)))
        sys.exit(1)


if __name__ == "__main__":
    main()
