#!/usr/bin/env python3
"""
Overrevving - season statistics and "Season at a glance" grid of MXGP, MX2 and Supercross.

Same files and same layout as the other championships (build_season_stats.py and
build_results_grid.py), so category.html draws them in the same way:
  data/season_stats/<year>/<cat>.json
  data/grid/<year>/<cat>.json   rounds also carry "winner": the winner of the event

What the numbers mean here:
                 MXGP / MX2                                    Supercross
  main races     Race 1 and Race 2                             main event (Triple Crown: overall)
  short race     Qualifying Race (Saturday)                    none
  win, podium    Grand Prix overall: points of the two races,  main event
                 the better Race 2 decides a tie
  poles          fastest in Time Practice                      fastest in combined qualifying
  zeros          races ridden without points                   rounds entered without points (riders
                                                               who did not reach the main event too)
  gained         Qualifying Race place (gate pick) - finish    qualifying place - finish, both counted
                                                               among the riders of the main event

Usage: build_offroad_stats.py [--all]
Season in progress at every run; past seasons only when a file is missing (or with --all).
Source: data/rounds/<year>/<cat>/<CODE>.json and the standings (update_offroad.py).
"""

import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
from build_results_grid import cell_class, ordered_riders  # noqa: E402
from build_season_stats import load_standings, read  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
MX = ("mxgp", "mx2")
CATS = (*MX, "sx450", "sx250e", "sx250w")
SPLIT = {"race1": "R1", "race2": "R2"}


def squad(team):
    """Two entries of one team in the official standings, "Red Bull KTM (Adamo)" and "(Coenen)", are team-mates."""
    return re.sub(r" \([^()]*\)$", "", team or "")


def places(rows):
    return {r["rider"]: r["pos"] for r in rows or [] if r.get("pos")}


def points(rows):
    return {r["rider"]: r.get("pts") or 0 for r in rows or []}


def overall(cat, ev):
    """rider -> place in the event: Grand Prix overall (MX) or main event (SX)."""
    if cat not in MX:
        return places(ev.get("race"))
    one, two = points(ev.get("race1")), points(ev.get("race2"))
    pos1, pos2 = places(ev.get("race1")), places(ev.get("race2"))
    order = sorted(set(one) | set(two), key=lambda n: (-(one.get(n, 0) + two.get(n, 0)), pos2.get(n, 99), pos1.get(n, 99)))
    return {n: i for i, n in enumerate(order, 1)}


def ranked(pos, names):
    """Places counted among `names` only."""
    return {n: i for i, n in enumerate(sorted((x for x in pos if x in names), key=pos.get), 1)}


def rounds_done(cat, year):
    """[(index in the calendar, calendar entry, sessions)] of the rounds raced; the entry says if the round is over."""
    out = []
    for i, r in enumerate(calendar_io.load_calendar(year).get("series", {}).get(cat, [])):
        doc = read(os.path.join(DATA, "rounds", str(year), cat, f"{r.get('code')}.json")) or {}
        ev = ((doc.get("globals") or {}).get("STATIC_EVENT_DATA") or {}).get(r.get("code")) or {}
        if any(ev.get(s) for s in ("qr", "race1", "race2", "race")):
            out.append((i, {**r, "over": bool(ev.get("race2") or ev.get("race") or (ev.get("race1") and doc.get("complete")))}, ev))
    return out


def build_stats(cat, year, rounds, standings):
    riders, constructors, teams = standings
    info = {r["name"]: r for r in riders}
    n = rounds[-1][0] + 1
    main = ("race1", "race2") if cat in MX else ("race",)
    zeros, zeros_spr, wins, podiums, spr_wins, poles, gain, numbers, entries, events = {}, {}, {}, {}, {}, {}, {}, {}, {}, []

    def bump(d, k):
        d[k] = d.get(k, 0) + 1

    for i, r, ev in rounds:
        quali = places(ev.get("tp" if cat in MX else "q"))
        if quali:
            bump(poles, min(quali, key=quali.get))
        if r["over"]:
            for name, p in overall(cat, ev).items():
                if p == 1:
                    bump(wins, name)
                if p <= 3:
                    bump(podiums, name)
        short = places(ev.get("qr"))
        if short:
            bump(spr_wins, min(short, key=short.get))
        for name, pts in points(ev.get("qr")).items():
            zeros_spr.setdefault(name, [0] * n)[i] += not pts
        results = []
        for sess in main:
            rows = ev.get(sess)
            if not rows:
                continue
            pos = places(rows)
            results.append(pos)
            scored = points(rows)
            entered = {r["rider"] for key in (("race", "lcq", "heat1", "heat2", "main1", "q") if cat not in MX else (sess,)) for r in ev.get(key) or []}
            for name in entered:
                zeros.setdefault(name, [0] * n)[i] += not scored.get(name)
            start = short if cat in MX else quali
            both = set(start) & set(pos)
            grid, finish = ranked(start, both), ranked(pos, both)
            for name in both:
                gain.setdefault(name, []).append(grid[name] - finish[name])
            for x in rows:
                team = squad(info.get(x["rider"], {}).get("team"))
                if team:
                    bump(entries.setdefault(team, {}), x["rider"])
        for rows in ev.values():
            for x in rows:
                if x["rider"] not in info and x.get("number"):
                    numbers.setdefault(x["rider"], str(x["number"]))
        events.append((quali, results, short))

    mates = []
    for team in dict.fromkeys(squad(t["name"]) for t in teams):
        cnt = entries.get(team) or {}
        pair = sorted(cnt, key=lambda x: (-cnt[x], -(info[x].get("pts") or 0)))[:2]
        if len(pair) < 2:
            continue
        a, b = sorted(pair, key=lambda x: -(info[x].get("pts") or 0))
        q, r, s = [0, 0], [0, 0], [0, 0]
        for quali, results, short in events:
            for score, tables in ((q, [quali]), (r, results), (s, [short])):
                for pos in tables:
                    if a in pos and b in pos:
                        score[pos[a] > pos[b]] += 1
        if sum(r) + sum(s) >= min(3, n):
            mates.append({"team": team, "riders": [a, b], "quali": q, "race": r, "pts": [info[x].get("pts") or 0 for x in (a, b)],
                          **({"sprint": s} if cat in MX else {})})

    trim = lambda d: {k: v for k, v in sorted(d.items()) if any(v) and k in info}  # noqa: E731
    enough = max(3, round(n * 0.4)) if n > 3 else n  # wild cards of one or two rounds left out
    gained = [[k, round(sum(v) / len(v), 2), len(v)] for k, v in gain.items() if len(v) >= enough and k in info]
    gained.sort(key=lambda x: (-x[1], x[0]))
    line = lambda t: {"name": t["name"], "pts": (t.get("history") or [])[:n]}  # noqa: E731
    return {"season": int(year), "category": cat, "rounds": n, "zeros": trim(zeros), "zerosSprint": trim(zeros_spr),
            "wins": wins, "podiums": podiums, "sprintWins": spr_wins, "poles": poles,
            "numbers": {k: v for k, v in sorted(numbers.items()) if k in wins or k in podiums},
            "gained": gained, "teammates": mates, "constructors": [line(c) for c in constructors if c.get("history")],
            "teams": [{**line(t), "rider": t.get("rider")} for t in teams if t.get("history")]}


