#!/usr/bin/env python3
"""
Overrevving - Formula 1 data updater (free public APIs only).

Sources
  - Jolpica (Ergast successor, https://api.jolpi.ca/ergast/f1): calendar,
    race / sprint / qualifying classifications, official standings.
  - OpenF1 (https://api.openf1.org/v1): every session of every weekend
    (practice, sprint qualifying, sprint, qualifying, race): classification,
    laps with sectors and speed traps, tyre stints, pit stops, weather,
    race-control messages. Free for historical data (available shortly after
    each session ends); limited to 3 requests/second.

Writes (only when the content really changes, so idle runs commit nothing)
  - data/calendars/<year>.json        series.f1 (official F1 calendar)
  - data/f1/<year>_season.json        rounds, drivers, teams, results, standings
  - data/rounds/<year>/f1/<NN>.json   one file per Grand Prix with all sessions
  - data/standings_latest.json        keys f1 / f1_constructors (index, CSV, Excel)

Each run has a time budget: when many sessions are missing (new season,
first run) it fills the newest ones first and continues on the next run.
"""

import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR
JOLPICA = "https://api.jolpi.ca/ergast/f1"
OPENF1 = "https://api.openf1.org/v1"
TIME_BUDGET = float(os.environ.get("F1_TIME_BUDGET", "240"))  # seconds of OpenF1 work per run
FINAL_AFTER = timedelta(hours=3)     # a session is re-read until 3 h after its end
GIVE_UP_AFTER = timedelta(days=3)    # ...or 3 days if OpenF1 still has no laps for it
FULL_REFRESH = timedelta(hours=12)   # Jolpica classifications re-read at least this often

FORMAT = 3  # bump when the stored session format changes: every session is read again
START = time.time()
NOW = datetime.now(timezone.utc)
_last_call = {}

SESSION_CODES = {
    "Practice 1": "FP1", "Practice 2": "FP2", "Practice 3": "FP3",
    "Sprint Qualifying": "SQ", "Sprint Shootout": "SQ", "Sprint": "S",
    "Qualifying": "Q", "Race": "R",
}
SESSION_ORDER = ["FP1", "SQ", "S", "FP2", "FP3", "Q", "R"]
JOLPICA_SESSIONS = {
    "FirstPractice": "FP1", "SecondPractice": "FP2", "ThirdPractice": "FP3",
    "SprintQualifying": "SQ", "SprintShootout": "SQ", "Sprint": "S", "Qualifying": "Q",
}
COUNTRY_NAMES = {"UK": "Great Britain", "UAE": "Abu Dhabi", "USA": "United States"}
US_CITIES = {"Miami": "Miami", "Las Vegas": "Las Vegas", "Austin": "United States"}
# Fallback team colours (OpenF1 colours replace them as soon as a session is read)
TEAM_COLOURS = {
    "mercedes": "27F4D2", "ferrari": "E8002D", "red_bull": "3671C6", "mclaren": "FF8000",
    "aston_martin": "229971", "alpine": "0093CC", "williams": "64C4FF", "rb": "6692FF",
    "sauber": "52E252", "audi": "FF2D00", "haas": "B6BABD", "cadillac": "AAAAAD",
}


# ---------------------------------------------------------------- helpers --

def log(*a):
    print(*a, flush=True)


def get_json(url, min_gap):
    """GET with per-host throttling and retries (429 / 5xx / network)."""
    host = url.split("/")[2]
    tries = 8
    for attempt in range(tries):
        wait = _last_call.get(host, 0) + min_gap - time.time()
        if wait > 0:
            time.sleep(wait)
        _last_call[host] = time.time()
        req = urllib.request.Request(url, headers={
            "User-Agent": "overrevving.it data updater (GitHub Actions)",
            "Accept": "application/json",
        })
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return []
            if e.code == 429 and attempt < tries - 1:
                # OpenF1 also limits requests per minute: wait as asked, or up to a minute
                try:
                    retry = float(e.headers.get("Retry-After") or 0)
                except (TypeError, ValueError):
                    retry = 0
                time.sleep(min(max(retry, 10 * (attempt + 1)), 65))
                continue
            if e.code in (500, 502, 503, 504) and attempt < 4:
                time.sleep(2 + attempt * 3)
                continue
            raise
        except (urllib.error.URLError, TimeoutError):
            if attempt < 4:
                time.sleep(2 + attempt * 3)
                continue
            raise
    return None


