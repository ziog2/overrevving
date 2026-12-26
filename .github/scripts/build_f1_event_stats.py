#!/usr/bin/env python3
"""
Overrevving - statistics of every Formula 1 session, for f1_event.html, the AI commentary and the
database (export_f1.py writes them to exports/csv/f1_*_stats.csv and f1_penalties.csv).

Writes data/f1/stats/<year>/<NN>.json: {season, round, name, race, short, sessions: {code: {...}}}
  every session
    fastest    official fastest lap {code, time, lap}; lap times faster than the driver's official
               best are deleted laps or timing errors and count nowhere
    stints     [{code, stint, tyre, age, from, to, laps, pace, deg}] runs with enough clean laps:
               pace = average of the clean laps, deg = seconds gained or lost per lap (straight line
               through the clean laps, fuel burn included)
    tyres      (races) the same by compound; delta = seconds a lap against the average pace of the same drivers
  qualifying (Q, SQ)
    teammates  gap on the last part where both have a time (negative = the first is faster)
  race and sprint (R, S)
    kpi, drivers (pace, consistency, position on the road, seconds added after the finish), teammates,
    neutral    laps under safety car, virtual safety car or red flag [[SC|VSC|RED, from, to]]
    penalties  given by the stewards during the session; served = race control said so (not always)
    parts      last lap of the three parts of the race; drivers[].parts = average pace in each of them
    pits       every pit stop: cost = seconds lost against the driver's own pace around it (None next to a
               neutralised lap), before / after = position on the lap before the stop and on the lap after it
    duels      stops that decided a duel: a = the driver who ended up ahead, b = the rival, who was in front of him
               and less than DUEL seconds away before the first of the two stops
    redStops   [driver number, lap] of the pit visits during a red flag: not pit stops
Clean laps: no first lap, no in and out laps, no neutralised laps, nothing over 107% of the driver's median.

Usage: build_f1_event_stats.py   (all rounds on disk; only files whose content changes are written)
"""

import json
import os
import re
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
from build_f1_stats import quali_gap, seconds  # noqa: E402
from build_season_stats import read  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
TYRES = {"SOFT": "S", "MEDIUM": "M", "HARD": "H", "INTERMEDIATE": "I", "WET": "W"}
WET = ("INTERMEDIATE", "WET")
TEAM_IDS = {"red bull racing": "red_bull", "racing bulls": "rb", "rb": "rb", "kick sauber": "sauber", "haas f1 team": "haas"}
MIN_STINT = 5    # clean laps for the pace of a stint
MIN_DEG = 7      # clean laps for its change per lap
MIN_PACE = 0.4   # share of the race distance needed for a place in the pace table
DUEL = 3.5       # seconds between two rivals before the first of them stops
SLOW_STOP = 4    # seconds more than the usual stop: something went wrong
DUEL_LAPS = 8    # laps between the two stops
RED_STOP = 90    # seconds in the pit lane around a red flag: the race was stopped


def team_id(name):
    low = name.lower()
    return TEAM_IDS.get(low) or low.replace(" ", "_")


def best_official(row):
    times = row.get("time")
    times = [t for t in (times if isinstance(times, list) else [times]) if isinstance(t, (int, float)) and 0 < t < 300]
    return min(times) if times else None


def slope(points):
    """Least squares slope of (lap, seconds)."""
    mx, my = (statistics.fmean(v) for v in zip(*points))
    return sum((x - mx) * (y - my) for x, y in points) / sum((x - mx) ** 2 for x, _ in points)


def neutral_laps(rc, last):
    """[[SC | VSC | RED, first lap, last lap]] from the race control messages."""
    out, open_at = [], {}
    for _, lap, cat, _, text in rc:
        if not lap:
            continue
        if re.match(r"RED FLAG\b", text):
            for kind, start in open_at.items():
                out.append([kind, start, lap])
            open_at = {}
            out.append(["RED", lap, lap])
        elif cat == "SafetyCar":
            kind = "VSC" if re.match(r"(VSC|VIRTUAL)", text) else "SC"
            if text.endswith("DEPLOYED"):
                if kind == "SC" and "VSC" in open_at:
                    out.append(["VSC", open_at.pop("VSC"), lap])
                open_at.setdefault(kind, lap)
            elif kind in open_at and re.search(r"(ENDING|IN THIS LAP)$", text):
                out.append([kind, open_at.pop(kind), lap])
    out += [[kind, start, last] for kind, start in open_at.items()]
    out.sort(key=lambda x: (x[1], x[2]))
    merged = []
    for kind, a, b in out:
        if merged and merged[-1][0] == kind and a <= merged[-1][2] + 1:
            merged[-1][2] = max(b, merged[-1][2])
        else:
            merged.append([kind, a, b])
    return merged


