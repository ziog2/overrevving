#!/usr/bin/env python3
"""
Final MotoGP / Moto2 / Moto3 standings of a past season, from the official
MotoGP results API (free, no key). Used by backfill_season.sh.

For the season in data/season.json (switched to the past year in the temporary
copy of the repository) it writes:
  - data/standings_latest.json   same layout the live season uses (riders with
                                 points per round, constructors, teams), read by
                                 the scripts that build GP files and the grid
  - data/<class>/<year>.json     final standings shown by the season pages

Points per round come from the Sprint and race classifications (a race
restarted from scratch counts once: the last finished part). The order and
totals of the riders follow the official standings when the API gives them.
"""
import json
import os
import sys
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
from update_event_data import http_get, normalize_rider_name, clean_name  # noqa: E402

API = "https://api.motogp.pulselive.com/motogp/v1/results"
CLASSES = {
    "motogp": "e8c110ad-64aa-4e8e-8a86-f2f152f6a942",
    "moto2": "549640b8-fd9c-4245-acfd-60e4bc38b25c",
    "moto3": "954f7e65-2ef2-4423-b949-4961cc603e45",
}
BASE_DIR = calendar_io.BASE_DIR


def is_test(ev):
    return ev.get("test") is True or str(ev.get("short_name") or "")[-1:].isdigit()


def rider_name(cls, c):
    full = ((c.get("rider") or {}).get("full_name")) or "Rider"
    return normalize_rider_name(full) if cls == "motogp" else clean_name(full)


def classification(sess_id, cat):
    try:
        data = http_get(f"{API}/session/{sess_id}/classification?categoryUuid={cat}")
    except Exception as e:  # noqa: BLE001
        print(f"  ! classification {sess_id}: {e}")
        return []
    return data.get("classification") or []


def season_standings(cls, cat, season_uuid, rounds):
    """rounds: GP short codes in calendar order."""
    n = len(rounds)
    riders = {}
    team_pts, man_pts = {}, {}

    def rider(c):
        name = rider_name(cls, c)
        r = riders.get(name)
        if r is None:
            rd = c.get("rider") or {}
            r = riders[name] = {
                "name": name, "team": "", "manufacturer": "", "number": rd.get("number"),
                "nat": ((rd.get("country") or {}).get("iso") or ""),
                "history": [0] * n, "sprint_history": [0] * n, "long_history": [0] * n, "teams": {},
            }
        team = (c.get("team") or {}).get("name") or ""
        man = (c.get("constructor") or {}).get("name") or ""
        if team:
            r["team"] = team
        if man:
            r["manufacturer"] = man.title() if man.isupper() and len(man) > 3 else man
        return r

    try:
        events = http_get(f"{API}/events?seasonUuid={season_uuid}&categoryUuid={cat}")
    except Exception as e:  # noqa: BLE001
        print(f"  ! {cls}: events not available ({e})")
        return None
    by_short = {ev.get("short_name"): ev for ev in events if isinstance(ev, dict) and not is_test(ev)}
    for i, short in enumerate(rounds):
        ev = by_short.get(short)
        if not ev:
            continue
        try:
            sessions = http_get(f"{API}/sessions?eventUuid={ev['id']}&categoryUuid={cat}")
        except Exception as e:  # noqa: BLE001
            print(f"  ! {cls} {short}: sessions not available ({e})")
            continue
        spr = next((s for s in sessions if s.get("type") == "SPR" and s.get("status") == "FINISHED"), None)
        races = [s for s in sessions if str(s.get("type", "")).startswith("RAC") and s.get("status") == "FINISHED"]
        for kind, sess in (("sprint", spr), ("long", races[-1] if races else None)):
            if not sess:
                continue
            best_by_man = {}
            for c in classification(sess["id"], cat):
                r = rider(c)
                r["teams"][str(i)] = r["team"]
                pts = c.get("points") or 0
                if not pts:
                    continue
                r[f"{kind}_history"][i] += pts
                r["history"][i] += pts
                team = (c.get("team") or {}).get("name") or r["team"]
                team_pts[team] = team_pts.get(team, 0) + pts
                man = r["manufacturer"]
                if man:
                    best_by_man[man] = max(best_by_man.get(man, 0), pts)
            for man, pts in best_by_man.items():
                man_pts[man] = man_pts.get(man, 0) + pts
        print(f"  ✓ {cls} {short}: points read")

    rows = list(riders.values())
    for r in rows:
        r["pts"] = sum(r["history"])
        r["sprint_pts"] = sum(r["sprint_history"])
        r["long_pts"] = sum(r["long_history"])

    # Official order and totals (penalties, tie-breaks) when the API has them.
    try:
        st = http_get(f"{API}/standings?seasonUuid={season_uuid}&categoryUuid={cat}")
        official = st.get("classification") if isinstance(st, dict) else None
    except Exception:  # noqa: BLE001
        official = None
    order = {}
    for pos, c in enumerate(official or [], 1):
        name = rider_name(cls, c)
        order[name] = c.get("position") or pos
        if name in riders and c.get("points") is not None:
            riders[name]["pts"] = c.get("points")
        elif name not in riders and c.get("points"):
            r = rider(c)
            r["pts"] = c.get("points")
            r["sprint_pts"] = r["long_pts"] = 0
            rows.append(r)
    rows.sort(key=lambda r: (order.get(r["name"], 999), -r["pts"]))
    rows = [r for r in rows if r["pts"] or r["name"] in order]
    out_rows = []
    for r in rows:
        out_rows.append({k: r[k] for k in ("name", "team", "manufacturer", "number", "nat", "pts", "history",
                                           "sprint_pts", "sprint_history", "long_pts", "long_history")})
        # Rounds ridden for another team than the last one: round index -> team
        other = {i: t for i, t in r["teams"].items() if t != r["team"]}
        if other:
            out_rows[-1]["other_teams"] = other
    constructors = [{"name": k.upper(), "pts": v} for k, v in sorted(man_pts.items(), key=lambda x: -x[1])]
    teams = [{"name": k, "pts": v} for k, v in sorted(team_pts.items(), key=lambda x: -x[1]) if k]
    return out_rows, constructors, teams


def main():
    season = calendar_io.load_season()
    year = int(season["year"])
    cal = calendar_io.load_calendar(year)
    rounds = [r.get("short") for r in cal.get("motogp_rounds", [])]
    if not rounds:
        sys.exit(f"No calendar for {year}")
    stamp = f"{year} final standings · {datetime.utcnow().strftime('%Y-%m-%d')}"
    record = {"_season": year, "_updated": stamp}
    for cls, cat in CLASSES.items():
        res = season_standings(cls, cat, season["motogp_season_uuid"], rounds)
        if not res:
            continue
        riders, constructors, teams = res
        record[cls], record[f"{cls}_constructors"], record[f"{cls}_teams"] = riders, constructors, teams
        path = os.path.join(BASE_DIR, "data", cls, f"{year}.json")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"season": year, "category": cls, "lastUpdated": stamp,
                       "calendar": (cal.get("series") or {}).get(cls, []),
                       "riders": riders, "constructors": constructors, "teams": teams},
                      f, indent=2, ensure_ascii=False)
        print(f"✓ data/{cls}/{year}.json: {len(riders)} riders, leader {riders[0]['name'] if riders else '-'}")
    with open(os.path.join(BASE_DIR, "data", "standings_latest.json"), "w", encoding="utf-8") as f:
        json.dump(record, f, indent=2, ensure_ascii=False)


if __name__ == "__main__":
    main()