def jolpica(path):
    return get_json(f"{JOLPICA}/{path}", 0.35)


def openf1(path):
    return get_json(f"{OPENF1}/{path}", 0.4)


def jolpica_all(path, key):
    """Every race of a paginated Jolpica table, merged by round."""
    races, offset = {}, 0
    while True:
        sep = "&" if "?" in path else "?"
        doc = jolpica(f"{path}{sep}limit=100&offset={offset}")
        mr = (doc or {}).get("MRData", {})
        for race in mr.get("RaceTable", {}).get("Races", []):
            rnd = int(race["round"])
            races.setdefault(rnd, []).extend(race.get(key, []))
        total = int(mr.get("total", 0))
        offset += 100
        if offset >= total:
            return races


def parse_iso(s):
    if not s:
        return None
    s = s.replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(s)
    except ValueError:
        # Python < 3.11 cannot parse 6-digit fractions with "+00:00" in some forms
        return datetime.fromisoformat(s[:19] + "+00:00")


def iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if dt else None


def num(v, nd=3):
    if v is None or v == "":
        return None
    try:
        return round(float(v), nd)
    except (TypeError, ValueError):
        return None


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, obj, compact=True):
    """Write only if the content changed. Returns True when written."""
    text = json.dumps(obj, ensure_ascii=False, separators=(",", ":")) if compact \
        else json.dumps(obj, ensure_ascii=False, indent=2)
    text += "\n"
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return True


def strip_volatile(obj):
    """Copy without the fields that change on every fetch."""
    if isinstance(obj, dict):
        return {k: strip_volatile(v) for k, v in obj.items() if k not in ("updated", "fetched")}
    if isinstance(obj, list):
        return [strip_volatile(v) for v in obj]
    return obj


def rome_now():
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo("Europe/Rome")).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:  # pragma: no cover
        return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


# --------------------------------------------------------------- Jolpica --

def event_name(race, country_count):
    loc = race["Circuit"]["Location"]
    country, city = loc.get("country", ""), loc.get("locality", "")
    if country == "USA":
        return US_CITIES.get(city, city)
    if country_count.get(country, 0) > 1:
        return city
    return COUNTRY_NAMES.get(country, country)


def build_schedule(year):
    doc = jolpica(f"{year}.json?limit=100")
    races = doc["MRData"]["RaceTable"]["Races"]
    counts = {}
    for r in races:
        c = r["Circuit"]["Location"].get("country", "")
        counts[c] = counts.get(c, 0) + 1
    rounds = []
    for r in races:
        loc = r["Circuit"]["Location"]
        sessions = {}
        for key, code in JOLPICA_SESSIONS.items():
            if key in r:
                sessions[code] = r[key]["date"] + "T" + r[key].get("time", "00:00:00Z")
        sessions["R"] = r["date"] + "T" + r.get("time", "00:00:00Z")
        rounds.append({
            "round": int(r["round"]),
            "name": event_name(r, counts),
            "race": r["raceName"],
            "circuit": r["Circuit"]["circuitName"],
            "circuitId": r["Circuit"]["circuitId"],
            "locality": loc.get("locality", ""),
            "country": loc.get("country", ""),
            "lat": num(loc.get("lat"), 4), "lon": num(loc.get("long"), 4),
            "date": r["date"],
            "sprint": "Sprint" in r,
            "sessions": {k: sessions[k] for k in SESSION_ORDER if k in sessions},
        })
    return rounds


def update_calendar(year, rounds):
    """series.f1 of data/calendars/<year>.json follows the official calendar."""
    doc = calendar_io.load_calendar(year)
    old = {e.get("round"): e for e in doc.get("series", {}).get("f1", [])}
    new = []
    for r in rounds:
        e = {"round": r["round"], "name": r["name"], "date": r["date"]}
        if old.get(r["round"], {}).get("weather"):
            e["weather"] = old[r["round"]]["weather"]
        new.append(e)
    doc.setdefault("series", {})["f1"] = new
    if calendar_io.save_calendar(doc):
        log(f"✓ F1 calendar {year} updated ({len(new)} rounds)")


def time_to_sec(t):
    if not t:
        return None
    try:
        parts = t.split(":")
        sec = 0.0
        for p in parts:
            sec = sec * 60 + float(p)
        return round(sec, 3)
    except ValueError:
        return None


