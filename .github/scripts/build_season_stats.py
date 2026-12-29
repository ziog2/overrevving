#!/usr/bin/env python3
"""
Overrevving - season statistics for the season pages (motogp.html, category.html).

Builds data/season_stats/<year>/<category>.json for MotoGP, Moto2, Moto3 and WorldSBK:
  zeros         rider -> races started and finished without points, one number per calendar round
                (main races and sprint / Superpole Race). Rounds not raced and races
                cancelled are not counted.
  zerosSprint
  wins, podiums, sprintWins, poles   rider -> number
  numbers       race number of the riders who are not in the standings
  gained        [rider, average of grid - finish, races] (main races, classified finishes)
  fewRaces      rider -> main races started, only the riders with less than 5 (no AI commentary on them)
  teammates     per team, the two riders with most races: qualifying, race, points and short race
                ("sprint", only where the class has one)
  constructors  points after every calendar round (best bike of each make in every race)
  teams         points after every calendar round and best scorer (gives the team its colour in the chart)

Usage: build_season_stats.py [--all]
Season in progress of each championship at every run; past seasons only when their file
is missing (or with --all). Files are written only when their content changes.
Source: data/rounds/<year>/<class>/<GP>.json and the standings of that season.
"""

import json
import os
import re
import sys
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
CATS = ("motogp", "moto2", "moto3", "sbk")
MAIN = {"sbk": ("race1", "race2")}
SPRINT = {"sbk": "spr"}
DID_NOT_START = {"NOTSTARTED", "NOTONRESTARTGRID"}
SBK_MAKES = (("hrc", "Honda"), ("petronas", "Honda"), ("bimota", "Bimota"), ("kawasaki", "Kawasaki"), ("bmw", "BMW"), ("yamaha", "Yamaha"), ("gyt", "Yamaha"),
             ("grt", "Yamaha"), ("gmt94", "Yamaha"), ("honda", "Honda"), ("ducati", "Ducati"))