PENALTY = re.compile(r"FIA STEWARDS: (PENALTY SERVED - )?(?:(\d+) SECOND (TIME|STOP/GO)|DRIVE THROUGH) PENALTY FOR CAR (\d+) \((\w+)\)(?:\s*-\s*(.*))?")


def penalties(rc):
    out = []
    for _, lap, _, _, text in rc:
        m = PENALTY.match(text)
        if not m:
            continue
        served, secs, kind, num, code, why = m.groups()
        kind = "Drive through" if not kind else f"{secs}s" + (" stop/go" if kind != "TIME" else "")
        if served:
            same = next((p for p in out if p["num"] == num and p["type"] == kind and not p["served"]), None)
            if same:
                same["served"] = True
            continue
        why = re.sub(r"\s*\([^)]*\)", "", why or "").strip().capitalize()
        out.append({"num": num, "code": code, "lap": lap, "type": kind, "reason": why, "served": False})
    return out


def pit_stops(s, code_of, slow, red):
    """Every stop with its cost and the positions around it."""
    out = []
    for n, stops in s["pits"].items():
        laps = {l[0]: l for l in s["laps"].get(n, [])}
        pit_laps = {x for p in stops for x in (p[0], p[0] + 1)}
        for lap, lane, still in stops:
            if not lane or (n, lap) in red:
                continue
            near = [laps[x][1] for x in range(lap - 5, lap + 7) if x > 1 and x in laps and laps[x][1] and x not in pit_laps and x not in slow]
            both = [laps[x][1] for x in (lap, lap + 1) if x in laps and laps[x][1]]
            free = lap not in slow and lap + 1 not in slow
            tyre, old = (next((x[3] for x in s["stints"].get(n, []) if x[1] and x[1] <= at <= (x[2] or 999)), None) for at in (lap + 1, lap))
            same = (tyre in WET) == (old in WET)  # from wet tyres to slicks the pace around the stop says nothing
            out.append({"code": code_of(n), "lap": lap, "lane": lane, "still": still, "tyre": TYRES.get(tyre),
                        "neutral": not free, "cost": round(sum(both) - 2 * statistics.median(near), 1) if free and same and lap > 1 and len(both) == 2 and len(near) >= 3 else None,
                        "before": laps[lap - 1][9] if lap - 1 in laps else None, "after": laps[lap + 1][9] if lap + 1 in laps else None})
    return sorted(out, key=lambda x: (x["lap"], x["lane"]))


def duels(s, code_of, pits, slow):
    """Undercuts (the driver behind stops first) and overcuts (he stops later) that worked."""
    at = {code_of(n): {l[0]: l for l in ls} for n, ls in s["laps"].items()}
    stops = {}
    for p in pits:
        stops.setdefault(p["code"], []).append(p)
    out, tried = [], 0
    usual = statistics.median(p["lane"] for p in pits) if pits else 0
    pits = [p for p in pits if p["lane"] < usual + SLOW_STOP]  # a wheel stuck is not a strategy
    for x in pits:
        for y in pits:
            gap_laps = y["lap"] - x["lap"]
            if x["code"] == y["code"] or not 1 <= gap_laps <= DUEL_LAPS or x["neutral"] or y["neutral"]:
                continue
            # one stop each between the two pictures
            a, b = x["code"], y["code"]
            if any(x["lap"] - 1 <= p["lap"] <= y["lap"] + 1 for c, own in ((a, x), (b, y)) for p in stops[c] if p is not own):
                continue
            if any(lap in slow for lap in range(x["lap"], y["lap"] + 2)):
                continue
            before, after = x["lap"] - 1, y["lap"] + 1
            if any(l not in at[c] or at[c][l][9] is None or at[c][l][10] is None for c in (a, b) for l in (before, after)):
                continue
            g0, g1 = at[a][before][10] - at[b][before][10], at[a][after][10] - at[b][after][10]
            if not 0 < abs(g0) <= DUEL:
                continue
            tried += 1
            if g0 > 0 > g1:      # the first to stop was behind and is now in front
                out.append({"type": "Undercut", "a": a, "b": b, "lapA": x["lap"], "lapB": y["lap"], "from": round(g0, 1), "to": round(-g1, 1), "pos": at[a][after][9]})
            elif g0 < 0 < g1:    # the first to stop was in front and lost the place
                out.append({"type": "Overcut", "a": b, "b": a, "lapA": y["lap"], "lapB": x["lap"], "from": round(-g0, 1), "to": round(g1, 1), "pos": at[b][after][9]})
    return sorted(out, key=lambda x: x["pos"]), tried


