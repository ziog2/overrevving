#!/usr/bin/env python3
"""
Overrevving - tyres used in every MotoGP session, Sprint and race included.

Source: the official Analysis PDFs (resources.motogp.com), the same ones of the laps.
Writes data/tyres/motogp/<year>.json:
  {"season": 2026, "rounds": {"ITA": {"race": {"Marco Bezzecchi": [["M", "M", 23]]}}},
   "makers": {"ITA": {"Marco Bezzecchi": "Aprilia"}}}
One [front, rear, laps] per run, in order. Compounds: S, M, H; W = wet tyre, I = intermediate.
Sessions: fp1, pr, fp2, fp3, spq, q1, q2, sprint, wup, race (race = the restart where there was one).

Usage: update_motogp_tyres.py [--all]
Season in progress at every run: only the sessions with results and without tyres yet are read,
until a week after the GP. --all reads what is missing in every season.
Runs after build_round_files.js: rider names are those of the GP files, matched by race number.
"""

import io
import json
import os
import re
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta

import pypdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
BASE_URL = "https://resources.motogp.com/files/results"
# Folder of each session. Sprint Qualifying is new in 2027: its folder name has to be confirmed there
FOLDERS = {"fp1": ("FP1",), "pr": ("PR",), "fp2": ("FP2",), "fp3": ("FP3",), "spq": ("SPQ", "SQ"), "q1": ("Q1",), "q2": ("Q2",),
           "sprint": ("SPR",), "wup": ("WUP",), "race": ("RAC2", "RAC")}
HEADER = re.compile(r"(?m)^(\d{1,2})\s+[^\n]*?\s+[A-Z]{3}\s*([A-ZÀ-ÖØ-Þ][^\n]+?)\s*(?:\d+(?:st|nd|rd|th)|NC|unfinished|DSQ|DNF|DNS)[^\n]*?\s+Runs\s*=\s*\d+")
RUN = re.compile(r"\d+\s*(Slick|Wet|Inter\w*)-([A-Za-z]+)\s*(Slick|Wet|Inter\w*)-([A-Za-z]+)", re.I)
LAP = re.compile(r"\d+'\d{2}\.\d{3}\*?\s*\d{1,2}\s+\d{1,2}\.\d{3}")


MAKER = re.compile(r"\b(DUCATI|APRILIA|KTM|HONDA|YAMAHA|GASGAS)\b")
MAKER_NAMES = {"KTM": "KTM", "GASGAS": "KTM"}  # GASGAS = KTM bikes (2024)


def compound(kind, name):
    kind = kind[0].upper()
    return name[0].upper() if kind == "S" else kind


def parse(pdf):
    """{race number: (name in the PDF, make, [[front, rear, laps], ...])}"""
    text = "\n".join(p.extract_text() for p in pypdf.PdfReader(io.BytesIO(pdf)).pages)
    heads, out = list(HEADER.finditer(text)), {}
    for i, h in enumerate(heads):
        block = text[h.end():heads[i + 1].start() if i + 1 < len(heads) else len(text)]
        runs = list(RUN.finditer(block))
        rows = []
        for k, r in enumerate(runs):
            laps = len(LAP.findall(block[r.end():runs[k + 1].start() if k + 1 < len(runs) else len(block)]))
            if laps:
                rows.append([compound(r[1], r[2]), compound(r[3], r[4]), laps])
        if rows:
            make = MAKER.search(block[:120])
            out[int(h[1])] = (h[2].strip().title(), make and MAKER_NAMES.get(make[1], make[1].title()), rows)
    return out


def download(url):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        if e.code not in (403, 404):
            print(f"  [HTTP {e.code}] {url}")
    except OSError as e:
        print(f"  [Network] {url} -> {e}")
    return None


def read(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def last_day(gp):
    try:
        return datetime.strptime(str(gp.get("date", "")).split(" - ")[-1], "%d %b %Y").date()
    except ValueError:
        return date.max


def rider_names(g, short):
    names = {}
    for key, block in g.items():
        if key.endswith("_STINTS_DATA"):
            for name, r in (block.get(short) or {}).items():
                if str(r.get("number", "")).isdigit():
                    names[int(r["number"])] = name
    for st in (g.get("EVENT_STATS_DATA", {}).get(short) or {}).values():
        for r in st.get("riders") or []:
            if str(r.get("number", "")).isdigit():
                names[int(r["number"])] = r["rider"]
    return names


def read_session(job):
    year, short, sess = job
    for folder in FOLDERS[sess]:
        pdf = download(f"{BASE_URL}/{year}/{short}/MotoGP/{folder}/Analysis.pdf")
        if not pdf:
            continue
        try:
            tyres = parse(pdf)
        except Exception as e:  # noqa: BLE001 - a broken PDF must not stop the others
            print(f"  ! {year} {short} {folder}: {e}")
            continue
        if tyres:
            return tyres
    return {}


def main():
    current = int(calendar_io.load_season()["year"])
    everything = "--all" in sys.argv
    years = sorted(int(y) for y in os.listdir(os.path.join(DATA, "rounds")) if y.isdigit()) if everything else [current]
    for year in years:
        path = os.path.join(DATA, "tyres", "motogp", f"{year}.json")
        doc = read(path, {"season": year, "rounds": {}, "makers": {}})
        jobs, names = [], {}
        for gp in calendar_io.load_calendar(year).get("motogp_rounds", []):
            short = gp["short"]
            if not everything and last_day(gp) + timedelta(days=7) < date.today():
                continue
            g = read(os.path.join(DATA, "rounds", str(year), "motogp", f"{short}.json"), {}).get("globals", {})
            results = g.get("STATIC_EVENT_DATA", {}).get(short) or {}
            names[short] = rider_names(g, short)
            jobs += [(year, short, s) for s in FOLDERS if results.get(s) and s not in doc["rounds"].get(short, {})]
        with ThreadPoolExecutor(4) as pool:
            done = list(zip(jobs, pool.map(read_session, jobs)))
        added = 0
        for (_, short, sess), tyres in done:
            if tyres:
                rows = {names[short].get(n, name): runs for n, (name, _, runs) in tyres.items()}
                doc["makers"].setdefault(short, {}).update({names[short].get(n, name): make for n, (name, make, _) in tyres.items() if make})
                doc["rounds"].setdefault(short, {})[sess] = dict(sorted(rows.items()))
                added += 1
        if added:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        print(f"MotoGP tyres {year}: {added} new sessions, {len(jobs) - added} without a readable PDF")


if __name__ == "__main__":
    main()