def read(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def load_standings(cat, year, live_year):
    """(riders, constructors, teams) of a season, official order."""
    if int(year) == int(live_year):
        st = read(os.path.join(DATA, "standings_latest.json"), {}) or {}
        return st.get(cat) or [], st.get(f"{cat}_constructors") or [], st.get(f"{cat}_teams") or []
    doc = read(os.path.join(DATA, cat, f"{year}.json"), {}) or {}
    return doc.get("riders") or [], doc.get("constructors") or [], doc.get("teams") or []


def make_of(cat, rider, team):
    if rider.get("manufacturer"):
        return rider["manufacturer"]
    if cat != "sbk":
        return ""
    # WorldSBK standings have no make: it is in the team name, Ducati teams aside
    low = (team or "").lower()
    return next((make for key, make in SBK_MAKES if key in low), "Ducati" if low else "")


def words(name):
    return set(re.findall(r"[a-z0-9]+", str(name).lower()))


def official_team(team, teams):
    """Name in the teams' standings: some riders' teams carry the sponsor of one bike
    only ("Castrol Honda LCR" and "Pro Honda LCR" are both "LCR Honda")."""
    if not team or team in teams:
        return team
    best = max(teams, key=lambda t: sum(1 / sum(w in words(x) for x in teams) for w in words(team) & words(t)), default=None)
    # Same squad only when one name contains the other: "Yamaha Factory Racing" is not "Red Bull KTM Factory Racing"
    return best if best and (words(best) <= words(team) or words(team) <= words(best)) else team


def team_points(rounds, riders, teams, n):
    """Cumulative points of every team, with the points of each rider going to the team of that round.
    rounds: per round, rider -> team name. A squad that changed its name during the season is one line:
    two names belong together when a rider had both and no round had the two of them on track."""
    in_round = [set(r.values()) for r in rounds]
    squad = {t: {t} for names in in_round for t in names if t}
    for r in riders:
        own = [t for names in rounds for t in [names.get(r["name"])] if t]
        for a, b in zip(own, own[1:]):
            x, y = squad[a], squad[b]
            if x is not y and words(a) & words(b) and not any(x & t and y & t for t in in_round):
                x |= y
                for t in y:
                    squad[t] = x
    out = []
    for names in {id(s): s for s in squad.values()}.values():
        total, cum, scored = 0, [], {}
        for i in range(n):
            for r in riders:
                h = r.get("history") or []
                if i < len(h) and rounds[i].get(r["name"]) in names:
                    total += h[i] or 0
                    scored[r["name"]] = scored.get(r["name"], 0) + (h[i] or 0)
            cum.append(round(total, 1))
        if not total:
            continue
        last = next(t for i in range(n - 1, -1, -1) for t in rounds[i].values() if t in names)
        ref = sum(t["pts"] for t in teams if t["name"] in names)
        if teams and not ref:
            continue  # wild cards of a test team: not in the teams' standings
        out.append({"name": re.sub(r"\s+", " ", last), "rider": max(scored, key=scored.get), "pts": cum})
        if teams and abs(ref - total) > 0.05:
            print(f"  ! {last}: {total:g} computed, {ref:g} in the teams' standings")
    return sorted(out, key=lambda t: (-t["pts"][-1], t["name"]))  # ties by name: the same order at every run


def place(row):
    """Position as a number (some sessions hold it as text), None without one."""
    try:
        return int(row.get("pos") or 0) or None
    except ValueError:
        return None


def plain(name):
    return unicodedata.normalize("NFD", name).encode("ascii", "ignore").decode().lower()


def standings_name(name, info):
    """Name used by the standings: the timing sheets write "O'Shea" for "O'shea" and
    "Antonio Rueda" for "Jose Antonio Rueda"."""
    if name in info:
        return name
    low = plain(name)
    same = [n for n in info if plain(n) == low] or [n for n in info if plain(n).endswith(" " + low)]
    return same[0] if len(same) == 1 else name


def race_number(name, ev, g, code):
    """Number on the bike, from the results or the practice timing sheets of the round."""
    for rows in ev.values():
        for r in rows if isinstance(rows, list) else []:
            if r.get("rider") == name and r.get("number"):
                return str(r["number"])
    for key, val in g.items():
        if key.endswith("_STINTS_DATA"):
            n = ((val.get(code) or {}).get(name) or {}).get("number")
            if n:
                return str(n)
    return None


def started(row, cat):
    if place(row) and row.get("status") in ("INSTND", "Classified"):
        return True
    if cat == "sbk":
        return bool(row.get("laps")) or row.get("status") not in ("NotStarted", "DNS", None)
    return row.get("status") not in DID_NOT_START


def position(row, cat):
    ok = row.get("status") == ("Classified" if cat == "sbk" else "INSTND")
    return place(row) if ok else None


def qualifying(ev, cat):
    """rider -> qualifying order: Q2 first, then the riders left in Q1 (WorldSBK: Superpole)."""
    if cat == "sbk":
        return {r["rider"]: place(r) for r in ev.get("sp") or [] if place(r)}
    out = {}
    for off, sess in ((0, "q2"), (100, "q1")):
        for r in ev.get(sess) or []:
            if place(r):
                out.setdefault(r["rider"], off + place(r))
    return out


def rounds_of(cat, year, cal):
    """GP code of every calendar round, in order."""
    if cat == "sbk":
        return [e.get("code") for e in cal.get("series", {}).get("sbk", [])]
    return [r.get("short") for r in cal.get("motogp_rounds", [])]


def build(cat, year, live_year):
    cal = calendar_io.load_calendar(year)
    riders, constructors, teams = load_standings(cat, year, live_year)
    codes = rounds_of(cat, year, cal)
    n = len(codes)
    team_names = [t["name"] for t in teams]
    info = {r["name"]: r for r in riders}
    main = MAIN.get(cat, ("race",))
    spr = SPRINT.get(cat, "sprint")
    zeros, zeros_spr, wins, podiums, spr_wins, poles, gain, starts = {}, {}, {}, {}, {}, {}, {}, {}
    entries, makes, numbers, events, done = {}, {}, {}, [], 0
    round_teams = [{} for _ in codes]

    def bump(d, k):
        d[k] = d.get(k, 0) + 1

    for i, code in enumerate(codes):
        doc = read(os.path.join(DATA, "rounds", str(year), cat, f"{code}.json")) or {}
        g = doc.get("globals") or {}
        ev = (g.get("STATIC_EVENT_DATA") or {}).get(code) or {}
        races = [(s, ev[s]) for s in main + (spr,) if ev.get(s)]
        if not races:
            continue
        done = i + 1
        grids = {s: {standings_name(r["rider"], info): r.get("grid") for r in st.get("riders") or []}
                 for s, st in ((g.get("EVENT_STATS_DATA") or {}).get(code) or {}).items()}
        for name in {r["rider"] for _, rows in races for r in rows}:
            known = standings_name(name, info)
            if known not in info and known not in numbers:
                n_bike = race_number(name, ev, g, code)
                if n_bike:
                    numbers[known] = n_bike
        quali = {standings_name(k, info): v for k, v in qualifying(ev, cat).items()}
        if quali:
            bump(poles, min(quali, key=quali.get))
        results, short = [], {}
        for sess, rows in races:
            is_main = sess in main
            pos = {}
            best = {}
            for row in rows:
                name = standings_name(row["rider"], info)
                p, pts = position(row, cat), row.get("pts") or 0
                if not started(row, cat):
                    continue
                if is_main:
                    bump(starts, name)
                z = zeros if is_main else zeros_spr
                z.setdefault(name, [0] * n)
                if not pts:
                    z[name][i] += 1
                if p:
                    pos[name] = p
                    if p == 1:
                        bump(wins if is_main else spr_wins, name)
                    if p <= 3 and is_main:
                        bump(podiums, name)
                    start = grids.get(sess, {}).get(name)
                    if is_main and start:
                        gain.setdefault(name, []).append(start - p)
                r = info.get(name, {})
                round_teams[i][name] = official_team(row.get("team") or (r.get("other_teams") or {}).get(str(i)) or r.get("team"), team_names)
                make = make_of(cat, r, row.get("team") or r.get("team"))
                if make:
                    best[make] = max(best.get(make, 0), pts)
                if is_main:
                    team = official_team(row.get("team") or r.get("team"), team_names)
                    if team:
                        bump(entries.setdefault(team, {}), name)
            for make, pts in best.items():
                makes.setdefault(make, [0] * n)[i] += pts
            if is_main:
                results.append(pos)
            else:
                short = pos
        events.append((quali, results, short))
    if not done:
        return None

    mates = []
    order = team_names + [t for t in entries if t not in team_names]
    for team in order:
        cnt = entries.get(team) or {}
        pair = sorted(cnt, key=lambda x: (-cnt[x], -(info.get(x, {}).get("pts") or 0)))[:2]
        if len(pair) < 2:
            continue
        a, b = sorted(pair, key=lambda x: -(info.get(x, {}).get("pts") or 0))
        q, r, s = [0, 0], [0, 0], [0, 0]
        for quali, results, short in events:
            if a in quali and b in quali:
                q[quali[a] > quali[b]] += 1
            for pos in results:
                if a in pos and b in pos:
                    r[pos[a] > pos[b]] += 1
            if a in short and b in short:
                s[short[a] > short[b]] += 1
        if sum(q) + sum(r):
            mates.append({"team": team, "riders": [a, b], "quali": q, "race": r,
                          "pts": [info.get(x, {}).get("pts") or 0 for x in (a, b)],
                          **({"sprint": s} if any(e[2] for e in events) else {})})

    if cat != "sbk":
        # Official points per round (penalties and half points included): best bike of
        # each make in the race plus best bike in the sprint
        makes = {}
        for r in riders:
            for key in ("long_history", "sprint_history"):
                for i, pts in enumerate((r.get(key) or [])[:n]):
                    per = makes.setdefault(make_of(cat, r, r.get("team")), {}).setdefault(key, [0] * n)
                    per[i] = max(per[i], pts or 0)
        makes = {m: [sum(x) for x in zip(*d.values())] for m, d in makes.items() if m}

    official = {c["name"].lower(): c for c in constructors}
    cons = []
    for make, per in makes.items():
        total, cum = 0, []
        for v in per[:done]:
            total += v
            cum.append(round(total, 1))
        ref = official.get(make.lower())
        if ref and abs(ref["pts"] - total) > 0.05:
            print(f"  ! {year} {cat} {make}: {total:g} computed, {ref['pts']:g} official")
        if total or ref:
            cons.append({"name": make, "pts": cum})
    cons.sort(key=lambda c: -c["pts"][-1])

    trim = lambda d: {k: v[:done] for k, v in sorted(d.items()) if any(v)}  # noqa: E731
    gained = [[k, round(sum(v) / len(v), 2), len(v)] for k, v in gain.items() if len(v) >= min(3, done)]
    gained.sort(key=lambda x: (-x[1], x[0]))
    return {"season": int(year), "category": cat, "rounds": done, "zeros": trim(zeros), "zerosSprint": trim(zeros_spr),
            "wins": wins, "podiums": podiums, "sprintWins": spr_wins, "poles": poles, "numbers": numbers,
            "gained": gained, "fewRaces": {k: v for k, v in sorted(starts.items()) if v < 5}, "teammates": mates, "constructors": cons,
            "teams": team_points(round_teams, riders, teams, done)}


def main():
    season = calendar_io.load_season()
    years = sorted(int(y) for y in os.listdir(os.path.join(DATA, "rounds")) if y.isdigit())
    for cat in CATS:
        live = calendar_io.series_season(cat, season)
        for year in years:
            path = os.path.join(DATA, "season_stats", str(year), f"{cat}.json")
            if year != live and os.path.exists(path) and "--all" not in sys.argv:
                continue
            if not os.path.isdir(os.path.join(DATA, "rounds", str(year), cat)):
                continue
            doc = build(cat, year, live)
            if not doc:
                continue
            text = json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n"
            try:
                with open(path, encoding="utf-8") as f:
                    if f.read() == text:
                        continue
            except OSError:
                pass
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                f.write(text)
            print(f"✓ data/season_stats/{year}/{cat}.json: {doc['rounds']} rounds")


if __name__ == "__main__":
    main()