def build_results(year):
    races = jolpica_all(f"{year}/results.json", "Results")
    sprints = jolpica_all(f"{year}/sprint.json", "SprintResults")
    quali = jolpica_all(f"{year}/qualifying.json", "QualifyingResults")
    drivers, teams, results = {}, {}, {}

    def remember(row):
        d, c = row["Driver"], row["Constructor"]
        drivers[d["driverId"]] = {
            "id": d["driverId"], "code": d.get("code") or d["familyName"][:3].upper(),
            "num": int(row.get("number") or d.get("permanentNumber") or 0),
            "first": d["givenName"], "last": d["familyName"],
            "nat": d.get("nationality", ""), "team": c["constructorId"],
        }
        teams[c["constructorId"]] = {"id": c["constructorId"], "name": c["name"]}
        return d["driverId"], c["constructorId"]

    def race_rows(rows):
        out = []
        for row in sorted(rows, key=lambda x: int(x["position"])):
            did, tid = remember(row)
            fl = row.get("FastestLap", {})
            out.append([
                int(row["position"]), row.get("positionText", ""), did, tid,
                int(row.get("grid") or 0), int(row.get("laps") or 0), row.get("status", ""),
                num(row.get("points"), 1) or 0,
                row.get("Time", {}).get("time", ""),
                int(fl["rank"]) if fl.get("rank") else None,
                fl.get("Time", {}).get("time", ""),
            ])
        return out

    for rnd in sorted(set(races) | set(sprints) | set(quali)):
        entry = {}
        if quali.get(rnd):
            q = []
            for row in sorted(quali[rnd], key=lambda x: int(x["position"])):
                did, tid = remember(row)
                q.append([int(row["position"]), did, tid, row.get("Q1", ""), row.get("Q2", ""), row.get("Q3", "")])
            entry["Q"] = q
        if sprints.get(rnd):
            entry["S"] = race_rows(sprints[rnd])
        if races.get(rnd):
            entry["R"] = race_rows(races[rnd])
        results[str(rnd)] = entry
    return drivers, teams, results


def build_standings(year, rounds, drivers, teams, results):
    """Per-round points history (race + sprint) and official standings."""
    n = max([int(k) for k, v in results.items() if v.get("R") or v.get("S")] or [0])
    d_hist = {d: {"hist": [0] * n, "spr": [0] * n, "gp": [0] * n} for d in drivers}
    t_hist = {t: [0] * n for t in teams}
    wins = {}
    for k, entry in results.items():
        i = int(k) - 1
        if i >= n:
            continue
        for code, field in (("R", "gp"), ("S", "spr")):
            for row in entry.get(code, []):
                did, tid, pts = row[2], row[3], row[7]
                d_hist.setdefault(did, {"hist": [0] * n, "spr": [0] * n, "gp": [0] * n})
                d_hist[did][field][i] += pts
                d_hist[did]["hist"][i] += pts
                t_hist.setdefault(tid, [0] * n)[i] += pts
                if code == "R" and row[0] == 1:
                    wins[did] = wins.get(did, 0) + 1
                    wins[tid] = wins.get(tid, 0) + 1

    # Official standings (penalties, ties, count-back) when available
    off_d, off_t = {}, {}
    try:
        ds = jolpica(f"{year}/driverstandings.json")["MRData"]["StandingsTable"]["StandingsLists"]
        for i, s in enumerate(ds[0]["DriverStandings"] if ds else []):
            off_d[s["Driver"]["driverId"]] = (int(s.get("position") or i + 1), num(s["points"], 1), int(s["wins"]))
        cs = jolpica(f"{year}/constructorstandings.json")["MRData"]["StandingsTable"]["StandingsLists"]
        for i, s in enumerate(cs[0]["ConstructorStandings"] if cs else []):
            off_t[s["Constructor"]["constructorId"]] = (int(s.get("position") or i + 1), num(s["points"], 1), int(s["wins"]))
    except Exception as e:  # standings are optional: history sums are a fallback
        log("  ! official standings not available:", e)

    def fmt(v):
        return int(v) if float(v).is_integer() else v

    d_rows = []
    for did, h in d_hist.items():
        total = sum(h["hist"])
        pos, pts, w = off_d.get(did, (None, total, wins.get(did, 0)))
        d_rows.append({
            "id": did, "pos": pos, "pts": fmt(pts), "wins": w,
            "hist": [fmt(x) for x in h["hist"]], "spr": [fmt(x) for x in h["spr"]], "gp": [fmt(x) for x in h["gp"]],
        })
    d_rows.sort(key=lambda r: (r["pos"] is None, r["pos"] or 0, -r["pts"]))
    for i, r in enumerate(d_rows):
        r["pos"] = i + 1
    t_rows = []
    for tid, h in t_hist.items():
        pos, pts, w = off_t.get(tid, (None, sum(h), wins.get(tid, 0)))
        t_rows.append({"id": tid, "pos": pos, "pts": fmt(pts), "wins": w, "hist": [fmt(x) for x in h]})
    t_rows.sort(key=lambda r: (r["pos"] is None, r["pos"] or 0, -r["pts"]))
    for i, r in enumerate(t_rows):
        r["pos"] = i + 1
    return {"rounds": n, "drivers": d_rows, "teams": t_rows}


