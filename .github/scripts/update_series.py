#!/usr/bin/env python3
"""
Series that are not MotoGP/Moto2/Moto3/F1: WorldSBK, MXGP/MX2, Supercross.
Runs after update_standings.js and completes data/standings_latest.json and the
season calendar data/calendars/<year>.json with free official/public sources:

  WorldSBK  api.wsbk.pulselive.com (official site API, JSON)
            - calendar, rider / manufacturer standings, team standings (sum of
              its riders), per-round results of Race 1, Superpole Race, Race 2
            - data/sbk/results_<year>.json  (every classified rider of every race)
  MXGP/MX2  mxgpresults.com: calendar (current or next season), riders' number,
            bike and nationality, manufacturers' standings
  SX        mxgpresults.com: season shown by the standings page (sx_season)

Every source is optional: if one fails the previous data is kept.
"""
import json
import os
import re
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta, timezone
from html import unescape
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR
DATA_DIR = os.path.join(BASE_DIR, "data")
STANDINGS_PATH = os.path.join(DATA_DIR, "standings_latest.json")
# Season in progress of each championship (series_rollover.py)
SEASON = calendar_io.load_season()

UA = "Mozilla/5.0 (compatible; overrevving-updater/1.0; +https://overrevving.it)"
SBK_API = "https://api.wsbk.pulselive.com"