def build_grid(cat, year, rounds, riders):
    cols, per_rider = [], {}
    for i, r, ev in rounds:
        place = overall(cat, ev)
        cols.append({"code": r["code"], "name": r["name"], "round": r.get("round") or i + 1,
                     "winner": [n for n, p in place.items() if p == 1] if r["over"] else []})
        idx = len(cols) - 1
        if cat in MX:
            by = {s: {x["rider"]: x for x in ev.get(s) or []} for s in ("race1", "race2", "qr")}
            for name in {n for rows in by.values() for n in rows}:
                res = {s: by[s].get(name) for s in by}
                pts = sum((x or {}).get("pts") or 0 for x in res.values())
                raced = any(res[s] for s in SPLIT)
                text = "·".join(str(res[s]["pos"]) if res[s] else "–" for s in SPLIT if ev.get(s)) if raced else "–"
                tip = [f"{lab} {res[s]['pos']}" for s, lab in SPLIT.items() if res[s]]
                if res["qr"]:
                    tip.insert(0, f"Qualifying Race {res['qr']['pos']}")
                if raced:
                    tip.append(f"overall {place[name]}")
                cls = cell_class(place[name], pts) if raced else ("pts" if pts else "")
                per_rider.setdefault(name, {})[idx] = [text, cls, int(bool(res["qr"]) and res["qr"]["pos"] == 1), f"{r['name']}: {', '.join(tip)} · {pts} pts"]
        else:
            for x in ev.get("race") or []:
                pos = x.get("pos")
                splits = [f"{p}" for s in ("main1", "main2", "main3") for p in [places(ev.get(s)).get(x["rider"])] if p]
                per_rider.setdefault(x["rider"], {})[idx] = [
                    str(pos or x.get("status") or ""), cell_class(pos, x.get("pts")), 0,
                    f"{r['name']}: main event {pos or x.get('status')}" + (f" ({'-'.join(splits)})" if splits else "") + f" · {x.get('pts') or 0} pts"]
            for x in ev.get("q") or []:
                if x["rider"] not in per_rider or idx not in per_rider[x["rider"]]:
                    per_rider.setdefault(x["rider"], {})[idx] = ["–", "", 0, f"{r['name']}: not in the main event"]
    rows = []
    for name, pts in ordered_riders(riders, []):
        cells = [per_rider.get(name, {}).get(i, ["", "", 0, ""]) for i in range(len(cols))]
        if pts and any(c[0] for c in cells):
            rows.append({"name": name, "pts": pts, "cells": cells})
    note = "Race 1 · Race 2, colour = Grand Prix overall · S = Qualifying Race win" if cat in MX else "Main event finishing position · – = did not reach the main event"
    return {"season": int(year), "category": cat, "rounds": cols, "riders": rows, "note": note}


def write(path, doc):
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n"
    try:
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                return
    except OSError:
        pass
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"✓ {os.path.relpath(path, calendar_io.BASE_DIR)}")


def main():
    season = calendar_io.load_season()
    years = sorted(int(y) for y in os.listdir(os.path.join(DATA, "rounds")) if y.isdigit())
    for cat in CATS:
        live = calendar_io.series_season(cat, season)
        for year in years:
            stats, grid = (os.path.join(DATA, d, str(year), f"{cat}.json") for d in ("season_stats", "grid"))
            if year != live and os.path.exists(stats) and os.path.exists(grid) and "--all" not in sys.argv:
                continue
            rounds = rounds_done(cat, year)
            standings = load_standings(cat, year, live)
            if not rounds or not standings[0]:
                continue
            write(stats, build_stats(cat, year, rounds, standings))
            write(grid, build_grid(cat, year, rounds, standings[0]))


if __name__ == "__main__":
    main()