# ---------------------------------------------------------------- OpenF1 --

def compact_session(sess, meeting_key):
    """Read one OpenF1 session and return the compact structure stored in the round file."""
    key = sess["session_key"]
    code = SESSION_CODES.get(sess["session_name"], sess["session_name"])
    out = {
        "key": key, "code": code, "name": sess["session_name"], "type": sess["session_type"],
        "start": iso(parse_iso(sess["date_start"])), "end": iso(parse_iso(sess["date_end"])),
    }
    drv = openf1(f"drivers?session_key={key}") or []
    out["drivers"] = {
        str(d["driver_number"]): {
            "c": d.get("name_acronym") or "", "n": f'{d.get("first_name") or ""} {d.get("last_name") or ""}'.strip()
                 or d.get("full_name", ""),
            "t": d.get("team_name") or "", "col": (d.get("team_colour") or "888888").upper(),
        } for d in drv
    }

    res = openf1(f"session_result?session_key={key}") or []
    result = []
    for r in sorted(res, key=lambda x: (x.get("position") is None, x.get("position") or 99)):
        status = "DSQ" if r.get("dsq") else "DNS" if r.get("dns") else "DNF" if r.get("dnf") else ""
        dur, gap = r.get("duration"), r.get("gap_to_leader")
        result.append({
            "d": r["driver_number"], "p": r.get("position"), "laps": r.get("number_of_laps"),
            "time": [num(x) for x in dur] if isinstance(dur, list) else num(dur),
            "gap": [x if isinstance(x, str) else num(x) for x in gap] if isinstance(gap, list)
                   else (gap if isinstance(gap, str) else num(gap)),
            "st": status,
        })
    out["result"] = result

    laps_raw = openf1(f"laps?session_key={key}") or []
    laps = {}
    for l in sorted(laps_raw, key=lambda x: (x["driver_number"], x["lap_number"])):
        laps.setdefault(str(l["driver_number"]), []).append([
            l["lap_number"], num(l.get("lap_duration")),
            num(l.get("duration_sector_1")), num(l.get("duration_sector_2")), num(l.get("duration_sector_3")),
            l.get("st_speed"), l.get("i1_speed"), l.get("i2_speed"),
            1 if l.get("is_pit_out_lap") else 0,
            l.get("date_start"),
        ])
    if code in ("R", "S"):
        add_positions(laps)
    for rows in laps.values():
        for row in rows:
            row.pop(9)  # lap start timestamp only needed for positions
    out["laps"] = laps

    st = openf1(f"stints?session_key={key}") or []
    stints = {}
    for s in sorted(st, key=lambda x: (x["driver_number"], x.get("stint_number") or 0)):
        stints.setdefault(str(s["driver_number"]), []).append([
            s.get("stint_number"), s.get("lap_start"), s.get("lap_end"),
            (s.get("compound") or "UNKNOWN").upper(), s.get("tyre_age_at_start"),
        ])
    out["stints"] = stints

    pits = {}
    if code in ("R", "S"):
        for p in openf1(f"pit?session_key={key}") or []:
            pits.setdefault(str(p["driver_number"]), []).append([
                p.get("lap_number"), num(p.get("lane_duration") or p.get("pit_duration"), 1), num(p.get("stop_duration"), 1),
            ])
    out["pits"] = pits

    wx = openf1(f"weather?session_key={key}") or []
    out["weather"] = weather_summary(wx, parse_iso(sess["date_start"]))

    rc = openf1(f"race_control?session_key={key}") or []
    msgs = []
    for m in sorted(rc, key=lambda x: x.get("date") or ""):
        cat, flag, text = m.get("category") or "", m.get("flag") or "", m.get("message") or ""
        if cat == "Flag" and flag in ("GREEN", "CLEAR", "BLUE") and "PIT EXIT" not in text:
            continue
        if cat in ("Drs", "CarEvent"):
            continue
        msgs.append([(m.get("date") or "")[11:19], m.get("lap_number"), cat, flag, text])
    out["rc"] = msgs[-200:]
    return out


