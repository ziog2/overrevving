#!/usr/bin/env python3
"""
Overrevving - "Season at a glance" results grid for the season pages.

Builds data/grid/<year>/<category>.json: for each championship with per-race results
(MotoGP, Moto2, Moto3, WorldSBK) one row per rider and one cell per round
with the finishing position, so the pages load a few KB instead of every
round file. Written only when the content changes.

Sources (already produced earlier in the workflow)
  - data/rounds/<year>/<class>/<GP>.json  (MotoGP/Moto2/Moto3: race and sprint)
  - data/sbk/results_<year>.json          (WorldSBK: race 1, superpole race, race 2)
  - data/calendars/<year>.json            (round order and names)
  - data/standings_latest.json            (rider order = championship order)

Cell = [text, class, sprint_win, tooltip]; class is p1/p2/p3 (podium),
pts (points), out (not classified) or "" (classified, no points).
"""

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR
OUT_LABEL = {
    "OUTSTND": "DNF", "NOTFINISHFIRST": "DNF", "OUTOFLAPS": "NC", "NOTSTARTED": "DNS",
    "NOTONRESTARTGRID": "DNS", "DISQUALIFIED": "DSQ",
}


def read(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def moto_outcome(row):
    """(position or None, label) of one MotoGP-class result row."""
    if row.get("status") == "INSTND" and row.get("pos"):
        return row["pos"], str(row["pos"])
    return None, OUT_LABEL.get(row.get("status"), "DNF" if row.get("laps") else "DNS")


def cell_class(pos, pts):
    if pos is None:
        return "out"
    if pos <= 3:
        return f"p{pos}"
    return "pts" if pts else ""


def ordered_riders(standings, names_seen):
    order = [r["name"] for r in standings]
    extra = sorted(n for n in names_seen if n not in order)
    totals = {r["name"]: r.get("pts", 0) for r in standings}
    return [(n, totals.get(n, 0)) for n in order + extra]


def build_moto(year, cls, cal, standings):
    rounds, per_rider = [], {}
    for i, gp in enumerate(cal.get("motogp_rounds", [])):
        doc = read(os.path.join(BASE_DIR, "data", "rounds", str(year), cls, f'{gp["short"]}.json'))
        ev = ((doc or {}).get("globals", {}).get("STATIC_EVENT_DATA", {}) or {}).get(gp["short"], {})
        race, sprint = ev.get("race") or [], ev.get("sprint") or []
        if not race and not sprint:
            continue
        rounds.append({"code": gp["short"], "name": gp.get("name", gp["short"]), "round": gp.get("round") or f"R{i + 1:02d}"})
        idx = len(rounds) - 1
        spr = {r["rider"]: r for r in sprint}
        riders = {r["rider"] for r in race} | set(spr)
        race_by = {r["rider"]: r for r in race}
        for rider in riders:
            row = race_by.get(rider)
            srow = spr.get(rider)
            if row:
                pos, label = moto_outcome(row)
                pts = row.get("pts") or 0
            else:
                pos, label, pts = None, "", 0
            spos, slabel = moto_outcome(srow) if srow else (None, "")
            spts = (srow or {}).get("pts") or 0
            tip = f'{gp.get("name", gp["short"])}: ' + (f"race {label}, {pts:g} pts" if row else "no race result")
            if srow:
                tip += f" · sprint {slabel}, {spts:g} pts"
            cls_name = cell_class(pos, pts) if row else ""
            per_rider.setdefault(rider, {})[idx] = [label, cls_name, 1 if spos == 1 else 0, tip]
    if not rounds:
        return None
    rows = []
    for name, pts in ordered_riders(standings, per_rider.keys()):
        cells = [per_rider.get(name, {}).get(i, ["", "", 0, ""]) for i in range(len(rounds))]
        if any(c[0] for c in cells):
            rows.append({"name": name, "pts": pts, "cells": cells})
    return {"rounds": rounds, "riders": rows, "note": "Main race finishing position · S = sprint win"}


def build_sbk(year, standings):
    doc = read(os.path.join(BASE_DIR, "data", "sbk", f"results_{year}.json"))
    if not doc or not doc.get("rounds"):
        return None
    entries = sorted(doc["rounds"].items(), key=lambda kv: kv[1].get("round") or 0)
    rounds, per_rider = [], {}
    for code, e in entries:
        races = e.get("races", {})
        if not any(r.get("rows") for r in races.values()):
            continue
        rounds.append({"code": code, "name": e.get("name") or code, "round": e.get("round")})
        idx = len(rounds) - 1
        by = {}
        for key in ("race1", "superpole_race", "race2"):
            for r in races.get(key, {}).get("rows", []):
                by.setdefault(r["rider"], {})[key] = r
        for rider, res in by.items():
            parts, best, pts_total, tip = [], None, 0, []
            for key, lab in (("race1", "R1"), ("race2", "R2")):
                r = res.get(key)
                if not r:
                    parts.append("–")
                    continue
                pos = r.get("pos")
                parts.append(str(pos) if pos else ("DNF" if r.get("laps") else "DNS"))
                pts_total += r.get("pts") or 0
                if pos and (best is None or pos < best):
                    best = pos
                tip.append(f'{lab} {pos or r.get("status", "")}')
            sp = res.get("superpole_race")
            if sp:
                pts_total += sp.get("pts") or 0
                tip.insert(1, f'SPR {sp.get("pos") or sp.get("status", "")}')
            text = "·".join(p if p != "DNF" and p != "DNS" else "×" for p in parts)
            all_out = best is None
            cls_name = "out" if all_out else cell_class(best, pts_total)
            per_rider.setdefault(rider, {})[idx] = [
                text, cls_name, 1 if sp and sp.get("pos") == 1 else 0,
                f'{e.get("name") or code}: ' + ", ".join(tip) + f" · {pts_total:g} pts"]
    if not rounds:
        return None
    rows = []
    for name, pts in ordered_riders(standings, per_rider.keys()):
        cells = [per_rider.get(name, {}).get(i, ["", "", 0, ""]) for i in range(len(rounds))]
        if any(c[0] for c in cells):
            rows.append({"name": name, "pts": pts, "cells": cells})
    return {"rounds": rounds, "riders": rows, "note": "Race 1 · Race 2 position (× = not classified) · S = superpole race win"}


def main():
    season = calendar_io.load_season()
    st = read(os.path.join(BASE_DIR, "data", "standings_latest.json"), {}) or {}
    grids = []
    for cls in ("motogp", "moto2", "moto3"):
        year = calendar_io.series_season(cls, season)
        grids.append((cls, year, build_moto(year, cls, calendar_io.load_calendar(year), st.get(cls, []))))
    year = calendar_io.series_season("sbk", season)
    grids.append(("sbk", year, build_sbk(year, st.get("sbk", []))))
    for cat, year, grid in grids:
        if not grid:
            continue
        grid = {"season": year, "category": cat, **grid}
        path = os.path.join(BASE_DIR, "data", "grid", str(year), f"{cat}.json")
        text = json.dumps(grid, ensure_ascii=False, separators=(",", ":")) + "\n"
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                if f.read() == text:
                    print(f"= {cat} results grid unchanged")
                    continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        print(f"✓ data/grid/{year}/{cat}.json: {len(grid['rounds'])} rounds, {len(grid['riders'])} riders")


if __name__ == "__main__":
    main()