# WorldSBK points
RACE_POINTS = [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
SPRINT_POINTS = [12, 9, 7, 6, 5, 4, 3, 2, 1]
SBK_RACES = [("RC1", "race1"), ("SPRC", "superpole_race"), ("RC2", "race2")]
# Bump when the way results are read changes: stored rounds are read again once.
SBK_RESULTS_VERSION = 3


def http(url, as_json=True, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json, text/html"})
            with urllib.request.urlopen(req, timeout=20) as r:
                body = r.read().decode("utf-8", errors="replace")
            return json.loads(body) if as_json else body
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1 + i * 2)
    raise RuntimeError(f"{url}: {last}")


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return default


def write_json_if_changed(path, obj, indent=None):
    text = json.dumps(obj, ensure_ascii=False, indent=indent)
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return True


def title_name(name, surname):
    surname = " ".join(w.capitalize() if w.isupper() and len(w) > 1 else w for w in (surname or "").split())
    return f"{(name or '').strip()} {surname}".strip()


def sbk_clock(v):
    """WorldSBK API times are the clock digits as one number (138155 =
    1'38.155, 3256372 = 32'56.372), not milliseconds. Returns milliseconds."""
    if not v:
        return None
    v = int(v)
    minutes, rest = divmod(v, 100000)
    return minutes * 60000 + rest


def ms_to_time(ms):
    if not ms:
        return None
    s = ms / 1000.0
    m, s = divmod(s, 60)
    h, m = divmod(int(m), 60)
    return (f"{h}:{m:02d}:{s:06.3f}" if h else f"{m}:{s:06.3f}")


# ---------------------------------------------------------------- WorldSBK --

def included_map(doc):
    out = {}
    for inc in doc.get("included", []) or []:
        out[(inc.get("type"), inc.get("id"))] = inc.get("attributes", {})
    return out


def rel_id(item, key):
    return ((item.get("relationships", {}).get(key) or {}).get("data") or {}).get("id")


def update_sbk(standings, calendar_doc, year=None):
    """WorldSBK of `year` (default: the season in progress). Also used by
    backfill_sbk.py to load past seasons."""
    year = year or calendar_io.series_season("sbk", SEASON)
    rounds = http(f"{SBK_API}/wsbk-events/v1/seasons/{year}/rounds").get("data", [])
    rounds = sorted(rounds, key=lambda r: r["attributes"].get("sequence_order") or 0)
    if not rounds:
        print("SBK: nessun round")
        return False

    cal = []
    for r in rounds:
        a = r["attributes"]
        cal.append({
            "round": a.get("sequence_order"),
            "name": a.get("brief_description") or a.get("description"),
            "date": (a.get("end_date") or "")[:10],
            "code": a.get("source_id"),
            "circuit": a.get("name"),
            "country": a.get("country_iso"),
        })
    old_cal = {e.get("name"): e for e in calendar_doc["series"].get("sbk", [])}
    for e in cal:  # keep weather badges written by other scripts
        if old_cal.get(e["name"], {}).get("weather"):
            e["weather"] = old_cal[e["name"]]["weather"]
    calendar_doc["series"]["sbk"] = cal

    # Per-race results (only rounds not stored yet as complete, or in progress)
    results_path = os.path.join(DATA_DIR, "sbk", f"results_{year}.json")
    results = load_json(results_path, {"season": year, "rounds": {}})
    if results.get("version") != SBK_RESULTS_VERSION:
        results = {"season": year, "version": SBK_RESULTS_VERSION, "rounds": results.get("rounds", {})}
        for e in results["rounds"].values():
            e["complete"] = False
    for r in rounds:
        a = r["attributes"]
        code = a.get("source_id")
        stored = results["rounds"].get(code)
        if stored and stored.get("complete"):
            continue
        if a.get("status") not in ("FINISHED", "CURRENT", "IN_PROGRESS", "LIVE"):
            continue
        try:
            sessions = http(f"{SBK_API}/wsbk-events/v1/seasons/{year}/rounds/{code}/sessions").get("data", [])
        except Exception as e:  # noqa: BLE001
            print("SBK sessioni", code, e)
            continue
        entry = {"round": a.get("sequence_order"), "name": a.get("brief_description"),
                 "date": (a.get("end_date") or "")[:10], "races": {}, "complete": False}
        done = 0
        for short, key in SBK_RACES:
            # A race stopped and restarted has two sessions with the same short
            # name ("003" first part, "103" restart): the restart is the result.
            same = sorted((s for s in sessions if rel_id(s, "category") == "SBK"
                           and s["attributes"].get("short_name") == short),
                          key=lambda s: str(s["attributes"].get("source_id") or ""))
            sess = same[-1] if same else None
            if not sess:
                continue
            sa = sess["attributes"]
            if sa.get("status") != "FINISHED":
                entry["races"][key] = {"status": sa.get("status"), "rows": []}
                continue
            sid = sa.get("source_id")
            try:
                doc = http(f"{SBK_API}/wsbk-results/v1/seasons/{year}/categories/SBK/rounds/{code}/sessions/{sid}/results")
            except Exception as e:  # noqa: BLE001
                print("SBK risultati", code, short, e)
                continue
            inc = included_map(doc)
            table = SPRINT_POINTS if short == "SPRC" else RACE_POINTS
            # Race stopped and not restarted: half points under two thirds of
            # the distance, none under three laps (WorldSBK regulations).
            factor = 1
            win_laps = next((d.get("attributes", {}).get("laps") for d in doc.get("data", [])
                             if d.get("attributes", {}).get("position") == 1), None)
            if win_laps and sa.get("laps") and win_laps < sa["laps"]:
                factor = 0 if win_laps < 3 else (0.5 if win_laps * 3 < sa["laps"] * 2 else 1)
            rows = []
            for it in doc.get("data", []):
                at = it.get("attributes", {})
                rider = inc.get(("rider", rel_id(it, "rider"))) or inc.get(("riders", rel_id(it, "rider"))) or {}
                team = inc.get(("team", rel_id(it, "team"))) or inc.get(("teams", rel_id(it, "team"))) or {}
                pos = at.get("position")
                classified = at.get("status") == "Classified"
                pts = table[pos - 1] * factor if (classified and pos and pos <= len(table)) else 0
                pts = int(pts) if pts == int(pts) else pts
                rows.append({
                    "pos": pos if classified else None,
                    "number": at.get("number"),
                    "rider": title_name(rider.get("name"), rider.get("surname")),
                    "nat": rider.get("country_iso"),
                    "team": team.get("name"),
                    "laps": at.get("laps"),
                    "time": ms_to_time(sbk_clock(at.get("time"))) if pos == 1 else None,
                    "time_ms": sbk_clock(at.get("time")),
                    "status": at.get("status"),
                    "best_lap": ms_to_time(sbk_clock(at.get("fastest_lap_time"))),
                    "best_lap_ms": sbk_clock(at.get("fastest_lap_time")),
                    "top_speed": at.get("speed"),
                    "pts": pts,
                })
            entry["races"][key] = {"status": "FINISHED", "laps": sa.get("laps"),
                                   "start": sa.get("start_date_utc"),
                                   "air": sa.get("air_temperature"), "track": sa.get("track_temperature"),
                                   "rows": rows}
            done += 1
        entry["complete"] = a.get("status") == "FINISHED" and done == len(SBK_RACES)
        results["rounds"][code] = entry
    write_json_if_changed(results_path, results)

    # Official standings
    doc = http(f"{SBK_API}/wsbk-results/v1/seasons/{year}/categories/SBK/riders/standings")
    inc = included_map(doc)
    round_codes = [r["attributes"]["source_id"] for r in rounds]
    riders = []
    team_pts = {}
    for it in doc.get("data", []):
        at = it.get("attributes", {})
        rider = inc.get(("riders", rel_id(it, "rider"))) or {}
        team = (inc.get(("teams", rel_id(it, "team"))) or {}).get("name")
        name = title_name(rider.get("name"), rider.get("surname"))
        hist, spr, lng = [], [], []
        for code in round_codes:
            rr = results["rounds"].get(code, {}).get("races", {})
            def pts_of(k):
                return next((x["pts"] for x in rr.get(k, {}).get("rows", []) if x["rider"] == name), 0)
            s = pts_of("superpole_race")
            l1 = pts_of("race1") + pts_of("race2")
            spr.append(s)
            lng.append(l1)
            hist.append(s + l1)
        riders.append({"name": name, "pts": at.get("points") or 0, "number": at.get("number"),
                       "nat": rider.get("country_iso"), "team": team,
                       "history": hist, "sprint_pts": sum(spr), "sprint_history": spr,
                       "long_pts": sum(lng), "long_history": lng})
        if team:
            team_pts[team] = team_pts.get(team, 0) + (at.get("points") or 0)
    if not riders:
        return False
    standings["sbk"] = riders
    standings["sbk_teams"] = [{"name": k, "pts": v} for k, v in sorted(team_pts.items(), key=lambda kv: -kv[1])]

    doc = http(f"{SBK_API}/wsbk-results/v1/seasons/{year}/categories/SBK/manufacturers/standings")
    inc = included_map(doc)
    standings["sbk_constructors"] = [
        {"name": (inc.get(("manufacturers", rel_id(it, "manufacturer"))) or {}).get("name", "").upper(),
         "pts": it.get("attributes", {}).get("points") or 0}
        for it in doc.get("data", [])
    ]
    print(f"✓ SBK: {len(riders)} piloti, {len(cal)} round, risultati gara salvati")
    return True


# ---------------------------------------------------------- mxgpresults.com --

MONTHS = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}