def add_positions(laps):
    """Race/Sprint: position and gap to the leader at the end of every lap.

    Rows arrive as [lap, time, s1, s2, s3, st, i1, i2, pitOut, start]; pos and gap
    are appended (the caller then drops start)."""
    done = {}  # lap -> [(finish time, driver)]
    for drv, rows in laps.items():
        by_lap = {row[0]: row for row in rows}
        last = max(by_lap) if by_lap else 0
        prev_end = None
        for n in range(1, last + 1):
            row = by_lap.get(n)
            nxt = by_lap.get(n + 1)
            # end of lap n = start of lap n+1 (also fills laps missing in OpenF1)
            end = parse_iso(nxt[9]) if nxt and nxt[9] else None
            if not end and row:
                start = parse_iso(row[9]) or prev_end
                end = start + timedelta(seconds=row[1]) if start and row[1] else None
            prev_end = end
            if end:
                done.setdefault(n, []).append((end, drv))
    rank = {}
    for lap, items in done.items():
        items.sort()
        lead = items[0][0]
        for pos, (t, drv) in enumerate(items, start=1):
            rank[(drv, lap)] = (pos, round((t - lead).total_seconds(), 3))
    for drv, rows in laps.items():
        for row in rows:
            row.extend(rank.get((drv, row[0]), (None, None)))


