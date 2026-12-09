#!/usr/bin/env python3
"""
Past seasons of F1, MXGP, MX2 and AMA Supercross (home page season menu,
f1.html?year=). Free public sources, no key:
  F1        Jolpica (calendar, results, standings) + OpenF1 (sessions, laps):
            data/f1/<year>_season.json, data/rounds/<year>/f1/<NN>.json,
            data/f1/<year>.json (final standings), series.f1 of data/calendars/<year>.json
  MXGP/MX2  mxgpresults.com/<class>/<year>/standings -> data/<class>/<year>.json
  SX        mxgpresults.com/sx/standings (every season on one page, <section id="<year>">)
            -> data/sx450|sx250e|sx250w/<year>.json
Every series loaded joins "archive" of data/season.json.

Usage: backfill_series.py 2025 2024
"""
import json
import os
import re
import sys
from datetime import datetime

os.environ.setdefault("F1_TIME_BUDGET", "7200")  # a whole past season of OpenF1 sessions
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
import update_f1  # noqa: E402
from update_series import http, parse_mx_standings  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR
SX_PAGES = {"sx450": "https://mxgpresults.com/sx/standings/",
            "sx250e": "https://mxgpresults.com/sx/standings/250sxe",
            "sx250w": "https://mxgpresults.com/sx/standings/250sxw"}


def write_doc(cat, year, riders, makers, calendar=None):
    path = os.path.join(BASE_DIR, "data", cat, f"{year}.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    doc = {"season": year, "category": cat,
           "lastUpdated": f"{year} final standings · {datetime.now().strftime('%Y-%m-%d')}",
           "calendar": calendar or [], "riders": riders, "constructors": makers, "teams": []}
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=2, ensure_ascii=False)
    print(f"✓ data/{cat}/{year}.json ({len(riders)} riders)")


def load_mx(year):
    done = []
    for cid in ("mxgp", "mx2"):
        try:
            html = http(f"https://mxgpresults.com/{cid}/{year}/standings", as_json=False)
            title = re.search(r"<title>[^<]*?(\d{4})", html)
            if not title or int(title.group(1)) != year:
                print(f"! {cid} {year}: page of another season")
                continue
            riders, makers = parse_mx_standings(html)
            if riders:
                cal = calendar_io.load_calendar(year).get("series", {}).get(cid, [])
                write_doc(cid, year, riders, makers, cal)
                done.append(cid)
        except Exception as e:  # noqa: BLE001
            print(f"! {cid} {year}: {e}")
    return done


def load_sx(years, pages):
    done = {y: [] for y in years}
    for cid, url in SX_PAGES.items():
        html = pages.get(url)
        if html is None:
            try:
                html = pages[url] = http(url, as_json=False)
            except Exception as e:  # noqa: BLE001
                print(f"! {cid}: {e}")
                continue
        for y in years:
            m = re.search(r'<section[^>]*id="%d"[^>]*>(.*?)</section>' % y, html, re.S)
            if not m:
                print(f"! {cid} {y}: season not on the page")
                continue
            riders, makers = parse_mx_standings(m.group(1))
            if riders:
                write_doc(cid, y, riders, makers, calendar_io.load_calendar(y).get("series", {}).get(cid, []))
                done[y].append(cid)
    return done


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
    loaded = {y: load_mx(y) + load_f1(y) for y in years}
    for y, cats in load_sx(years, {}).items():
        loaded[y] += cats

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