def official_gap(row, winner):
    """Seconds behind the winner in the official classification, None for lapped cars."""
    if row[0] == 1:
        return 0.0
    if row[5] != winner[5] or not str(row[8] or "").startswith("+"):
        return None
    try:
        return seconds(row[8][1:])
    except ValueError:
        return None


def provisional(s, season):
    """The classification of OpenF1 as rows of data/f1/<year>_season.json, until the official one arrives."""
    known = {d["code"]: d["id"] for d in season["drivers"]}
    rows, status = [], {"DNF": "R", "DNS": "W", "DSQ": "D"}
    for r in s["result"]:
        d = s["drivers"].get(str(r["d"])) or {}
        if d.get("c") not in known:
            continue
        gap = r.get("gap")
        text = f"+{gap:.3f}" if isinstance(gap, (int, float)) and gap else ""
        rows.append([r.get("p") or len(rows) + 1, status.get(r.get("st"), str(r.get("p") or "R")), known[d["c"]], team_id(d.get("t") or ""),
                     0, r.get("laps") or 0, {"R": "Retired", "W": "Did not start", "D": "Disqualified"}.get(status.get(r.get("st")), "Finished"),
                     0, text])
    return rows


def session_stats(s, season, results):
    code = s["code"]
    race = code in ("R", "S")
    known = {d["code"]: d for d in season["drivers"]}
    team_names = {t["id"]: t["name"] for t in season["teams"]}

    def driver(num):
        d = s["drivers"].get(str(num)) or {}
        k = known.get(d.get("c"))
        tid = team_id(d.get("t") or "")
        return {"code": d.get("c") or str(num), "name": f"{k['first']} {k['last']}".strip() if k else d.get("n") or str(num),
                "team": team_names.get(tid, d.get("t") or ""), "tid": tid}

    # Official best lap of every driver: anything faster was deleted or is a timing error
    limit = {}
    rows = results.get(code) or (provisional(s, season) if race and s.get("final") else [])
    num_of = {v["c"]: n for n, v in s["drivers"].items()}
    by_id = {d["id"]: d["code"] for d in season["drivers"]}
    if race:
        for r in rows:
            n = num_of.get(by_id.get(r[2]))
            if n and len(r) > 10 and r[10]:
                limit[n] = seconds(r[10])
    else:
        for r in s["result"]:
            if best_official(r):
                limit[str(r["d"])] = best_official(r)
    laps = {n: [l for l in ls if l[1] and l[1] >= limit.get(n, 0) - 0.0015] for n, ls in s["laps"].items()}

    out = {}
    timed = [(l[1], n, l[0]) for n, ls in laps.items() for l in ls]
    best = min(((t, n) for n, t in limit.items()), default=None) or min(((t, n) for t, n, _ in timed), default=None)
    if best:
        lap = next((l[0] for l in laps.get(best[1], []) if abs(l[1] - best[0]) < 0.0015), None)
        out["fastest"] = {"code": driver(best[1])["code"], "time": best[0], "lap": lap}

    last = max((l[0] for ls in s["laps"].values() for l in ls), default=0)
    neutral = neutral_laps(s["rc"], last) if race else []
    slow = {lap for _, a, b in neutral for lap in range(a, b + 1)}
    reds = [a for kind, a, _ in neutral if kind == "RED"]

    # Clean laps
    clean = {}
    for n, ls in laps.items():
        pit_in = {p[0] for p in s["pits"].get(n, [])} | (set() if race else {x[2] for x in s["stints"].get(n, [])})
        ok = [l for l in ls if not l[8] and l[0] not in pit_in and not (race and (l[0] == 1 or l[0] in slow))]
        if ok:
            ref = statistics.median(l[1] for l in ok) if race else min(l[1] for l in ok) * 1.05
            clean[n] = [l for l in ok if l[1] <= ref * 1.07]

    # Tyres: pace and change per lap of every stint
    stints = []
    for n, xs in s["stints"].items():
        for number, a, b, tyre, age in xs:
            ls = [l for l in clean.get(n, []) if (a or 1) <= l[0] <= (b or 999)]
            if not race and len(ls) >= MIN_STINT:  # practice: the slow laps between two attempts are not a run
                med = statistics.median(l[1] for l in ls)
                ls = [l for l in ls if abs(l[1] - med) <= med * 0.02]
            if len(ls) < MIN_STINT or tyre not in TYRES or code in ("Q", "SQ"):
                continue
            stints.append({"code": driver(n)["code"], "stint": number, "tyre": TYRES[tyre], "age": age, "from": a, "to": b, "laps": len(ls),
                           "pace": round(statistics.fmean(l[1] for l in ls), 3),
                           "deg": round(slope([(l[0], l[1]) for l in ls]), 3) if len(ls) >= MIN_DEG else None})
    if stints:
        out["stints"] = stints
    if stints and race:  # in practice the runs have different programmes: nothing to compare
        groups = {}
        for x in stints:
            groups.setdefault(x["tyre"], []).append(x)
        out["tyres"] = [{"tyre": t, "drivers": len({x["code"] for x in xs}), "stints": len(xs), "laps": sum(x["laps"] for x in xs),
                         "longest": max(x["laps"] for x in xs),
                         "pace": round(sum(x["pace"] * x["laps"] for x in xs) / sum(x["laps"] for x in xs), 3),
                         "deg": round(statistics.median(d), 3) if (d := [x["deg"] for x in xs if x["deg"] is not None]) else None}
                        for t, xs in sorted(groups.items(), key=lambda g: "SMHIW".index(g[0]))]

        # Pace against the same drivers on their other tyres: the compounds are not used by the same cars
        for x in out["tyres"]:
            diff = [(y["pace"] - statistics.fmean(l[1] for l in clean[num_of[y["code"]]]), y["laps"]) for y in groups[x["tyre"]]]
            if len(groups) > 1:
                x["delta"] = round(sum(d * n for d, n in diff) / sum(n for _, n in diff), 3)

    if code in ("Q", "SQ"):
        q = {str(r["d"]): r for r in s["result"] if r.get("p") and isinstance(r.get("time"), list)}
        teams = {}
        for n in sorted(q, key=lambda n: q[n]["p"]):
            teams.setdefault(driver(n)["tid"], []).append(n)
        mates = []
        for tid, pair in teams.items():
            if len(pair) != 2:
                continue
            a, b = pair
            gap = quali_gap([0, 0, 0, *q[a]["time"]], [0, 0, 0, *q[b]["time"]])
            mates.append({"team": team_names.get(tid, driver(a)["team"]), "tid": tid, "a": driver(a)["code"], "b": driver(b)["code"],
                          "posA": q[a]["p"], "posB": q[b]["p"], "gap": round(gap, 3) if gap is not None else None})
        out["teammates"] = mates
    if not race or not rows:
        return out

    # ---- race and sprint
    winner = rows[0]
    out["neutral"], out["penalties"] = neutral, penalties(s["rc"])
    out["redStops"] = [[n, p[0]] for n, ps in s["pits"].items() for p in ps if p[1] and p[1] > RED_STOP and any(abs(p[0] - r) <= 2 for r in reds)]
    red = {(n, lap) for n, lap in out["redStops"]}
    # Gap at the line against the official one: the difference is a penalty added after the finish.
    # Taken from the median, so that a penalty of the winner does not move everybody else.
    road = {}
    for r in rows:
        n = num_of.get(by_id.get(r[2]))
        ls = s["laps"].get(n or "", [])
        gap = official_gap(r, winner)
        if ls and gap is not None and ls[-1][0] == winner[5] and ls[-1][10] is not None:
            road[n] = (ls[-1][9], gap - ls[-1][10])
    base = statistics.median(d for _, d in road.values()) if road else 0
    third = [round((winner[5] - 1) * k / 3) + 1 for k in (1, 2, 3)]  # lap 1 left out, as on the motorcycle pages
    out["parts"] = third
    out["pits"] = pit_stops(s, lambda n: driver(n)["code"], slow, red)
    out["duels"], out["duelsTried"] = duels(s, lambda n: driver(n)["code"], out["pits"], slow)
    drivers, pace = [], {}
    for r in rows:
        n = num_of.get(by_id.get(r[2]))
        d = next(x for x in season["drivers"] if x["id"] == r[2])
        ls = clean.get(n or "", [])
        times = [l[1] for l in ls]
        done = str(r[1]).isdigit()
        row = {"num": n, "code": d["code"], "name": f"{d['first']} {d['last']}".strip(), "team": team_names.get(r[3], r[3]), "tid": r[3],
               "pos": r[0] if done else None, "status": r[6], "grid": r[4] or None, "gained": r[4] - r[0] if done and r[4] else None,
               "laps": r[5], "points": r[7], "cleanLaps": len(ls),
               "stops": sum(1 for p in s["pits"].get(n or "", []) if p[1] and (n, p[0]) not in red)}
        if len(ls) >= max(5, winner[5] * MIN_PACE * (0.6 if code == "S" else 1)):
            row["pace"], row["std"] = round(statistics.fmean(times), 3), round(statistics.stdev(times), 3)
            pace[r[2]] = row["pace"]
        cut = [[l[1] for l in ls if (([1] + third)[k]) < l[0] <= third[k]] for k in range(3)]
        row["parts"] = [round(statistics.fmean(c), 3) if len(c) >= 3 else None for c in cut]
        if n in road:
            extra = road[n][1] - base
            row["road"] = road[n][0]
            if extra > 2.5:
                row["added"] = round(extra)
        drivers.append(row)
    if not any(x.get("added") for x in drivers):
        for x in drivers:
            x.pop("road", None)
    out["drivers"] = drivers

    mates = {}
    for x in drivers:
        mates.setdefault(x["tid"], []).append(x)
    out["teammates"] = [{"team": a["team"], "tid": a["tid"], "a": a["code"], "b": b["code"], "posA": a["pos"], "posB": b["pos"],
                         "gridA": a["grid"], "gridB": b["grid"],
                         "pace": round(a["pace"] - b["pace"], 3) if a.get("pace") and b.get("pace") else None}
                        for pair in mates.values() if len(pair) == 2 for a, b in [pair]]
    classified = [x for x in drivers if x["pos"]]
    pole = next((x for x in drivers if x["grid"] == 1), None)
    up = max((x for x in classified if x["gained"] is not None), key=lambda x: x["gained"], default=None)
    out["kpi"] = {"winner": classified[0]["code"], "margin": official_gap(rows[1], winner) if len(rows) > 1 else None,
                  "second": classified[1]["code"] if len(classified) > 1 else None, "laps": winner[5],
                  "pole": pole["code"] if pole else None, "polePos": pole["pos"] if pole else None,
                  "recovery": {"code": up["code"], "from": up["grid"], "to": up["pos"]} if up and up["gained"] > 0 else None,
                  "stops": sum(x["stops"] for x in drivers), "classified": len(classified), "starters": sum(1 for r in rows if r[1] != "W"),
                  "rain": bool((s.get("weather") or {}).get("rain"))}
    led = []
    lead = {l[0]: n for n, ls in s["laps"].items() for l in ls if l[9] == 1}
    for lap in sorted(lead):
        c = driver(lead[lap])["code"]
        if not led or led[-1][0] != c:
            led.append([c, lap])
    out["leaders"] = led if len(lead) >= winner[5] - 1 else []
    return out