def strip_tags(s):
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def parse_mx_calendar(html):
    """Rows of the calendar page: (year, [ {round, name, date, location} ])."""
    m = re.search(r"<title>[^<]*?(\d{4})", html)
    year = int(m.group(1)) if m else None
    rows = []
    for tr in re.findall(r"<tr[^>]*SportsEvent[^>]*>(.*?)</tr>", html, re.S):
        tds = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
        if len(tds) < 2:
            continue
        rnd = strip_tags(tds[0])
        name = re.search(r'itemprop="name"[^>]*>([^<]+)<', tds[1])
        end = re.search(r'itemprop="endDate"[^>]*content="([\d-]+)"', tr) or re.search(r'itemprop="startDate"[^>]*content="([\d-]+)"', tr)
        loc = re.search(r'itemprop="location".*?itemprop="name"[^>]*>([^<]+)<', tds[1], re.S)
        if not (rnd.isdigit() and name and end):
            continue
        rows.append({"round": int(rnd), "name": unescape(name.group(1)).strip(),
                     "date": end.group(1), "location": unescape(loc.group(1)).strip() if loc else None})
    return year, rows


def _cells(row_html):
    """Cells of a table row; works also when </td> / </th> are omitted."""
    parts = re.split(r"<t[dh][^>]*>", row_html)[1:]
    return [strip_tags(re.sub(r"</t[dh]>.*", "", p, flags=re.S)) for p in parts]


