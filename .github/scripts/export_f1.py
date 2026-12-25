#!/usr/bin/env python3
"""
Overrevving - Formula 1 export for BI / Grafana (all seasons on disk).

Reads  data/f1/<year>_season.json and data/rounds/<year>/f1/<NN>.json
Writes (only when the content changes):
  exports/csv/f1_results.csv             race, sprint and qualifying classifications (official)
  exports/csv/f1_points_progression.csv  points per round and cumulative, drivers and constructors
  exports/csv/f1_sessions.csv            every session: classification, best lap, laps, top speed
  exports/csv/f1_laps.csv                every lap: time, sectors, speed traps, tyre, position, gap
  exports/csv/f1_stints.csv              tyre stints
  exports/csv/f1_pit_stops.csv           pit stops (race and sprint)
  exports/csv/f1_weather.csv             weather samples per session
and, from data/f1/stats/<year>/<NN>.json (build_f1_event_stats.py):
  exports/csv/f1_driver_stats.csv        race and sprint: average pace, consistency, stops, penalties after the finish
  exports/csv/f1_stint_stats.csv         pace and lap-time change of every stint
  exports/csv/f1_compound_stats.csv      the same by tyre compound
  exports/csv/f1_teammate_stats.csv      team-mates in qualifying and races
  exports/csv/f1_penalties.csv           penalties given during races and sprints
  exports/csv/f1_neutralisations.csv     laps under safety car, virtual safety car and red flag
  exports/csv/f1_pit_costs.csv           seconds and positions lost at every pit stop
  exports/csv/f1_pit_duels.csv           undercuts and overcuts that worked
and, from data/forecast/f1/ (build_f1_forecast.py) and data/race_habits/f1/ (build_f1_habits.py):
  exports/csv/f1_forecast.csv            forecast of every Sprint and race, stage by stage, with the result
  exports/csv/f1_forecast_errors.csv     how wrong each forecast was
  exports/csv/f1_race_habits.csv         habits of drivers and teams, season by season
  exports/csv/f1_habit_links.csv         pairs of habits that go together
  exports/csv/f1_habit_repeat.csv        how much each habit repeats from a season to the next
Times are in seconds; Datetime columns are ISO 8601 UTC (Grafana time field).
"""

import csv
import glob
import io
import json
import os
from datetime import datetime, timedelta

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CSV_DIR = os.path.join(BASE_DIR, "exports", "csv")
COMPOUNDS = {"SOFT": "Soft", "MEDIUM": "Medium", "HARD": "Hard", "INTERMEDIATE": "Intermediate", "WET": "Wet"}
SESSION_NAMES = {"FP1": "Practice 1", "FP2": "Practice 2", "FP3": "Practice 3", "SQ": "Sprint Qualifying",
                 "S": "Sprint", "Q": "Qualifying", "R": "Race"}


