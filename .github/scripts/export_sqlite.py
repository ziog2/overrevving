#!/usr/bin/env python3
"""
Single SQLite database with every downloaded and computed data of the site,
for Grafana (SQLite data source plugin) or any SQL tool.

Output: exports/overrevving.sqlite (not committed: the workflow publishes it as
the asset of the GitHub release "database", always at the same address:
https://github.com/ziog2/overrevving/releases/download/database/overrevving.sqlite)

Every table has a `season` column, so seasons accumulate in the same database
(data/rounds/<year>/..., data/calendars/<year>.json, data/sbk/results_<year>.json).
Lap times are stored in seconds (REAL); dates and times in ISO 8601 UTC.
"""
import csv
import glob
import json
import os
import re
import sqlite3
import sys
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

BASE = calendar_io.BASE_DIR
DATA = os.path.join(BASE, "data")
OUT = os.path.join(BASE, "exports", "overrevving.sqlite")
SEASON = int(calendar_io.load_season()["year"])

SCHEMA = """
CREATE TABLE series (id TEXT PRIMARY KEY, label TEXT);
CREATE TABLE calendar (season INT, series TEXT, round INT, name TEXT, date TEXT, circuit TEXT, country TEXT, weather TEXT);
CREATE TABLE gp_rounds (season INT, round TEXT, gp TEXT, name TEXT, circuit TEXT, location TEXT, country TEXT, dates TEXT);
CREATE TABLE tests (season INT, round TEXT, code TEXT, name TEXT, date TEXT, end_date TEXT, weather TEXT);
CREATE TABLE standings_riders (season INT, series TEXT, position INT, rider TEXT, points REAL, number TEXT, team TEXT,
  bike TEXT, nationality TEXT, sprint_points REAL, race_points REAL);
CREATE TABLE standings_constructors (season INT, series TEXT, position INT, name TEXT, points REAL);
CREATE TABLE standings_teams (season INT, series TEXT, position INT, name TEXT, points REAL);
CREATE TABLE round_points (season INT, series TEXT, round INT, event TEXT, date TEXT, rider TEXT,
  sprint_points REAL, race_points REAL, points REAL, cumulative_points REAL);
CREATE TABLE session_results (season INT, series TEXT, gp TEXT, session TEXT, position INT, rider TEXT,
  laps INT, time TEXT, status TEXT, points REAL);
CREATE TABLE sx_manufacturer_points (season INT, round_no INT, round TEXT, manufacturer TEXT, points INT, cumulative_points INT,
  rider_450 TEXT, points_450 INT, rider_250 TEXT, points_250 INT);
CREATE TABLE offroad_results (season INT, series TEXT, round TEXT, format TEXT, session TEXT, position INT, number TEXT, rider TEXT,
  nationality TEXT, bike TEXT, team TEXT, laps INT, time TEXT, gap TEXT, status TEXT, best_lap_s REAL, avg_speed REAL, points INT);
CREATE TABLE session_weather (season INT, series TEXT, gp TEXT, session TEXT, track_condition TEXT, air_c REAL, track_c REAL, humidity_pct REAL);
CREATE TABLE race_laps (season INT, series TEXT, gp TEXT, session TEXT, rider TEXT, lap INT, lap_time TEXT, lap_s REAL,
  s1 REAL, s2 REAL, s3 REAL, s4 REAL, top_speed REAL, gap_ahead_s REAL, slipstream INT);
CREATE TABLE race_positions (season INT, series TEXT, gp TEXT, session TEXT, rider TEXT, lap INT, position INT, gap_s REAL);
CREATE TABLE practice_stints (season INT, series TEXT, gp TEXT, session TEXT, rider TEXT, number TEXT, run INT,
  front_tyre TEXT, rear_tyre TEXT, laps INT, start_lap INT, end_lap INT, fastest_s REAL, stint_type TEXT);
CREATE TABLE practice_laps (season INT, series TEXT, gp TEXT, session TEXT, rider TEXT, run INT, front_tyre TEXT,
  rear_tyre TEXT, lap INT, lap_time TEXT, lap_s REAL, s1 REAL, s2 REAL, s3 REAL, s4 REAL, pit INT, top_speed REAL);
CREATE TABLE race_rider_stats (season INT, series TEXT, gp TEXT, session TEXT, rider TEXT, number TEXT, team TEXT,
  manufacturer TEXT, position INT, status TEXT, laps INT, points REAL, grid INT, positions_gained INT, lap1_position INT,
  lap1_gain INT, best_lap_s REAL, best_lap_no INT, top_speed REAL, top_speed_lap INT, avg_pace_s REAL, pace_std_s REAL,
  clean_laps INT, ideal_lap_s REAL, best_s1 REAL, best_s2 REAL, best_s3 REAL, best_s4 REAL,
  -- MXGP, MX2 and Supercross only: place at the first crossing of the line, places won from there, laps led
  start_position INT, comeback_places INT, laps_led INT, best_running_position INT);
CREATE TABLE race_manufacturer_stats (season INT, series TEXT, gp TEXT, session TEXT, manufacturer TEXT, riders INT,
  finishers INT, best_position INT, points REAL, avg_pace_s REAL, best_lap_s REAL, top_speed REAL);
CREATE TABLE race_teammate_stats (season INT, series TEXT, gp TEXT, session TEXT, team TEXT, manufacturer TEXT,
  rider_ahead TEXT, rider_behind TEXT, pos_ahead INT, pos_behind INT, grid_ahead INT, grid_behind INT,
  pace_delta_s REAL, best_lap_delta_s REAL);
CREATE TABLE race_session_stats (season INT, series TEXT, gp TEXT, session TEXT, winner TEXT, laps INT, margin_s REAL,
  fastest_lap_rider TEXT, fastest_lap_s REAL, fastest_lap_no INT, top_speed_rider TEXT, top_speed REAL,
  most_gained_rider TEXT, most_gained INT, starters INT, finishers INT,
  holeshot_rider TEXT, holeshot_official INT, most_laps_led_rider TEXT, most_laps_led INT, comeback_rider TEXT, comeback_places INT);
-- MXGP and MX2: points of the weekend. Grand Prix = Race 1 + Race 2, the Qualifying Race counts for the championship only
CREATE TABLE mx_gp_classification (season INT, series TEXT, gp TEXT, position INT, rider TEXT, manufacturer TEXT,
  race1_points INT, race2_points INT, gp_points INT, qualifying_race_points INT);
-- Supercross: every timing split of every lap (6 to 9 by track; s1-s4 of race_laps and practice_laps group them in 4 parts)
CREATE TABLE sx_lap_splits (season INT, series TEXT, gp TEXT, session TEXT, rider TEXT, run INT, lap INT, split1 REAL, split2 REAL,
  split3 REAL, split4 REAL, split5 REAL, split6 REAL, split7 REAL, split8 REAL, split9 REAL);
CREATE TABLE sx_best_splits (season INT, series TEXT, gp TEXT, session TEXT, rider TEXT, split1 REAL, split2 REAL,
  split3 REAL, split4 REAL, split5 REAL, split6 REAL, split7 REAL, split8 REAL, split9 REAL);
CREATE TABLE practice_rider_stats (season INT, series TEXT, gp TEXT, session TEXT, rider TEXT, laps INT,
  best_lap_s REAL, ideal_lap_s REAL, best5_avg_s REAL, best_s1 REAL, best_s2 REAL, best_s3 REAL, best_s4 REAL,
  max_speed REAL, min_speed REAL, top5_avg_speed REAL, best3_avg_s REAL);
CREATE TABLE practice_session_stats (season INT, series TEXT, gp TEXT, session TEXT, fastest_rider TEXT, fastest_lap_s REAL,
  margin_s REAL, second_rider TEXT, ideal_lap_rider TEXT, ideal_lap_s REAL, top_speed_rider TEXT, top_speed REAL,
  most_laps_rider TEXT, most_laps INT, riders_within_1s INT, riders INT, best3_rider TEXT, best3_avg_s REAL);
CREATE TABLE season_rider_stats (season INT, series TEXT, rider TEXT, race_wins INT, race_podiums INT, sprint_wins INT,
  poles INT, races_without_points INT, sprints_without_points INT, avg_positions_gained REAL, races_with_grid INT);
CREATE TABLE season_teammate_stats (season INT, series TEXT, team TEXT, rider_a TEXT, rider_b TEXT, quali_a INT, quali_b INT,
  race_a INT, race_b INT, points_a REAL, points_b REAL, sprint_a INT, sprint_b INT,
  quali_gap_s REAL); -- median gap of rider_a to rider_b, F1 only, negative = rider_a faster
CREATE TABLE season_constructor_points (season INT, series TEXT, round INT, constructor TEXT, cumulative_points REAL);
CREATE TABLE season_team_points (season INT, series TEXT, round INT, team TEXT, cumulative_points REAL);
CREATE TABLE ai_commentary (season INT, series TEXT, rider TEXT, after_round INT, model TEXT, text TEXT);
CREATE TABLE ai_gp_commentary (season INT, series TEXT, gp TEXT, session TEXT, model TEXT, text TEXT);
-- MotoGP tyres of every run, races included (S soft, M medium, H hard, W wet, I intermediate)
CREATE TABLE motogp_tyre_runs (season INT, gp TEXT, session TEXT, rider TEXT, manufacturer TEXT, run INT, front TEXT, rear TEXT, laps INT);
CREATE TABLE test_laps (season INT, test TEXT, test_code TEXT, session TEXT, rider TEXT, run INT, lap INT,
  lap_s REAL, s1 REAL, s2 REAL, s3 REAL, s4 REAL, top_speed REAL);
CREATE TABLE test_stints (season INT, test TEXT, test_code TEXT, session TEXT, rider TEXT, number TEXT, run INT,
  front_tyre TEXT, rear_tyre TEXT, laps INT, start_lap INT, end_lap INT, fastest_s REAL);
CREATE TABLE sbk_race_results (season INT, round INT, round_code TEXT, event TEXT, date TEXT, race TEXT, position INT,
  number INT, rider TEXT, nationality TEXT, team TEXT, laps INT, time_ms INT, status TEXT, best_lap_ms INT,
  top_speed REAL, points INT, air_c REAL, track_c REAL);
CREATE TABLE schedule_sessions (series TEXT, event TEXT, kind TEXT, circuit TEXT, country TEXT, session_code TEXT,
  session TEXT, start_utc TEXT, end_utc TEXT, status TEXT);
CREATE TABLE translations (lang TEXT, source TEXT, english TEXT, text TEXT);
CREATE TABLE news (id TEXT, published_utc TEXT, category TEXT, source TEXT, title TEXT, link TEXT);
CREATE TABLE site_visits_daily (date TEXT, metric TEXT, value REAL);
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
"""