def parse_mx_standings(html):
    """Riders table (Num / Rider / Bike / Nat / Pts) + manufacturers table."""
    riders, makers = [], []
    for t in re.findall(r"<table[^>]*>(.*?)</table>", html, re.S):
        rows = re.split(r"<tr[^>]*>", t)[1:]
        if not rows:
            continue
        cols = [c.lower() for c in _cells(rows[0])]
        body = [_cells(r) for r in rows[1:]]
        if "rider" in cols and not riders:
            for tds in body:
                if len(tds) != len(cols):
                    continue
                row = dict(zip(cols, tds))
                pts = (row.get("pts.") or row.get("pts") or "").replace(",", "")
                if not pts.isdigit():
                    continue
                riders.append({"name": row.get("rider"), "pts": int(pts),
                               "number": (row.get("num.") or "").lstrip("#") or None,
                               "bike": row.get("bike"), "nat": row.get("nat.")})
        elif "manufacturer" in cols and not makers:
            for tds in body:
                if len(tds) >= 3 and tds[-1].isdigit():
                    makers.append({"name": tds[1].upper(), "pts": int(tds[-1])})
    return riders, makers


MX_MAX_POINTS = 60   # most points of a rider in a Grand Prix (qualifying race included)


def mx_page_is_season(riders, stored, year, rounds):
    """The standings page has no year and moves to the new season on its own day:
    tell from the leader's points whether it still shows / already shows `year`."""
    leader = riders[0].get("pts") or 0
    today = datetime.now(timezone.utc).date().isoformat()
    started = sum(1 for r in rounds if str(year) <= str(r.get("date")) and
                  (date.fromisoformat(r["date"]) - timedelta(days=2)).isoformat() <= today)
    if rounds and leader > started * MX_MAX_POINTS:
        return False   # more points than the rounds so far can give: season before
    # Points only grow during a season: far fewer than stored means the next one
    return leader > 0 and leader >= 0.8 * ((stored or [{}])[0].get("pts") or 0)


def update_mx(standings, calendars):
    """calendars(year) -> calendar document of that year, saved by main()."""
    ok = False
    for cid in ("mxgp", "mx2"):
        season = calendar_io.series_season(cid, SEASON)
        try:
            year, rows = parse_mx_calendar(http(f"https://mxgpresults.com/{cid}/calendar", as_json=False))
            if rows and year and year >= season:   # the next season is published early
                calendars(year).setdefault("series", {})[cid] = rows
            print(f"✓ {cid.upper()}: calendario {year} ({len(rows)} round)")
        except Exception as e:  # noqa: BLE001
            print(f"{cid} calendario:", e)
        try:
            riders, makers = parse_mx_standings(http(f"https://mxgpresults.com/{cid}/standings", as_json=False))
            rounds = calendars(season).get("series", {}).get(cid, [])
            if riders and mx_page_is_season(riders, standings.get(cid), season, rounds):
                standings[cid] = riders
                if makers:
                    standings[cid + "_constructors"] = makers
            elif riders:
                print(f"{cid} classifica: la pagina mostra un'altra stagione, dati {season} mantenuti")
            ok = True
        except Exception as e:  # noqa: BLE001
            print(f"{cid} classifica:", e)
    try:
        html = http("https://mxgpresults.com/sx/standings/", as_json=False)
        m = re.search(r"<title>[^<]*?(\d{4})", html)
        if m:
            standings["sx_season"] = int(m.group(1))
    except Exception as e:  # noqa: BLE001
        print("sx:", e)
    return ok


def main():
    standings = load_json(STANDINGS_PATH, {})
    before = json.dumps(standings, sort_keys=True)
    docs = {}

    def calendars(year):
        if year not in docs:
            docs[year] = calendar_io.load_calendar(year)
            docs[year].setdefault("series", {})
        return docs[year]

    for name, fn in (("SBK", lambda: update_sbk(standings, calendars(calendar_io.series_season("sbk", SEASON)))),
                     ("MX", lambda: update_mx(standings, calendars))):
        try:
            fn()
        except Exception as e:  # noqa: BLE001
            print(f"⚠ {name}: {e} (dati precedenti mantenuti)")

    for doc in docs.values():
        if calendar_io.save_calendar(doc):
            print(f"✓ Calendario {doc['year']} aggiornato")
    if json.dumps(standings, sort_keys=True) != before:
        standings["_updated"] = datetime.now(ZoneInfo("Europe/Rome")).strftime("%Y-%m-%d %H:%M:%S") + " · Auto-update"
        with open(STANDINGS_PATH, "w", encoding="utf-8") as f:
            json.dump(standings, f, ensure_ascii=False, indent=2)
        print("✓ data/standings_latest.json aggiornato")


if __name__ == "__main__":
    main()