def read(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_csv(name, header, rows):
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(header)
    w.writerows(rows)
    text = buf.getvalue()
    path = os.path.join(CSV_DIR, name)
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                print(f"= {name} unchanged")
                return
    os.makedirs(CSV_DIR, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    print(f"✓ {name}: {len(rows)} rows")


def lap_seconds(t):
    if not t:
        return ""
    try:
        v = 0.0
        for p in str(t).split(":"):
            v = v * 60 + float(p)
        return round(v, 3)
    except ValueError:
        return ""


def blank(v):
    return "" if v is None else v


def export_stats():
    """Computed numbers of every session."""
    names = {k[0]: v for k, v in COMPOUNDS.items()}
    drivers, stints, tyres, mates, pens, neutral, costs, duels = [], [], [], [], [], [], [], []
    for path in sorted(glob.glob(os.path.join(BASE_DIR, "data", "f1", "stats", "*", "*.json"))):
        R = read(path)
        starts = {}
        rounds = os.path.join(BASE_DIR, "data", "rounds", str(R["season"]), "f1", os.path.basename(path))
        if os.path.exists(rounds):
            starts = {s["code"]: s.get("start", "") for s in read(rounds).get("sessions", [])}
        for code, s in R["sessions"].items():
            base = [R["season"], R["round"], R["name"], SESSION_NAMES.get(code, code), starts.get(code, "")]
            for d in s.get("drivers", []):
                drivers.append(base + [d["code"], d["name"], d["team"], blank(d["pos"]), d["status"], blank(d["grid"]), blank(d["gained"]), d["laps"],
                                       blank(d.get("pace")), blank(d.get("std")), d["cleanLaps"], d["stops"], blank(d.get("road")), d.get("added", 0)]
                               + [blank(v) for v in d["parts"]])
            for x in s.get("stints", []):
                stints.append(base + [x["code"], x["stint"], names[x["tyre"]], blank(x["age"]), blank(x["from"]), blank(x["to"]), x["laps"], x["pace"], blank(x["deg"])])
            for x in s.get("tyres", []):
                tyres.append(base + [names[x["tyre"]], x["drivers"], x["stints"], x["laps"], x["longest"], x["pace"], blank(x.get("delta")), blank(x["deg"])])
            for x in s.get("teammates", []):
                mates.append(base + [x["team"], x["a"], x["b"], blank(x["posA"]), blank(x["posB"]), blank(x.get("gap")), blank(x.get("pace"))])
            for x in s.get("penalties", []):
                pens.append(base + [x["code"], blank(x["lap"]), x["type"], x["reason"], int(x["served"])])
            for x in s.get("pits", []):
                costs.append(base + [x["code"], x["lap"], x["lane"], blank(x["still"]), names.get(x["tyre"], ""), int(x["neutral"]), blank(x["cost"]),
                                     blank(x["before"]), blank(x["after"])])
            for x in s.get("duels", []):
                duels.append(base + [x["type"], x["a"], x["b"], x["lapA"], x["lapB"], x["from"], x["to"], x["pos"]])
            for x in s.get("neutral", []):
                neutral.append(base + x)
    head = ["Season", "Round", "Event", "Session", "Session_Start"]
    write_csv("f1_driver_stats.csv", head + ["Driver_Code", "Driver_Name", "Team", "Position", "Status", "Grid", "Positions_Gained", "Laps", "Avg_Pace_s",
                                             "Consistency_s", "Clean_Laps", "Pit_Stops", "Position_On_Road", "Penalty_After_Finish_s",
                                             "Pace_First_Third_s", "Pace_Second_Third_s", "Pace_Last_Third_s"], drivers)
    write_csv("f1_stint_stats.csv", head + ["Driver_Code", "Stint", "Compound", "Tyre_Age_At_Start", "Lap_Start", "Lap_End", "Clean_Laps",
                                            "Avg_Pace_s", "Change_Per_Lap_s"], stints)
    write_csv("f1_compound_stats.csv", head + ["Compound", "Drivers", "Stints", "Clean_Laps", "Longest_Stint_Laps", "Avg_Pace_s",
                                               "Against_Own_Pace_s", "Change_Per_Lap_s"], tyres)
    write_csv("f1_teammate_stats.csv", head + ["Team", "Driver_A", "Driver_B", "Position_A", "Position_B", "Quali_Gap_s", "Race_Pace_Gap_s"], mates)
    write_csv("f1_penalties.csv", head + ["Driver_Code", "Lap", "Penalty", "Reason", "Served_Message"], pens)
    write_csv("f1_pit_costs.csv", head + ["Driver_Code", "Lap", "Pit_Lane_s", "Stationary_s", "Compound_Fitted", "Neutralised", "Time_Lost_s",
                                          "Position_Before", "Position_After"], costs)
    write_csv("f1_pit_duels.csv", head + ["Type", "Driver_Ahead", "Driver_Passed", "Lap_Ahead", "Lap_Passed", "Gap_Before_s", "Gap_After_s", "Position"], duels)
    write_csv("f1_neutralisations.csv", head + ["Type", "Lap_Start", "Lap_End"], neutral)


def export_forecast():
    rows, errors = [], []
    for path in sorted(glob.glob(os.path.join(BASE_DIR, "data", "forecast", "f1", "2*", "*.json"))):
        d = read(path)
        for code, t in d["targets"].items():
            real = t.get("actual")
            for st in t["stages"]:
                head = [d["season"], d["round"], SESSION_NAMES[code], SESSION_NAMES.get(st["after"], "Before the GP")]
                rows += [head + [r["code"], r["pos"], r["win"], r["podium"], r["top10"], r["form"], r["long"], r["lap"], r["grid"], (real or {}).get(r["code"])]
                         for r in st["drivers"]]
                e = st.get("error")
                if e:
                    errors.append(head + [e["places"], e["within3"], e["winner"], e["podium"], int(bool(t.get("wet")))])
    head = ["Season", "Round", "Race_Type", "After_Session"]
    write_csv("f1_forecast.csv", head + ["Driver_Code", "Position", "Win_Chance", "Podium_Chance", "Top10_Chance", "Form_Gap_Pct", "Long_Run_Gap_Pct",
                                         "Best_Lap_Gap_Pct", "Quali_Position", "Real_Position"], rows)
    write_csv("f1_forecast_errors.csv", head + ["Avg_Places", "Within_3", "Winner_Right", "Podium_Right", "Wet_Race"], errors)


def export_habits():
    folder, rows = os.path.join(BASE_DIR, "data", "race_habits", "f1"), []
    for path in sorted(glob.glob(os.path.join(folder, "2*.json"))):
        d = read(path)
        for kind, key in (("Driver", "riders"), ("Team", "makers")):
            rows += [[d["season"], kind, name, g["races"], m, *v] for name, g in d[key].items() for m, v in g["values"].items()]
    both = os.path.join(folder, "all.json")
    d = read(both) if os.path.exists(both) else {}
    write_csv("f1_race_habits.csv", ["Season", "Kind", "Name", "Races", "Metric", "Value", "Field_Value"], rows)
    write_csv("f1_habit_links.csv", ["Metric_A", "Metric_B", "Correlation", "Same_Pace_Correlation", "Drivers", "Solid"],
              [[x["a"], x["b"], x["r"], x["alone"], x["riders"], int(x["sure"])] for x in d.get("links", [])])
    write_csv("f1_habit_repeat.csv", ["Metric", "Year_To_Year_Correlation", "Pairs", "Without_Top_Driver"],
              [[m, *v] for m, v in (d.get("repeat") or {}).items() if v])


def main():
    seasons = []
    for path in sorted(glob.glob(os.path.join(BASE_DIR, "data", "f1", "*_season.json"))):
        try:
            seasons.append(read(path))
        except (OSError, ValueError) as e:
            print("skip", path, e)

    results, progression, sessions, laps, stints, pits, weather = [], [], [], [], [], [], []
    for S in seasons:
        year = S["season"]
        drivers = {d["id"]: d for d in S.get("drivers", [])}
        teams = {t["id"]: t for t in S.get("teams", [])}
        rounds = {r["round"]: r for r in S.get("rounds", [])}

        def dname(i):
            d = drivers.get(i, {})
            return f'{d.get("first", "")} {d.get("last", i)}'.strip()

        # --- official classifications
        for k in sorted(S.get("results", {}), key=int):
            r = rounds.get(int(k), {})
            entry = S["results"][k]
            for code in ("S", "R"):
                for row in entry.get(code, []):
                    pos, ptxt, did, tid, grid, nlaps, status, pts, ttxt, flr, flt = row
                    results.append([year, k, r.get("name", ""), r.get("sessions", {}).get(code, r.get("date", "")),
                                    SESSION_NAMES[code], pos, ptxt, drivers.get(did, {}).get("code", ""), dname(did),
                                    teams.get(tid, {}).get("name", tid), grid, nlaps, status, pts, ttxt,
                                    blank(flr), lap_seconds(flt), "", "", ""])
            for row in entry.get("Q", []):
                pos, did, tid, q1, q2, q3 = row
                results.append([year, k, r.get("name", ""), r.get("sessions", {}).get("Q", r.get("date", "")),
                                "Qualifying", pos, pos, drivers.get(did, {}).get("code", ""), dname(did),
                                teams.get(tid, {}).get("name", tid), "", "", "", "", "", "", "",
                                lap_seconds(q1), lap_seconds(q2), lap_seconds(q3)])

        # --- points progression (cumulative, position after each round)
        st = S.get("standings", {})
        n = st.get("rounds", 0)
        for kind, rows, key in (("Driver", st.get("drivers", []), "hist"), ("Constructor", st.get("teams", []), "hist")):
            cum = {x["id"]: 0 for x in rows}
            for i in range(n):
                for x in rows:
                    cum[x["id"]] += x[key][i] if i < len(x[key]) else 0
                order = sorted(rows, key=lambda x: -cum[x["id"]])
                rank = {x["id"]: p for p, x in enumerate(order, start=1)}
                r = rounds.get(i + 1, {})
                for x in rows:
                    if kind == "Driver":
                        name, code = dname(x["id"]), drivers.get(x["id"], {}).get("code", "")
                        team = teams.get(drivers.get(x["id"], {}).get("team"), {}).get("name", "")
                        spr, gp = x["spr"][i], x["gp"][i]
                    else:
                        name, code, team, spr, gp = teams.get(x["id"], {}).get("name", x["id"]), "", "", "", ""
                    progression.append([year, i + 1, r.get("name", ""), r.get("sessions", {}).get("R", r.get("date", "")),
                                        kind, name, code, team, x[key][i], spr, gp, round(cum[x["id"]], 1), rank[x["id"]]])

        # --- OpenF1 sessions
        for path in sorted(glob.glob(os.path.join(BASE_DIR, "data", "rounds", str(year), "f1", "*.json"))):
            R = read(path)
            for s in R.get("sessions", []):
                base = [year, R["round"], R["name"], s.get("name", ""), s.get("start", "")]
                drv = s.get("drivers", {})
                start = datetime.fromisoformat(s["start"].replace("Z", "+00:00")) if s.get("start") else None

                def info(num):
                    d = drv.get(str(num), {})
                    return [num, d.get("c", ""), d.get("n", ""), d.get("t", "")]

                def compound(num, lap_no):
                    for x in s.get("stints", {}).get(str(num), []):
                        if (x[1] or 0) <= lap_no <= (x[2] or 999):
                            return COMPOUNDS.get(x[3], x[3].title()), x[0], x[4]
                    return "", "", ""

                for res in s.get("result", []):
                    num = str(res["d"])
                    ls = [l for l in s.get("laps", {}).get(num, []) if l[1]]
                    best = min(ls, key=lambda l: l[1]) if ls else None
                    t = res.get("time")
                    q = t if isinstance(t, list) else []
                    top = max([l[5] for l in s.get("laps", {}).get(num, []) if l[5]] or [""])
                    sessions.append(base + info(num) + [
                        blank(res.get("p")), blank(res.get("laps")), "" if isinstance(t, list) else blank(t),
                        best[1] if best else "", best[0] if best else "", top, res.get("st", ""),
                        blank(q[0] if len(q) > 0 else None), blank(q[1] if len(q) > 1 else None), blank(q[2] if len(q) > 2 else None)])

                for num, rows in s.get("laps", {}).items():
                    for l in rows:
                        comp, stint, age0 = compound(num, l[0])
                        age = (age0 + l[0] - next((x[1] for x in s.get("stints", {}).get(num, []) if x[0] == stint), l[0])) \
                            if stint != "" and age0 is not None else ""
                        laps.append(base + info(num) + [l[0], blank(l[1]), blank(l[2]), blank(l[3]), blank(l[4]),
                                    blank(l[5]), blank(l[6]), blank(l[7]), l[8], comp, stint, age,
                                    blank(l[9] if len(l) > 9 else None), blank(l[10] if len(l) > 10 else None)])
                for num, rows in s.get("stints", {}).items():
                    for x in rows:
                        stints.append(base + info(num) + [x[0], blank(x[1]), blank(x[2]),
                                      (x[2] - x[1] + 1) if x[1] and x[2] else "", COMPOUNDS.get(x[3], x[3].title()), blank(x[4])])
                for num, rows in s.get("pits", {}).items():
                    for p in rows:
                        pits.append(base + info(num) + [blank(p[0]), blank(p[1]), blank(p[2])])
                for w in (s.get("weather") or {}).get("series", []):
                    ts = (start + timedelta(minutes=w[0])).strftime("%Y-%m-%dT%H:%M:%SZ") if start and w[0] is not None else ""
                    weather.append(base + [ts, blank(w[0]), blank(w[1]), blank(w[2]), w[3]])

    write_csv("f1_results.csv", ["Season", "Round", "Event", "Datetime", "Session", "Position", "Position_Text",
                                 "Driver_Code", "Driver_Name", "Team", "Grid", "Laps", "Status", "Points", "Time",
                                 "Fastest_Lap_Rank", "Fastest_Lap_s", "Q1_s", "Q2_s", "Q3_s"], results)
    write_csv("f1_points_progression.csv", ["Season", "Round", "Event", "Datetime", "Type", "Name", "Driver_Code", "Team",
                                            "Points_Earned", "Sprint_Points", "Race_Points", "Cumulative_Points",
                                            "Position_After_Round"], progression)
    head = ["Season", "Round", "Event", "Session", "Session_Start", "Driver_Number", "Driver_Code", "Driver_Name", "Team"]
    write_csv("f1_sessions.csv", head + ["Position", "Laps", "Duration_s", "Best_Lap_s", "Best_Lap_Number",
                                         "Top_Speed_kmh", "Status", "Q1_s", "Q2_s", "Q3_s"], sessions)
    write_csv("f1_laps.csv", head + ["Lap", "Lap_Time_s", "S1_s", "S2_s", "S3_s", "Speed_Trap_kmh", "I1_kmh", "I2_kmh",
                                     "Pit_Out_Lap", "Compound", "Stint", "Tyre_Age_Laps", "Position", "Gap_To_Leader_s"], laps)
    write_csv("f1_stints.csv", head + ["Stint", "Lap_Start", "Lap_End", "Laps", "Compound", "Tyre_Age_At_Start"], stints)
    write_csv("f1_pit_stops.csv", head + ["Lap", "Pit_Lane_s", "Stationary_s"], pits)
    write_csv("f1_weather.csv", ["Season", "Round", "Event", "Session", "Session_Start", "Datetime", "Minute",
                                 "Air_Temp_C", "Track_Temp_C", "Rain"], weather)
    export_stats()
    export_forecast()
    export_habits()


if __name__ == "__main__":
    main()