def main():
    root = os.path.join(DATA, "rounds")
    for year in sorted(y for y in os.listdir(root) if y.isdigit()):
        season = read(os.path.join(DATA, "f1", f"{year}_season.json"))
        folder = os.path.join(root, year, "f1")
        if not season or not os.path.isdir(folder):
            continue
        for file in sorted(os.listdir(folder)):
            if not re.fullmatch(r"\d{2}\.json", file):
                continue
            doc = read(os.path.join(folder, file))
            info = next((r for r in season["rounds"] if r["round"] == doc["round"]), {})
            results = season["results"].get(str(doc["round"])) or {}
            out = {"season": int(year), "round": doc["round"], "short": file[:2], "name": info.get("name") or doc["name"],
                   "race": info.get("race") or doc["race"], "sessions": {}}
            for s in doc["sessions"]:
                try:
                    out["sessions"][s["code"]] = session_stats(s, season, results)
                except Exception as e:  # noqa: BLE001 - one odd session must not stop the others
                    print(f"  ! {year} round {file[:2]} {s['code']}: {e!r}")
            path = os.path.join(DATA, "f1", "stats", year, file)
            if read(path) == json.loads(json.dumps(out)):
                continue
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                f.write(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
            print(f"✓ data/f1/stats/{year}/{file}")


if __name__ == "__main__":
    main()