# One set of tables for each championship with forecast and habits: motogp_forecast, moto2_forecast...
FORECAST_SERIES = {"motogp": "MotoGP", "moto2": "Moto2", "moto3": "Moto3", "sbk": "WorldSBK"}
FORECAST_SCHEMA = """
-- {label}: forecast of every race after each completed session, with the real result once known (tyres only in MotoGP)
CREATE TABLE {s}_forecast (season INT, gp TEXT, round TEXT, target TEXT, after_session TEXT, rider TEXT, position INT,
  front TEXT, rear TEXT, front_sure REAL, rear_sure REAL, pace_gap_pct REAL, pace_s REAL, grid INT, grid_effect_s REAL,
  habit_places REAL, win_chance REAL, podium_chance REAL, top10_chance REAL, real_position INT, real_pace_s REAL, real_tyres TEXT);
CREATE TABLE {s}_forecast_errors (season INT, gp TEXT, target TEXT, after_session TEXT, avg_places REAL, within_3 REAL,
  podium_riders_right INT, winner_right INT, avg_pace_s REAL, front_right REAL, rear_right REAL);
-- How riders and manufacturers work in practice: value and average of the field in the same sessions
CREATE TABLE {s}_practice_methods (season INT, kind TEXT, name TEXT, gps INT, metric TEXT, value REAL, field_value REAL);
-- Habits in the races (meaning of the metrics: build_race_habits.py); links between two habits, repeat from year to year, circuits
CREATE TABLE {s}_race_habits (season INT, kind TEXT, name TEXT, races INT, metric TEXT, value REAL, field_value REAL);
CREATE TABLE {s}_habit_links (metric_a TEXT, metric_b TEXT, correlation REAL, same_pace_correlation REAL, riders INT, solid INT);
CREATE TABLE {s}_habit_repeat (metric TEXT, year_to_year_correlation REAL, pairs INT, without_top_rider REAL);
CREATE TABLE {s}_circuit_races (gp TEXT, circuit TEXT, races INT, passing_pct REAL, not_finished_pct REAL, pace_drop_pct REAL);
CREATE TABLE {s}_win_facts (season INT, session TEXT, races INT, from_pole INT, from_front_row INT, from_7th_or_back INT, led_lap1 INT, top3_lap1 INT);
"""
# Report card of the forecasts (build_forecast_scores.py), all the championships together. season 0 = every season
SCORES_SCHEMA = """
-- Last forecast before each race against the result; grid_* = the starting grid taken as a forecast. counts = 0: wet race, left out of the averages
CREATE TABLE forecast_scores (season INT, series TEXT, gp TEXT, name TEXT, date TEXT, target TEXT, after_session TEXT, counts INT, avg_places REAL,
  within_3 REAL, winner_right INT, podium_right INT, avg_pace_s REAL, front_right REAL, rear_right REAL, grid_avg_places REAL, grid_winner_right INT, grid_podium_right INT);
-- Average of the season, for each kind of race and all together (target "all")
CREATE TABLE forecast_score_totals (season INT, series TEXT, target TEXT, races INT, avg_places REAL, within_3 REAL, winners_right INT, podium_right INT,
  avg_pace_s REAL, front_right REAL, rear_right REAL, grid_avg_places REAL, races_better_than_grid INT, races_worse_than_grid INT);
-- Average error of the forecasts made after each session
CREATE TABLE forecast_score_stages (season INT, series TEXT, target TEXT, after_session TEXT, races INT, avg_places REAL);
-- Chances given (from_pct to to_pct) and how often they came true
CREATE TABLE forecast_score_chances (season INT, series TEXT, kind TEXT, from_pct INT, to_pct INT, riders INT, avg_chance REAL, happened INT);
-- Places better (+) or worse (-) than forecast, and average distance
CREATE TABLE forecast_score_riders (season INT, series TEXT, rider TEXT, races INT, places_better REAL, avg_distance REAL);
"""
# Forecast and real average lap of every rider, with the weather of the race: one view for all the classes
PACE_VIEW = "CREATE VIEW forecast_pace AS " + " UNION ALL ".join(f"""
SELECT f.season, '{s}' AS series, f.gp, f.round, f.target, f.after_session, f.rider, f.pace_s AS forecast_pace_s, f.real_pace_s,
  ROUND(f.real_pace_s - f.pace_s, 3) AS difference_s, w.track_condition, w.air_c, w.track_c, w.humidity_pct
FROM {s}_forecast f LEFT JOIN session_weather w ON w.season = f.season AND w.series = '{s}' AND w.gp = f.gp AND w.session = f.target
WHERE f.pace_s IS NOT NULL AND f.real_pace_s IS NOT NULL""" for s in FORECAST_SERIES)

