#!/usr/bin/env python3
"""
Past seasons of F1, MXGP, MX2 and AMA Supercross (home page season menu,
f1.html?year=). Free public sources, no key:
  F1        Jolpica (calendar, results, standings) + OpenF1 (sessions, laps):
            data/f1/<year>_season.json, data/rounds/<year>/f1/<NN>.json,
            data/f1/<year>.json (final standings), series.f1 of data/calendars/<year>.json
  MXGP, MX2, Supercross  update_offroad.py: calendar, every session of every round
            (data/rounds/<year>/<class>/), final standings (data/<class>/<year>.json);
            update_offroad_events.py: laps, sectors and statistics of the event pages
Every series loaded joins "archive" of data/season.json.

Usage: backfill_series.py 2025 2024
"""
import json
import os
import sys

os.environ.setdefault("F1_TIME_BUDGET", "7200")  # a whole past season of OpenF1 sessions
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
import update_f1  # noqa: E402
import update_offroad  # noqa: E402
import update_offroad_events  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR


def load_f1(year):
    try:
        update_f1.main(year)
    except Exception as e:  # noqa: BLE001
        print(f"! F1 {year}: {e}")
    return ["f1"] if os.path.exists(os.path.join(BASE_DIR, "data", "f1", f"{year}.json")) else []


def main():
    years = sorted({int(a) for a in sys.argv[1:] if a.isdigit()}, reverse=True)
    current = int(calendar_io.load_season()["year"])
    years = [y for y in years if y < current]
    if not years:
        print("Nessuna stagione passata indicata")
        return
    loaded = {y: load_f1(y) for y in years}
    for y, cats in update_offroad.main(years).items():
        loaded[y] += cats
    try:  # laps and statistics of the event pages
        update_offroad_events.main(years)
    except Exception as e:  # noqa: BLE001
        print(f"! laps MXGP/MX2/SX: {e}")

    path = os.path.join(BASE_DIR, "data", "season.json")
    with open(path, encoding="utf-8") as f:
        season = json.load(f)
    archive = season.setdefault("archive", {})
    for y, cats in loaded.items():
        lst = archive.setdefault(str(y), [])
        lst += [c for c in cats if c not in lst]
    with open(path, "w", encoding="utf-8") as f:
        f.write(json.dumps(season, indent=2) + "\n")
    print("✓ data/season.json archive:", {y: archive[str(y)] for y in years})


if __name__ == "__main__":
    main()