def weather_summary(rows, start):
    if not rows:
        return {}
    def val(r, k):  # OpenF1 sometimes reports 0.0 for a missing temperature
        v = r.get(k)
        return None if v is None or (k.endswith("temperature") and v <= 0) else v

    def rng(k):
        vals = [val(r, k) for r in rows if val(r, k) is not None]
        return [round(min(vals), 1), round(max(vals), 1)] if vals else None
    series = []
    step = max(1, len(rows) // 60)
    for r in rows[::step]:
        t = parse_iso(r.get("date"))
        series.append([
            int((t - start).total_seconds() // 60) if (t and start) else None,
            val(r, "air_temperature"), val(r, "track_temperature"), 1 if r.get("rainfall") else 0,
        ])
    return {
        "air": rng("air_temperature"), "track": rng("track_temperature"),
        "hum": rng("humidity"), "wind": rng("wind_speed"),
        "rain": any(r.get("rainfall") for r in rows), "series": series,
    }


def match_round(meeting, rounds):
    start = (meeting.get("date_start") or "")[:10]
    end = (meeting.get("date_end") or "")[:10]
    for r in rounds:
        if start <= r["date"] <= end:
            return r
    return None


def update_sessions(year, rounds):
    """Fetch every finished OpenF1 session not stored yet (newest first)."""
    meetings = openf1(f"meetings?year={year}") or []
    sessions = openf1(f"sessions?year={year}") or []
    by_meeting = {}
    for s in sessions:
        by_meeting.setdefault(s["meeting_key"], []).append(s)

    rounds_dir = os.path.join(BASE_DIR, "data", "rounds", str(year), "f1")
    meetings = [m for m in meetings if "test" not in (m.get("meeting_name") or "").lower()]
    meetings.sort(key=lambda m: m.get("date_start") or "", reverse=True)
    pending = 0
    colours = {}
    for m in meetings:
        rnd = match_round(m, rounds)
        if not rnd:
            continue
        path = os.path.join(rounds_dir, f'{rnd["round"]:02d}.json')
        doc = read_json(path, {}) or {}
        stored = {s["key"]: s for s in doc.get("sessions", [])}
        changed = False
        sess_list = sorted(by_meeting.get(m["meeting_key"], []), key=lambda s: s["date_start"])
        for s in sess_list:
            if s.get("is_cancelled"):
                continue
            start, end = parse_iso(s["date_start"]), parse_iso(s["date_end"])
            if not start or start > NOW:
                continue
            old = stored.get(s["session_key"])
            if old and old.get("final") and old.get("v") == FORMAT:
                continue
            if time.time() - START > TIME_BUDGET:
                pending += 1
                continue
            try:
                new = compact_session(s, m["meeting_key"])
            except Exception as e:
                log(f'  ! {rnd["name"]} {s["session_name"]}: {e}')
                pending += 1
                continue
            has_laps = any(new["laps"].values())
            new["final"] = bool(end and (
                (NOW - end > FINAL_AFTER and has_laps and new["result"]) or NOW - end > GIVE_UP_AFTER))
            new["fetched"] = iso(NOW)
            new["v"] = FORMAT
            if not old or strip_volatile(old) != strip_volatile(new):
                changed = True
            stored[s["session_key"]] = new
            log(f'  ✓ {rnd["name"]} {new["code"]}: {sum(len(v) for v in new["laps"].values())} laps'
                f'{" (final)" if new["final"] else ""}')
        for s in stored.values():
            for d in s.get("drivers", {}).values():
                if d.get("t") and d.get("col"):
                    colours.setdefault(d["t"], d["col"])
        if not stored:
            continue
        sess_sorted = sorted(stored.values(), key=lambda s: s.get("start") or "")
        new_doc = {
            "season": int(year), "round": rnd["round"], "name": rnd["name"], "race": rnd["race"],
            "meeting_key": m["meeting_key"], "official": m.get("meeting_official_name", ""),
            "circuit": rnd["circuit"], "location": m.get("location", ""), "country": m.get("country_name", ""),
            "gmt_offset": m.get("gmt_offset", ""), "circuit_image": m.get("circuit_image", ""),
            "date_start": iso(parse_iso(m.get("date_start"))), "date_end": iso(parse_iso(m.get("date_end"))),
            "sessions": sess_sorted,
        }
        if changed or strip_volatile(new_doc) != strip_volatile(doc):
            write_json(path, new_doc)
            log(f'✓ data/rounds/{year}/f1/{rnd["round"]:02d}.json written')
    if pending:
        log(f"… {pending} sessions left for the next run (time budget {TIME_BUDGET:.0f}s)")
    return colours


# ------------------------------------------------------------------ main --

def team_colour(team_id, team_name, colours):
    for name, col in colours.items():
        a, b = name.lower().replace(" ", ""), team_name.lower().replace(" ", "")
        if a and b and (a in b or b in a):
            return col
    return TEAM_COLOURS.get(team_id, "888888")


def main(year=None):
    """F1 season `year` (default: the season in progress). A past season
    (backfill_series.py) also writes its final standings to data/f1/<year>.json."""
    live = year is None
    year = int(year or calendar_io.load_season()["year"])
    season_path = os.path.join(BASE_DIR, "data", "f1", f"{year}_season.json")
    old = read_json(season_path, {}) or {}

    try:
        rounds = build_schedule(year)
    except Exception as e:
        log("F1 schedule not available (Jolpica):", e)
        return
    update_calendar(year, rounds)

    # Classifications/standings: re-read when a race weekend is under way or recently
    # ended, when the last full read is old, or when nothing is stored yet.
    last_full = parse_iso(old.get("fullRefresh"))
    recent = any(
        parse_iso(t) and NOW - timedelta(days=2) < parse_iso(t) < NOW + timedelta(hours=1)
        for r in rounds for t in r["sessions"].values())
    need_full = (not old.get("results") or not last_full or NOW - last_full > FULL_REFRESH
                 or (recent and NOW - last_full > timedelta(minutes=15)))
    if need_full:
        try:
            drivers, teams, results = build_results(year)
            standings = build_standings(year, rounds, drivers, teams, results)
            full_stamp = iso(NOW)
        except Exception as e:
            log("F1 results not available (Jolpica):", e)
            need_full = False
    if not need_full:
        drivers = {d["id"]: d for d in old.get("drivers", [])}
        teams = {t["id"]: t for t in old.get("teams", [])}
        results, standings = old.get("results", {}), old.get("standings", {})
        full_stamp = old.get("fullRefresh")

    try:
        colours = update_sessions(year, rounds)
    except Exception as e:
        log("OpenF1 not available:", e)
        colours = {}

    old_teams = {t["id"]: t for t in old.get("teams", [])}
    team_rows = []
    for tid, t in teams.items():
        col = team_colour(tid, t["name"], colours) if colours else old_teams.get(tid, {}).get("col") \
            or TEAM_COLOURS.get(tid, "888888")
        team_rows.append({"id": tid, "name": t["name"], "col": col})
    # status of each round for the pages
    stored = set()
    rdir = os.path.join(BASE_DIR, "data", "rounds", str(year), "f1")
    if os.path.isdir(rdir):
        stored = {int(f[:2]) for f in os.listdir(rdir) if f.endswith(".json") and f[:2].isdigit()}
    for r in rounds:
        r["data"] = r["round"] in stored
        r["done"] = bool(results.get(str(r["round"]), {}).get("R"))

    season = {
        "season": year,
        "updated": old.get("updated", ""),
        "fullRefresh": full_stamp,
        "sources": ["Jolpica (Ergast API)", "OpenF1"],
        "rounds": rounds,
        "drivers": sorted(drivers.values(), key=lambda d: d["last"]),
        "teams": sorted(team_rows, key=lambda t: t["name"]),
        "results": results,
        "standings": standings,
    }
    if strip_volatile({k: v for k, v in season.items() if k != "fullRefresh"}) != \
            strip_volatile({k: v for k, v in old.items() if k != "fullRefresh"}):
        season["updated"] = rome_now() + " · Auto-update"
        write_json(season_path, season)
        log(f"✓ data/f1/{year}_season.json updated")
    else:
        log("= F1 season data unchanged")

    if live:
        update_standings_latest(season)
    else:
        write_past_standings(season)


def f1_rows(season):
    """Drivers' and constructors' rows in the layout of data/standings_latest.json."""
    st = season.get("standings") or {}
    drivers = {d["id"]: d for d in season["drivers"]}
    teams = {t["id"]: t for t in season["teams"]}
    f1 = []
    for r in st.get("drivers", []):
        d = drivers.get(r["id"], {})
        f1.append({
            "name": f'{d.get("first", "")} {d.get("last", r["id"])}'.strip(),
            "team": teams.get(d.get("team"), {}).get("name", ""), "number": d.get("num") or None, "nat": d.get("nat", ""),
            "pts": r["pts"], "history": r["hist"],
            "sprint_pts": sum(r["spr"]), "sprint_history": r["spr"],
            "long_pts": sum(r["gp"]), "long_history": r["gp"],
        })
    cons = [{"name": teams.get(t["id"], {}).get("name", t["id"]), "pts": t["pts"], "history": t["hist"]}
            for t in st.get("teams", [])]
    return f1, cons


def write_past_standings(season):
    """data/f1/<year>.json: final standings of a past season (home page, season menu)."""
    f1, cons = f1_rows(season)
    if not f1:
        return
    year = season["season"]
    doc = {
        "season": year, "category": "f1", "lastUpdated": f"{year} final standings · {rome_now()[:10]}",
        "calendar": [{"round": r["round"], "name": r["name"], "date": r["date"]} for r in season["rounds"]],
        "riders": f1, "constructors": cons, "teams": [],
    }
    path = os.path.join(BASE_DIR, "data", "f1", f"{year}.json")
    old = read_json(path, {}) or {}
    if {k: v for k, v in old.items() if k != "lastUpdated"} != {k: v for k, v in doc.items() if k != "lastUpdated"}:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, indent=2, ensure_ascii=False)
        log(f"✓ data/f1/{year}.json written ({len(f1)} drivers)")


def update_standings_latest(season):
    """Keep index.html / CSV / Excel in step: f1 and f1_constructors keys."""
    path = os.path.join(BASE_DIR, "data", "standings_latest.json")
    record = read_json(path)
    st = season.get("standings") or {}
    if record is None or not st.get("drivers"):
        return
    f1, cons = f1_rows(season)
    if record.get("f1") == f1 and record.get("f1_constructors") == cons:
        return
    record["f1"], record["f1_constructors"] = f1, cons
    record["_updated"] = rome_now() + " · Auto-update"
    with open(path, "w", encoding="utf-8") as f:
        json.dump(record, f, indent=2, ensure_ascii=False)
    log("✓ data/standings_latest.json: F1 standings updated")


if __name__ == "__main__":
    main()