SERIES = {"motogp": "MotoGP", "moto2": "Moto2", "moto3": "Moto3", "sbk": "WorldSBK", "f1": "F1",
          "mxgp": "MXGP", "mx2": "MX2", "sx450": "SX 450", "sx250e": "SX 250 East", "sx250w": "SX 250 West"}
OFFROAD = ("mxgp", "mx2", "sx450", "sx250e", "sx250w")
CLASSES = ("motogp", "moto2", "moto3")


def load(path, default=None):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return default


def lap_seconds(t):
    """1'29.672 / 01:28.652 / 40:46.900 / 1:02:03.4 -> seconds."""
    if t is None:
        return None
    if isinstance(t, (int, float)):
        return float(t)
    s = str(t).strip().replace("'", ":")
    if not re.match(r"^[\d:.]+$", s):
        return None
    sec = 0.0
    try:
        for part in s.split(":"):
            sec = sec * 60 + float(part)
    except ValueError:
        return None
    return sec


def speed_trap_points():
    """Last timing point before the speed trap of each circuit, kept in js/fp1_analysis.js."""
    with open(os.path.join(os.path.dirname(DATA), "js", "fp1_analysis.js"), encoding="utf-8") as f:
        return json.loads(re.search(r"SPEED_TRAP_POINT = (\{.*?\});", f.read()).group(1))


