#!/usr/bin/env python3
"""
Overrevving - season statistics of Formula 1 for f1.html.

Same file and same layout as the other championships (build_season_stats.py), so the charts
(js/season_charts.js), the AI commentary and the SQLite database read them all in the same way:
  data/season_stats/<year>/f1.json
What is specific to Formula 1:
  constructors  points of both cars after every round (the F1 constructors are the teams)
  teammates     points scored with that team only (a driver may change team during the season) and
                "gap": median qualifying gap in seconds of the first driver to the second, on the last
                part of qualifying (Q3, Q2, Q1) where both set a time; negative = the first is faster
Races not started count neither as races without points nor in the team-mate battles.

Usage: build_f1_stats.py [--all]
Season in progress at every run; past seasons only when their file is missing (or with --all).
Source: data/f1/<year>_season.json (update_f1.py).
"""

import json
import os
import re
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
from build_season_stats import read  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
MIN_GAPS = 3  # qualifying sessions needed for a median gap


def seconds(text):
    """'1:18.518' -> 78.518, None without a time."""
    if not text:
        return None
    total = 0.0
    for part in str(text).split(":"):
        total = total * 60 + float(part)
    return total


def quali_gap(a, b):
    """Gap of row a to row b in the last part of qualifying where both have a time."""
    for part in (5, 4, 3):  # Q3, Q2, Q1
        x, y = (seconds(r[part]) if len(r) > part else None for r in (a, b))
        if x and y:
            return x - y
    return None


def classified(row):
    return bool(re.fullmatch(r"\d+", str(row[1])))


def build(season):
    names = {d["id"]: f"{d['first']} {d['last']}".strip() for d in season["drivers"]}
    team_names = {t["id"]: t["name"] for t in season["teams"]}
    results, standings = season["results"], season["standings"]
    n = standings.get("rounds") or 0
    if not n:
        return None
    zeros, zeros_spr, wins, podiums, spr_wins, poles, gain, starts = {}, {}, {}, {}, {}, {}, {}, {}
    entries, points, events = {}, {}, []

    def bump(d, k, by=1):
        d[k] = d.get(k, 0) + by

    for i in range(n):
        res = results.get(str(i + 1)) or {}
        quali = {r[1]: r for r in res.get("Q") or []}
        pole = min(quali.values(), key=lambda r: r[0], default=None)
        if pole:
            bump(poles, names[pole[1]])
        places = {}
        for sess, zero, won in (("R", zeros, wins), ("S", zeros_spr, spr_wins)):
            places[sess] = {}
            for row in res.get(sess) or []:
                place, text, driver, team, grid, pts = row[0], row[1], row[2], row[3], row[4], row[7]
                bump(points.setdefault(team, {}), driver, pts)
                if text == "W":  # did not start
                    continue
                name = names[driver]
                zero.setdefault(name, [0] * n)
                if not pts:
                    zero[name][i] = 1
                if sess == "R":
                    bump(starts, name)
                    bump(entries.setdefault(team, {}), driver)
                if not classified(row):
                    continue
                places[sess][driver] = (place, team)
                if place == 1:
                    bump(won, name)
                if sess == "R":
                    if place <= 3:
                        bump(podiums, name)
                    if grid:  # 0 = start from the pit lane
                        gain.setdefault(name, []).append(grid - place)
        events.append((quali, places["R"], places["S"]))

    has_sprint = any(e[2] for e in events)
    mates = []
    for team in [t["id"] for t in standings["teams"]]:
        cnt, pts = entries.get(team) or {}, points.get(team) or {}
        pair = sorted(cnt, key=lambda d: (-cnt[d], -pts.get(d, 0)))[:2]
        if len(pair) < 2:
            continue
        a, b = sorted(pair, key=lambda d: -pts.get(d, 0))
        q, r, s, gaps = [0, 0], [0, 0], [0, 0], []
        for quali, race, sprint in events:
            if a in quali and b in quali and quali[a][2] == quali[b][2] == team:
                q[quali[a][0] > quali[b][0]] += 1
                gap = quali_gap(quali[a], quali[b])
                if gap is not None:
                    gaps.append(gap)
            for places, score in ((race, r), (sprint, s)):
                if a in places and b in places and places[a][1] == places[b][1] == team:
                    score[places[a][0] > places[b][0]] += 1
        if sum(q) + sum(r):
            mates.append({"team": team_names[team], "riders": [names[a], names[b]], "quali": q, "race": r,
                          "pts": [round(pts.get(d, 0), 1) for d in (a, b)], **({"sprint": s} if has_sprint else {}),
                          **({"gap": round(statistics.median(gaps), 3)} if len(gaps) >= MIN_GAPS else {})})

    cons = []
    for t in standings["teams"]:
        total, cum = 0, []
        for v in t["hist"]:
            total += v
            cum.append(round(total, 1))
        cons.append({"name": team_names[t["id"]], "pts": cum})
        if abs(total - t["pts"]) > 0.05:
            print(f"  ! {season['season']} {t['id']}: {total:g} computed, {t['pts']:g} official")

    gained = [[k, round(sum(v) / len(v), 2), len(v)] for k, v in gain.items() if len(v) >= min(3, n)]
    gained.sort(key=lambda x: (-x[1], x[0]))
    trim = lambda d: {k: v for k, v in sorted(d.items()) if any(v)}  # noqa: E731
    return {"season": season["season"], "category": "f1", "rounds": n, "zeros": trim(zeros), "zerosSprint": trim(zeros_spr),
            "wins": wins, "podiums": podiums, "sprintWins": spr_wins, "poles": poles, "numbers": {},
            "gained": gained, "fewRaces": {k: v for k, v in sorted(starts.items()) if v < 5}, "teammates": mates, "constructors": cons, "teams": []}


def main():
    live = calendar_io.series_season("f1")
    for file in sorted(os.listdir(os.path.join(DATA, "f1"))):
        m = re.fullmatch(r"(\d{4})_season\.json", file)
        if not m:
            continue
        year = int(m.group(1))
        path = os.path.join(DATA, "season_stats", str(year), "f1.json")
        if year != live and os.path.exists(path) and "--all" not in sys.argv:
            continue
        doc = build(read(os.path.join(DATA, "f1", file)))
        if not doc or read(path) == doc:
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n")
        print(f"✓ data/season_stats/{year}/f1.json: {doc['rounds']} rounds")


if __name__ == "__main__":
    main()