def slipstream(laps, point, official):
    """{(rider, lap): gap to the rider ahead at the last timing point before the speed trap}, the same rule as
    slipstreamGaps() in js/fp1_analysis.js. Empty when the lap times do not add up to the official race times."""
    passes, ends = [], {}
    for rider, lst in laps.items():
        clock, nxt = 0.0, 1
        for lp in lst or []:
            sec = lap_seconds(lp.get("time"))
            if not sec or lp.get("lap") != nxt:
                break
            parts = [lp.get(k) for k in ("t1", "t2", "t3")[:point]]
            if all(parts):
                passes.append((clock + sum(parts), rider, nxt))
            clock += sec
            nxt += 1
        ends[rider] = (nxt - 1, clock)
    diffs = []
    for r in official or []:
        rider = r.get("rider") if isinstance(r.get("rider"), str) else (r.get("rider") or {}).get("full_name")
        t = r["time_ms"] / 1000 if r.get("time_ms") else lap_seconds(r.get("time"))
        if t and rider in ends and ends[rider][0] == r.get("laps"):
            diffs.append(ends[rider][1] - t)
    diffs.sort()
    if len(diffs) < 3 or sum(abs(d - diffs[len(diffs) // 2]) > 0.05 for d in diffs) > len(diffs) * 0.4:
        return {}
    passes.sort(key=lambda p: p[0])
    return {(b[1], b[2]): round(b[0] - a[0], 3) for a, b in zip(passes, passes[1:])}


def weather(w):
    """'Dry | Air: 16°C | Track: 19°C' -> ('Dry', 16, 19, None). Humidity: WorldSBK only."""
    if not isinstance(w, str):
        return None, None, None, None
    cond = w.split("|")[0].strip()
    air = re.search(r"Air:\s*(-?[\d.]+)", w)
    trk = re.search(r"Track:\s*(-?[\d.]+)", w)
    hum = re.search(r"Humidity:\s*([\d.]+)", w)
    return (cond, *(float(m.group(1)) if m else None for m in (air, trk, hum)))


def tow_columns(tow, rider, lp):
    gap = tow.get((rider, lp.get("lap")))
    return gap, (None if gap is None else int(gap < 0.2))


def name_key(name):
    text = unicodedata.normalize("NFD", str(name or ""))
    return " ".join("".join(c for c in text if not unicodedata.combining(c)).lower().split())


def four_sectors(splits, names=None):
    """The best sectors of a rider in the columns s1-s4. Motocross with two sectors measured as one ("T1-2"): both empty.
    Supercross has more splits than columns: they are in sx_best_splits."""
    if not splits or (len(splits) > 4 and not names):
        return [None] * 4
    out = dict(zip(names or ("T1", "T2", "T3", "T4"), splits))
    return [out.get(f"T{i}") for i in (1, 2, 3, 4)]


def lap_text(sec):
    m, ms = divmod(round(sec * 1000), 60000)
    return f"{m}'{ms // 1000:02d}.{ms % 1000:03d}"


def offroad_laps(ins, y, cls, gp, g):
    """Laps of MXGP, MX2 and Supercross (update_offroad_events.py): races, practice and qualifying."""
    stats = (g.get("EVENT_STATS_DATA") or {}).get(gp) or {}
    practice = (g.get("EVENT_PRACTICE_STATS_DATA") or {}).get(gp) or {}
    race_laps, positions, practice_laps, splits, best = [], [], [], [], []
    for sess, t in ((g.get("EVENT_TIMING_DATA") or {}).get(gp) or {}).items():
        names, cuts, count = t.get("names"), t.get("cuts"), t.get("splits")

        def sectors(values):
            if not cuts:
                return four_sectors(values, names)
            edges = [0, *cuts, count]
            parts = [values[a:b] for a, b in zip(edges, edges[1:])]
            return [round(sum(p), 3) if p and all(v is not None for v in p) else None for p in parts]

        def add_splits(rider, run, lap, values):
            if cls.startswith("sx") and any(v is not None for v in values):
                splits.append((y, cls, gp, sess, rider, run, lap, *(list(values) + [None] * 9)[:9]))

        for rider, d in t["riders"].items():
            for i, (sec, pos, gap, *values) in enumerate(d.get("laps") or [], 1):
                if sec:
                    race_laps.append((y, cls, gp, sess, rider, i, lap_text(sec), sec, *sectors(values), None, None, None))
                if pos:
                    positions.append((y, cls, gp, sess, rider, i, pos, gap))
                add_splits(rider, None, i, values)
            lap = 0
            for run, laps in enumerate(d.get("runs") or [], 1):
                for sec, *values in laps:
                    lap += 1
                    practice_laps.append((y, cls, gp, sess, rider, run, None, None, lap, lap_text(sec) if sec else None, sec, *sectors(values), 0, None))
                    add_splits(rider, run, lap, values)
    if cls.startswith("sx"):
        for sess, st in (*stats.items(), *practice.items()):
            best += [(y, cls, gp, sess, r["rider"], *(r["sectors"] + [None] * 9)[:9]) for r in st.get("riders") or [] if r.get("sectors")]
    ins("race_laps", race_laps)
    ins("race_positions", positions)
    ins("practice_laps", practice_laps)
    ins("sx_lap_splits", splits)
    ins("sx_best_splits", best)
    for sess, st in practice.items():
        ins("practice_rider_stats", [(y, cls, gp, sess, r["rider"], r.get("laps"), r.get("bestLap"), r.get("ideal"), None,
                                      *four_sectors(r.get("sectors"), st.get("splitNames")), None, None, None, r.get("best3"))
                                     for r in st.get("riders") or []])
    ins("mx_gp_classification", [(y, cls, gp, r.get("pos"), r["rider"], r.get("bike"), r.get("race1"), r.get("race2"), r.get("pts"), r.get("qr"))
                                 for r in (g.get("EVENT_GP_POINTS_DATA") or {}).get(gp) or []])


def num(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    tmp = OUT + ".tmp"
    if os.path.exists(tmp):
        os.remove(tmp)
    db = sqlite3.connect(tmp)
    db.executescript(SCHEMA)
    for sid, label in FORECAST_SERIES.items():
        db.executescript(FORECAST_SCHEMA.format(s=sid, label=label))
    db.executescript(SCORES_SCHEMA)
    db.execute(PACE_VIEW)
    ins = lambda table, rows: rows and db.executemany(  # noqa: E731
        f"INSERT INTO {table} VALUES ({','.join('?' * len(rows[0]))})", rows)

    ins("series", sorted(SERIES.items()))

    # Calendars of every season available
    for path in sorted(glob.glob(os.path.join(DATA, "calendars", "*.json"))):
        doc = load(path, {})
        y = doc.get("year")
        rows = []
        for sid, evs in (doc.get("series") or {}).items():
            for e in evs:
                rows.append((y, sid, num(e.get("round")), e.get("name"), e.get("date"),
                             e.get("circuit") or e.get("location"), e.get("country"), e.get("weather")))
        ins("calendar", rows)
        ins("gp_rounds", [(y, r.get("round"), r.get("short"), r.get("name"), r.get("circuit"), r.get("location"),
                           r.get("countryCode"), r.get("date")) for r in doc.get("motogp_rounds", [])])
        ins("tests", [(y, t.get("round"), t.get("code"), t.get("name"), t.get("date"), t.get("endDate"),
                       t.get("weatherDetails") or t.get("weather")) for t in doc.get("motogp_tests", [])])

    # Standings and points per round: season in progress (standings_latest.json)
    # and the final standings of past seasons (data/<series>/<year>.json).
    def add_standings(season, sid, riders, constructors, teams, events):
        ins("standings_riders", [(season, sid, i, r.get("name"), r.get("pts"), str(r["number"]) if r.get("number") is not None else None,
                                  r.get("team"), r.get("bike") or r.get("manufacturer"), r.get("nat"), r.get("sprint_pts"), r.get("long_pts"))
                                 for i, r in enumerate(riders, 1)])
        ins("standings_constructors", [(season, sid, i, c.get("name"), c.get("pts")) for i, c in enumerate(constructors or [], 1)])
        ins("standings_teams", [(season, sid, i, c.get("name"), c.get("pts")) for i, c in enumerate(teams or [], 1)])
        rows = []
        for r in riders:
            hist = r.get("history") or []
            spr = r.get("sprint_history") or [None] * len(hist)
            lng = r.get("long_history") or [None] * len(hist)
            cum = 0
            for i, p in enumerate(hist):
                ev = events[i] if i < len(events) else {}
                cum += p or 0
                rows.append((season, sid, i + 1, ev.get("name"), ev.get("date"), r.get("name"),
                             spr[i] if i < len(spr) else None, lng[i] if i < len(lng) else None, p, cum))
        ins("round_points", rows)

    st = load(os.path.join(DATA, "standings_latest.json"), {})
    # Every championship changes year at its own first race
    live_year = {sid: calendar_io.series_season(sid) for sid in SERIES}
    for sid in SERIES:
        y = live_year[sid]
        add_standings(y, sid, st.get(sid) or [], st.get(sid + "_constructors"), st.get(sid + "_teams"),
                      (calendar_io.load_calendar(y).get("series") or {}).get(sid, []))
    for sid in SERIES:
        for path in sorted(glob.glob(os.path.join(DATA, sid, "[0-9][0-9][0-9][0-9].json"))):
            doc = load(path, {}) or {}
            y = doc.get("season")
            if not y or int(y) == live_year[sid] or not doc.get("riders"):
                continue
            past_cal = (calendar_io.load_calendar(y).get("series") or {}).get(sid) or doc.get("calendar") or []
            add_standings(int(y), sid, doc.get("riders") or [], doc.get("constructors"), doc.get("teams"), past_cal)

    # MotoGP / Moto2 / Moto3 / WorldSBK: one file per GP (round), every season
    trap = speed_trap_points()
    for path in sorted(glob.glob(os.path.join(DATA, "rounds", "*", "*", "*.json"))):
        if os.path.basename(path) == "index.json":
            continue
        doc = load(path, {})
        y, cls, gp = doc.get("year"), doc.get("cls"), doc.get("short")
        g = doc.get("globals") or {}
        if not (y and cls and gp):
            continue
        res = (g.get("STATIC_EVENT_DATA") or {}).get(gp) or {}
        rows = []
        for sess, lst in res.items():
            if isinstance(lst, list):
                for r in lst:
                    rows.append((y, cls, gp, sess, num(r.get("pos")), r.get("rider"), num(r.get("laps")),
                                 r.get("time"), r.get("status"), r.get("pts")))
        ins("session_results", rows)
        if cls in OFFROAD:  # MXGP, MX2 and Supercross: every column of the official sheets
            ins("offroad_results", [(y, cls, gp, doc.get("format"), sess, r.get("pos"), r.get("number"), r.get("rider"), r.get("nat"), r.get("bike"),
                                     r.get("team"), r.get("laps"), r.get("time"), r.get("gap"), r.get("status"), r.get("best_lap_s"), r.get("avg_speed"),
                                     r.get("pts")) for sess, lst in res.items() for r in lst])
            offroad_laps(ins, y, cls, gp, g)
        w = (g.get("SESSION_WEATHER_DATA") or {}).get(gp) or {}
        ins("session_weather", [(y, cls, gp, s) + weather(v) for s, v in w.items() if v])
        for key, sess in (("EVENT_LAPS_DATA", "race"), ("EVENT_SPR_LAPS_DATA", "sprint")):
            rows = []
            by_rider = (g.get(key) or {}).get(gp) or {}
            tow = slipstream(by_rider, trap.get(gp, 0), res.get(sess))
            for rider, laps in by_rider.items():
                for lp in laps:
                    rows.append((y, cls, gp, sess, rider, num(lp.get("lap")), lp.get("time"), lap_seconds(lp.get("time")),
                                 lp.get("t1"), lp.get("t2"), lp.get("t3"), lp.get("t4"), lp.get("speed"))
                                + tow_columns(tow, rider, lp))
            ins("race_laps", rows)
        charts = g.get("EVENT_LAP_CHARTS_DATA") or {}
        for key, sess in (("RAC", "race"), ("SPR", "sprint")):
            ch = (charts.get(key) or {}).get(gp) or {}
            ins("race_positions", [(y, cls, gp, sess, rider, i + 1, p, None)
                                   for rider, pos in (ch.get("riders") or {}).items() for i, p in enumerate(pos)])
        # WorldSBK (update_sbk_events.py): Race 1, Superpole Race, Race 2 with laps, positions and gap to the leader
        for sess, laps_by in ((g.get("EVENT_RACE_LAPS_DATA") or {}).get(gp) or {}).items():
            tow = slipstream(laps_by, trap.get("SBK_" + gp, trap.get(gp, 0)), res.get(sess))
            ins("race_laps", [(y, cls, gp, sess, rider, num(lp.get("lap")), lp.get("time"), lp.get("sec"),
                               lp.get("t1"), lp.get("t2"), lp.get("t3"), lp.get("t4"), lp.get("speed"))
                              + tow_columns(tow, rider, lp)
                              for rider, laps in laps_by.items() for lp in laps])
        for sess, ch in ((g.get("EVENT_RACE_CHART_DATA") or {}).get(gp) or {}).items():
            gaps = ch.get("gaps") or {}
            ins("race_positions", [(y, cls, gp, sess, rider, i + 1, p, (gaps.get(rider) or [])[i] if i < len(gaps.get(rider) or []) else None)
                                   for rider, pos in (ch.get("riders") or {}).items() for i, p in enumerate(pos)])
        practice = (g.get("EVENT_PRACTICE_STATS_DATA") or {}).get(gp) or {}
        for sess in ("FP1", "PR", "FP2", "FP3", "SP"):
            stints = (g.get(f"EVENT_{sess}_STINTS_DATA") or {}).get(gp) or {}
            rows = []
            for rider, d in stints.items():
                for i, run in enumerate(d.get("runs") or [], 1):
                    rows.append((y, cls, gp, sess.lower(), rider, d.get("number"), i, run.get("front"), run.get("rear"),
                                 run.get("lapsCount"), run.get("startLap"), run.get("endLap"), run.get("fastestSec") or None,
                                 run.get("stintType")))
            ins("practice_stints", rows)
            secs = (g.get(f"EVENT_{sess}_SECTORS_DATA") or {}).get(gp) or {}
            rows = []
            for rider, d in secs.items():
                for run in d.get("runs") or []:
                    for lp in run.get("laps") or []:
                        rows.append((y, cls, gp, sess.lower(), rider, run.get("run"), run.get("front"), run.get("rear"),
                                     num(lp.get("lap")), lp.get("time"), lp.get("sec"), lp.get("t1"), lp.get("t2"),
                                     lp.get("t3"), lp.get("t4"), 1 if lp.get("pit") else 0, lp.get("speed")))
            ins("practice_laps", rows)
            # Ideal lap and best sectors computed by build_round_files.js, the same shown on the page
            computed = {name_key(r.get("rider")): r for r in (practice.get(sess.lower()) or {}).get("riders") or [] if r.get("ideal")}
            # Computed per rider: best lap, ideal lap (sum of best sectors) and average of the 5 best laps
            rows = []
            for rider, d in secs.items():
                laps = [lp for run in d.get("runs") or [] for lp in run.get("laps") or []
                        if not lp.get("pit") and isinstance(lp.get("sec"), (int, float)) and 0 < lp["sec"] < 240]
                if not laps:
                    continue
                times = sorted(lp["sec"] for lp in laps)
                best_sec = [min((lp.get(k) for lp in laps if isinstance(lp.get(k), (int, float)) and lp.get(k) > 0), default=None)
                            for k in ("t1", "t2", "t3", "t4")]
                ideal = round(sum(best_sec), 3) if all(best_sec) else None
                if name_key(rider) in computed:
                    best_sec, ideal = computed[name_key(rider)]["sectors"], computed[name_key(rider)]["ideal"]
                b5 = round(sum(times[:5]) / len(times[:5]), 3)
                # Speed trap: max, min and average of the 5 highest readings (same as the page chart)
                # (first lap of each run = out-lap from the pits, left out)
                spd = sorted((lp.get("speed") for run in d.get("runs") or [] for lp in (run.get("laps") or [])[1:]
                              if isinstance(lp.get("speed"), (int, float)) and lp.get("speed") > 0), reverse=True)
                spd = [x for x in spd if x >= spd[0] * 0.85] if spd else spd  # slow laps out, as on the page
                sp = (spd[0], spd[-1], round(sum(spd[:5]) / len(spd[:5]), 1)) if spd else (None, None, None)
                rows.append((y, cls, gp, sess.lower(), rider, len(laps), round(times[0], 3), ideal, b5) + tuple(best_sec) + sp + (None,))
            ins("practice_rider_stats", rows)
        rows = []
        for sess, st in practice.items():
            k = st.get("kpi") or {}
            fast, idl, top, most = (k.get(x) or {} for x in ("fastest", "ideal", "topSpeed", "mostLaps"))
            rows.append((y, cls, gp, sess, fast.get("rider"), fast.get("sec"), k.get("margin"), k.get("second"), idl.get("rider"),
                         idl.get("sec"), top.get("rider"), top.get("kmh"), most.get("rider"), most.get("laps"),
                         k.get("within1s"), k.get("riders"), (k.get("best3") or {}).get("rider"), (k.get("best3") or {}).get("sec")))
        ins("practice_session_stats", rows)
        # Race / sprint statistics computed by build_round_files.js (the same numbers the event page shows)
        for sess, st in ((g.get("EVENT_STATS_DATA") or {}).get(gp) or {}).items():
            k = st.get("kpi") or {}
            fl, ts, mg = k.get("fastestLap") or {}, k.get("topSpeed") or {}, k.get("mostGained") or {}
            ins("race_session_stats", [(y, cls, gp, sess, k.get("winner"), k.get("laps"), k.get("margin"), fl.get("rider"),
                                        fl.get("sec"), fl.get("lap"), ts.get("rider"), ts.get("kmh"), mg.get("rider"),
                                        mg.get("gained"), k.get("starters"), k.get("finishers"), k.get("holeshot"),
                                        int(bool(k.get("officialHoleshot"))) if k.get("holeshot") else None,
                                        *((k.get("mostLed") or {}).get(x) for x in ("rider", "laps")),
                                        *((k.get("comeback") or {}).get(x) for x in ("rider", "places")))])
            ins("race_rider_stats", [(y, cls, gp, sess, r.get("rider"), r.get("number"), r.get("team"), r.get("manufacturer"),
                                      r.get("pos"), r.get("status"), r.get("laps"), r.get("pts"), r.get("grid"), r.get("gained"),
                                      r.get("lap1Pos"), r.get("lap1Gain"), r.get("bestLap"), r.get("bestLapNo"), r.get("topSpeed"),
                                      r.get("topSpeedLap"), r.get("avgPace"), r.get("paceStd"), r.get("cleanLaps"),
                                      r.get("ideal"), *four_sectors(r.get("sectors"), st.get("splitNames")),
                                      r.get("start"), r.get("comeback"), r.get("lapsLed"), r.get("bestPos"))
                                     for r in st.get("riders") or []])
            ins("race_manufacturer_stats", [(y, cls, gp, sess, m.get("manufacturer"), m.get("riders"), m.get("finishers"),
                                             m.get("bestPos"), m.get("points"), m.get("avgPace"), m.get("bestLap"), m.get("topSpeed"))
                                            for m in st.get("manufacturers") or []])
            ins("race_teammate_stats", [(y, cls, gp, sess, t.get("team"), t.get("manufacturer"), t.get("riderA"), t.get("riderB"),
                                         t.get("posA"), t.get("posB"), t.get("gridA"), t.get("gridB"), t.get("paceDelta"),
                                         t.get("bestLapDelta")) for t in st.get("teammates") or []])

    # Season statistics (build_season_stats.py) and AI commentary (rider NULL = whole championship)
    for path in sorted(glob.glob(os.path.join(DATA, "season_stats", "*", "*.json"))):
        d = load(path, {})
        y, cls = d.get("season"), d.get("category")
        gained = {g[0]: g for g in d.get("gained") or []}
        names = sorted(set(gained).union(*(d.get(k) or {} for k in ("wins", "podiums", "sprintWins", "poles", "zeros", "zerosSprint"))))
        ins("season_rider_stats", [(y, cls, n) + tuple(d[k].get(n, 0) for k in ("wins", "podiums", "sprintWins", "poles")) +
                                   tuple(sum(d[k].get(n, [])) for k in ("zeros", "zerosSprint")) +
                                   tuple((gained.get(n) or (n, None, None))[1:]) for n in names])
        ins("season_teammate_stats", [(y, cls, t["team"], *t["riders"], *t["quali"], *t["race"], *t["pts"], *(t.get("sprint") or (None, None)), t.get("gap")) for t in d.get("teammates") or []])
        ins("season_constructor_points", [(y, cls, i, c["name"], p) for c in d.get("constructors") or [] for i, p in enumerate(c["pts"], 1)])
        ins("season_team_points", [(y, cls, i, t["name"], p) for t in d.get("teams") or [] for i, p in enumerate(t["pts"], 1)])
    # Official Supercross Manufacturers Championship, rounds raced so far
    for path in sorted(glob.glob(os.path.join(DATA, "sx_manufacturers", "*.json"))):
        d = load(path, {})
        makes = d.get("manufacturers") or []
        done = max((i for m in makes for i, r in enumerate(m["rounds"], 1) if r["pts"]), default=0)
        for m in makes:
            run, rows = 0, []
            for i, r in enumerate(m["rounds"][:done], 1):
                run += r["pts"]
                b450, b250 = r.get("450") or {}, r.get("250") or {}
                rows.append((d.get("season"), i, d["rounds"][i - 1], m["name"], r["pts"], run,
                             b450.get("rider"), b450.get("pts"), b250.get("rider"), b250.get("pts")))
            ins("sx_manufacturer_points", rows)
    for path in sorted(glob.glob(os.path.join(DATA, "commentary", "*", "*.json"))):
        d = load(path, {})
        texts = [(None, d.get("general") or {})] + sorted((d.get("riders") or {}).items())
        ins("ai_commentary", [(d.get("season"), d.get("category"), n, e.get("round"), d.get("model"), e["text"]) for n, e in texts if e.get("text")])
    # AI commentary of each Grand Prix (session = race or sprint)
    for path in sorted(glob.glob(os.path.join(DATA, "commentary", "gp", "*", "*", "*.json"))):
        if os.path.basename(path) == "index.json":
            continue
        d = load(path, {})
        ins("ai_gp_commentary", [(d.get("season"), d.get("category"), d.get("gp"), sess, d.get("model"), e["text"])
                                 for sess, e in (d.get("sessions") or {}).items() if e.get("text")])

    # News and AI commentary in Italian, German and French (translate_texts.py)
    for path in sorted(glob.glob(os.path.join(DATA, "i18n", "*", "**", "*.json"), recursive=True)):
        lang, source = os.path.relpath(path, os.path.join(DATA, "i18n")).replace(os.sep, "/")[:-5].split("/", 1)
        ins("translations", [(lang, source, en, text) for en, text in load(path, {}).items()])

    # MotoGP tyres
    for path in sorted(glob.glob(os.path.join(DATA, "tyres", "motogp", "*.json"))):
        d = load(path, {})
        for gp, sessions in (d.get("rounds") or {}).items():
            makers = (d.get("makers") or {}).get(gp) or {}
            ins("motogp_tyre_runs", [(d["season"], gp, sess, rider, makers.get(rider), i, *run)
                                     for sess, riders in sessions.items() for rider, runs in riders.items()
                                     for i, run in enumerate(runs, 1)])

    # Forecasts, practice methods and habits
    for sid in FORECAST_SERIES:
        for path in sorted(glob.glob(os.path.join(DATA, "forecast", sid, "*", "*.json"))):
            d = load(path, {})
            for target, t in (d.get("targets") or {}).items():
                real = t.get("actual") or {}
                for st in t["stages"]:
                    ins(f"{sid}_forecast", [
                        (d["season"], d["gp"], d["round"], target, st["after"], r["rider"], r["pos"], *r.get("tyres", (None, None)),
                         *r.get("sure", (None, None)), r["gap"], r.get("pace"), r.get("grid"), r.get("bonus"), r.get("habit"), r["win"], r["podium"], r["top10"],
                         *((real.get(r["rider"]) or {}).get(k) for k in ("pos", "pace", "tyres"))) for r in st["riders"]])
                    e = st.get("error")
                    if e:
                        ins(f"{sid}_forecast_errors", [(d["season"], d["gp"], target, st["after"], *(e.get(k) for k in (
                            "places", "within3", "podium", "winner", "pace", "front", "rear")))])
        for path in sorted(glob.glob(os.path.join(DATA, "practice_methods", sid, "*.json"))):
            d = load(path, {})
            ins(f"{sid}_practice_methods", [(d["season"], kind, name, g["gps"], metric, *v)
                                            for kind, groups in (("manufacturer", d["makers"]), ("rider", d["riders"]))
                                            for name, g in groups.items() for metric, v in g["values"].items()])

        habits = os.path.join(DATA, "race_habits", sid)
        for path in sorted(glob.glob(os.path.join(habits, "2*.json"))):
            d = load(path, {})
            ins(f"{sid}_race_habits", [(d["season"], kind, name, g["races"], metric, *v)
                                       for kind, groups in (("manufacturer", d["makers"]), ("rider", d["riders"]))
                                       for name, g in groups.items() for metric, v in g["values"].items()])
            ins(f"{sid}_win_facts", [(d["season"], s, *(f[k] for k in ("races", "pole", "front_row", "grid_out", "lap1", "lap1_top3")))
                                     for s, f in d["facts"].items()])
        d = load(os.path.join(habits, "all.json"), {})
        ins(f"{sid}_habit_links", [(x["a"], x["b"], x["r"], x["alone"], x["riders"], int(x["sure"])) for x in d.get("links", [])])
        ins(f"{sid}_habit_repeat", [(m, *v) for m, v in (d.get("repeat") or {}).items() if v])
        ins(f"{sid}_circuit_races", [(gp, c["name"], c["races"], c["passing"], c["out"], c["drop"]) for gp, c in (d.get("circuits") or {}).items()])

    # Report card of the forecasts
    for path in sorted(glob.glob(os.path.join(DATA, "forecast_scores", "*", "*.json"))):
        d = load(path, {})
        y, s = d.get("season", 0), d.get("series")
        ins("forecast_scores", [(y, s, r["gp"], r["name"], r.get("date"), r["target"], r["after"], int(r["counts"]),
                                 *(r.get(k) for k in ("places", "within3", "winner", "podium", "pace", "front", "rear")),
                                 *((r.get("grid") or {}).get(k) for k in ("places", "winner", "podium"))) for r in d.get("races", [])])
        for target, t in (d.get("totals") or {}).items():
            grid = t.get("grid") or {}
            ins("forecast_score_totals", [(y, s, target, *(t.get(k) for k in ("races", "places", "within3", "winner", "podium", "pace", "front", "rear")),
                                           *(grid.get(k) for k in ("places", "better", "worse")))])
            if target != "all":
                ins("forecast_score_stages", [(y, s, target, *row) for row in t["stages"]])
        ins("forecast_score_chances", [(y, s, kind, *row) for kind, rows in (d.get("chances") or {}).items() for row in rows])
        ins("forecast_score_riders", [(y, s, r["name"], r["races"], r["better"], r["distance"]) for r in d.get("riders", [])])

    # MotoGP tests
    for path in sorted(glob.glob(os.path.join(DATA, "motogp_tests_sectors_*.json"))):
        y = num(re.search(r"(\d{4})", os.path.basename(path)).group(1))
        meta = load(os.path.join(DATA, f"motogp_tests_{y}.json"), {})
        for test, sessions in (load(path, {}) or {}).items():
            code = (meta.get(test) or {}).get("code")
            rows = []
            for sess, riders in sessions.items():
                for rider, d in riders.items():
                    for run in d.get("runs") or []:
                        for lp in run.get("laps") or []:
                            rows.append((y, test, code, sess, rider, run.get("run"), num(lp.get("l")), lp.get("sec"),
                                         lp.get("t1"), lp.get("t2"), lp.get("t3"), lp.get("t4"), lp.get("spd")))
            ins("test_laps", rows)
        stints = load(os.path.join(DATA, f"motogp_tests_stints_{y}.json"), {}) or {}
        for test, sessions in stints.items():
            code = (meta.get(test) or {}).get("code")
            rows = []
            for sess, riders in sessions.items():
                for rider, d in riders.items():
                    for i, run in enumerate(d.get("runs") or [], 1):
                        rows.append((y, test, code, sess, rider, d.get("number"), i, run.get("front"), run.get("rear"),
                                     run.get("lapsCount"), run.get("startLap"), run.get("endLap"), run.get("fastestSec") or None))
            ins("test_stints", rows)

    # WorldSBK race results
    for path in sorted(glob.glob(os.path.join(DATA, "sbk", "results_*.json"))):
        doc = load(path, {})
        y = doc.get("season")
        rows = []
        for code, rd in (doc.get("rounds") or {}).items():
            for race, rr in (rd.get("races") or {}).items():
                for r in rr.get("rows") or []:
                    rows.append((y, rd.get("round"), code, rd.get("name"), rd.get("date"), race, r.get("pos"), r.get("number"),
                                 r.get("rider"), r.get("nat"), r.get("team"), r.get("laps"), r.get("time_ms"), r.get("status"),
                                 r.get("best_lap_ms"), r.get("top_speed"), r.get("pts"), rr.get("air"), rr.get("track")))
        ins("sbk_race_results", rows)

    # Schedule (session times), news, site visits
    sch = load(os.path.join(DATA, "schedule.json"), {}) or {}
    ins("schedule_sessions", [(e["series"], e.get("name"), e.get("kind"), e.get("circuit"), e.get("country"),
                               s.get("code"), s.get("name"), s.get("start"), s.get("end"), s.get("status"))
                              for e in sch.get("events", []) for s in (e.get("sessions") or [])])
    news = (load(os.path.join(DATA, "news.json"), {}) or {}).get("items", [])
    ins("news", [(n.get("id"), n.get("pubDateISO"), n.get("category"), n.get("source"), n.get("title"), n.get("link")) for n in news])
    visits = (load(os.path.join(DATA, "analytics", "site_visits.json"), {}) or {}).get("daily")
    rows = []
    if isinstance(visits, dict):
        for day, v in visits.items():
            if isinstance(v, dict):
                rows += [(day, k, x) for k, x in v.items() if isinstance(x, (int, float))]
            elif isinstance(v, (int, float)):
                rows.append((day, "visits", v))
    elif isinstance(visits, list):
        for v in visits:
            if isinstance(v, dict):
                day = v.get("date") or v.get("day")
                rows += [(day, k, x) for k, x in v.items() if isinstance(x, (int, float))]
    ins("site_visits_daily", rows)

    # F1: the F1 pipeline (export_f1.py) already writes tidy tables as
    # exports/csv/f1_*.csv; each one becomes a table with the same name.
    for path in sorted(glob.glob(os.path.join(BASE, "exports", "csv", "f1_*.csv"))):
        table = re.sub(r"[^a-z0-9_]", "_", os.path.splitext(os.path.basename(path))[0].lower())
        with open(path, newline="", encoding="utf-8") as fh:
            reader = csv.reader(fh)
            header = next(reader, None)
            if not header:
                continue
            cols = [re.sub(r"[^a-z0-9_]", "_", h.strip().lower()) or f"c{i}" for i, h in enumerate(header)]
            db.execute(f"DROP TABLE IF EXISTS {table}")
            col_sql = ", ".join('"' + c + '"' for c in cols)
            db.execute(f"CREATE TABLE {table} ({col_sql})")

            def conv(v):
                try:
                    return int(v)
                except ValueError:
                    try:
                        return float(v)
                    except ValueError:
                        return v
            rows = [[conv(v) for v in r] + [None] * (len(cols) - len(r)) for r in reader if r]
            db.executemany(f"INSERT INTO {table} VALUES ({','.join('?' * len(cols))})",
                           [r[:len(cols)] for r in rows])

    ins("meta", [("season", str(SEASON)), ("updated", st.get("_updated", ""))])

    # Indexes for Grafana queries
    for sql in ("CREATE INDEX i_rp ON round_points(season, series, rider)",
                "CREATE INDEX i_sr ON session_results(season, series, gp, session)",
                "CREATE INDEX i_rl ON race_laps(season, series, gp, session, rider)",
                "CREATE INDEX i_pl ON practice_laps(season, series, gp, session, rider)",
                "CREATE INDEX i_sbk ON sbk_race_results(season, round, race)"):
        db.execute(sql)
    db.commit()
    db.execute("VACUUM")
    counts = {t: db.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
              for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    db.close()
    os.replace(tmp, OUT)
    print(f"✓ {os.path.relpath(OUT, BASE)} ({os.path.getsize(OUT) // 1024} KB)")
    for t, c in counts.items():
        print(f"   {t}: {c}")


if __name__ == "__main__":
    main()
