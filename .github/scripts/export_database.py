#!/usr/bin/env python3
"""
Overrevving - Git-as-a-database & Multi-Championship Export Engine
Generates:
  - data/standings_latest.json
  - data/<category>/<year>.json
  - exports/csv/season_standings.csv
  - exports/csv/race_results_points.csv
  - exports/csv/calendar_events.csv
  - exports/motorsport_database_<year>.xlsx (if openpyxl available)
"""

import os
import sys
import json
import csv
from datetime import datetime

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DATA_DIR = os.path.join(BASE_DIR, "data")
EXPORTS_DIR = os.path.join(BASE_DIR, "exports")
CSV_DIR = os.path.join(EXPORTS_DIR, "csv")

CATEGORIES = ['motogp', 'moto2', 'moto3', 'sbk', 'f1', 'mxgp', 'mx2', 'sx450', 'sx250e', 'sx250w']

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io

# Season in progress and its calendars (data/season.json, data/calendars/<year>.json)
SEASON_YEAR = int(calendar_io.load_season()["year"])
SEASON_CAL = calendar_io.load_calendar(SEASON_YEAR)
CALENDARS = SEASON_CAL.get("series", {})


def live_season(cat, record):
    """Season of a championship in standings_latest.json: each one changes year at
    its own first race; Supercross has the season of the standings page (sx_season)."""
    if cat.startswith("sx"):
        return int(record.get("sx_season") or SEASON_YEAR)
    return calendar_io.series_season(cat)


def read_season_file(cat, year):
    try:
        with open(os.path.join(DATA_DIR, cat, f"{year}.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def main():
    os.makedirs(CSV_DIR, exist_ok=True)
    for cat in CATEGORIES:
        os.makedirs(os.path.join(DATA_DIR, cat), exist_ok=True)

    # 1. Load latest data from data/standings_latest.json
    standings_file = os.path.join(DATA_DIR, "standings_latest.json")
    if not os.path.exists(standings_file):
        print(f"Error: {standings_file} not found")
        sys.exit(1)

    with open(standings_file, "r", encoding="utf-8") as f:
        record = json.load(f)

    # 2. Write category-specific JSON files
    for cat in CATEGORIES:
        year = live_season(cat, record)
        cat_file = os.path.join(DATA_DIR, cat, f"{year}.json")
        if not record.get(cat) and read_season_file(cat, year).get("riders"):
            continue  # never replace saved standings with nothing
        cat_payload = {
            "season": year,
            "category": cat,
            "lastUpdated": record.get("_updated", ""),
            "calendar": CALENDARS.get(cat, []) if year == SEASON_YEAR else calendar_io.load_calendar(year).get("series", {}).get(cat, []),
            "riders": record.get(cat, []),
            "constructors": record.get(f"{cat}_constructors", []),
            "teams": record.get(f"{cat}_teams", [])
        }
        with open(cat_file, "w", encoding="utf-8") as out:
            json.dump(cat_payload, out, indent=2, ensure_ascii=False)
        print(f"Updated {cat_file}")

    # 3. Export CSV: season_standings.csv
    standings_csv_path = os.path.join(CSV_DIR, "season_standings.csv")
    with open(standings_csv_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["Season", "Category", "Rank", "Rider_Name", "Total_Points", "Gap_To_Leader", "Sprint_Points", "Main_Race_Points"])
        for cat in CATEGORIES:
            year = live_season(cat, record)
            tables = [(year, record.get(cat, []))]
            if year > SEASON_YEAR:  # new season already started: keep the final standings too
                tables.append((SEASON_YEAR, read_season_file(cat, SEASON_YEAR).get("riders") or []))
            for season, riders in tables:
                leader_pts = riders[0].get("pts", 0) if riders else 0
                for rank, r in enumerate(riders, start=1):
                    pts = r.get("pts", 0)
                    gap = 0 if rank == 1 else (leader_pts - pts)
                    spr = r.get("sprint_pts", "")
                    long_pts = r.get("long_pts", "")
                    writer.writerow([season, cat.upper(), rank, r.get("name", ""), pts, gap, spr, long_pts])
    print(f"Wrote {standings_csv_path}")

    # 4. Export CSV: calendar_events.csv
    cal_csv_path = os.path.join(CSV_DIR, "calendar_events.csv")
    with open(cal_csv_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["Season", "Category", "Round_Number", "Event_Name", "Date", "Weather"])
        for cat, events in CALENDARS.items():
            for ev in events:
                writer.writerow([SEASON_YEAR, cat.upper(), ev["round"], ev["name"], ev.get("date", ""), ev.get("weather", "")])
        for cat in CATEGORIES:  # championships in another season than MotoGP
            year = calendar_io.series_season(cat)
            if year != SEASON_YEAR and not cat.startswith("sx"):
                for ev in calendar_io.load_calendar(year).get("series", {}).get(cat, []):
                    writer.writerow([year, cat.upper(), ev["round"], ev["name"], ev.get("date", ""), ev.get("weather", "")])
    print(f"Wrote {cal_csv_path}")

    # 5. Export CSV: race_results_points.csv (Tidy Data for Tableau/Grafana)
    granular_csv_path = os.path.join(CSV_DIR, "race_results_points.csv")
    with open(granular_csv_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow([
            "Season", "Category", "Round_Number", "Event_Name", "Date", "Rider_Name",
            "Sprint_Points", "Main_Race_Points", "Points_Earned", "Cumulative_Points",
            "Gap_To_Leader", "Is_Zero_Points", "Weather"
        ])
        for cat in ["motogp", "moto2", "moto3"]:
            riders = record.get(cat, [])
            cal = CALENDARS.get(cat, [])
            if riders and len(riders) > 0 and riders[0].get("history"):
                num_rounds = len(riders[0]["history"])
                for round_idx in range(num_rounds):
                    round_num = round_idx + 1
                    ev_name = cal[round_idx]["name"] if round_idx < len(cal) else f"Round {round_num}"
                    ev_date = cal[round_idx].get("date", "") if round_idx < len(cal) else ""
                    ev_weather = cal[round_idx].get("weather", "") if round_idx < len(cal) else ""

                    # Calculate leader cumulative points for this round
                    round_cum_scores = [sum(r.get("history", [])[:round_idx + 1]) for r in riders]
                    leader_cum = max(round_cum_scores) if round_cum_scores else 0

                    for r in riders:
                        history = r.get("history", [])
                        spr_history = r.get("sprint_history", [])
                        long_history = r.get("long_history", [])

                        pts_earned = history[round_idx] if round_idx < len(history) else 0
                        spr_pts = spr_history[round_idx] if round_idx < len(spr_history) else 0
                        long_pts = long_history[round_idx] if round_idx < len(long_history) else (pts_earned - spr_pts)

                        cum_pts = sum(history[:round_idx + 1])
                        gap = leader_cum - cum_pts

                        writer.writerow([
                            SEASON_YEAR, cat.upper(), round_num, ev_name, ev_date, r.get("name", ""),
                            spr_pts, long_pts, pts_earned, cum_pts,
                            0 if gap == 0 else -gap,
                            1 if pts_earned == 0 else 0,
                            ev_weather
                        ])
    print(f"Wrote {granular_csv_path}")

    # 5b. Export CSV: motogp_fp1_stints.csv (FP1 Stints & Tyres Tidy Data for Grafana)
    fp1_json_path = os.path.join(DATA_DIR, "motogp_fp1_stints.json")
    fp1_csv_path = os.path.join(CSV_DIR, "motogp_fp1_stints.csv")
    if os.path.exists(fp1_json_path):
        with open(fp1_json_path, "r", encoding="utf-8") as f:
            fp1_data = json.load(f)

        # GP short code -> round number, name and race date, from the season calendar
        cal_map = {}
        moto_cal = CALENDARS.get("motogp", [])
        for idx, gp in enumerate(SEASON_CAL.get("motogp_rounds", [])):
            ev = moto_cal[idx] if idx < len(moto_cal) else {}
            cal_map[gp["short"]] = {'round': idx + 1, 'name': ev.get("name", gp.get("name", gp["short"])), 'date': ev.get("date", "")}
        compound_names = {'S': 'Soft', 'M': 'Medium', 'H': 'Hard'}

        sorted_rounds = sorted(fp1_data.keys(), key=lambda r: cal_map.get(r, {}).get('round', 99))
        with open(fp1_csv_path, "w", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            writer.writerow([
                "Season", "Category", "Round_Number", "Round_Short", "Event_Name", "Date",
                "Rider_Name", "Rider_Code", "Rider_Number", "Run_Number",
                "Front_Tyre", "Rear_Tyre", "Front_Compound", "Rear_Compound",
                "Laps_Count", "Start_Lap", "End_Lap",
                "Fastest_Lap_Time", "Fastest_Lap_Seconds", "Is_Session_Best_Stint", "Total_Session_Laps"
            ])
            for rnd_short in sorted_rounds:
                rnd_info = cal_map.get(rnd_short, {'round': 0, 'name': rnd_short, 'date': ''})
                riders_map = fp1_data[rnd_short]
                all_fastest = [
                    run.get('fastestSec', 0)
                    for r_info in riders_map.values()
                    for run in r_info.get('runs', [])
                    if run.get('fastestSec', 0) > 0
                ]
                session_best = min(all_fastest) if all_fastest else 0

                for r_name, r_info in sorted(riders_map.items()):
                    code = r_info.get('code', '')
                    num = r_info.get('number', '')
                    total_laps = r_info.get('totalLaps', 0)
                    runs = [r for r in r_info.get('runs', []) if r.get('lapsCount', 0) > 0]
                    for run_idx, run in enumerate(runs, start=1):
                        f_tyre = run.get('front', 'M')
                        r_tyre = run.get('rear', 'M')
                        laps = run.get('lapsCount', 0)
                        s_lap = run.get('startLap', 0)
                        e_lap = run.get('endLap', 0)
                        fastest_str = run.get('fastest', '-')
                        fastest_sec = run.get('fastestSec', 0)
                        is_best = 1 if (fastest_sec > 0 and fastest_sec == session_best) else 0

                        writer.writerow([
                            SEASON_YEAR, "MOTOGP", rnd_info['round'], rnd_short, rnd_info['name'], rnd_info['date'],
                            r_name, code, num, run_idx,
                            f_tyre, r_tyre, compound_names.get(f_tyre, f_tyre), compound_names.get(r_tyre, r_tyre),
                            laps, s_lap, e_lap,
                            fastest_str, fastest_sec, is_best, total_laps
                        ])
        print(f"Wrote {fp1_csv_path}")

    # 6. Try generating Excel (.xlsx) if openpyxl is installed
    try:
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment

        wb = openpyxl.Workbook()
        wb.remove(wb.active) # remove default sheet

        def add_csv_sheet(csv_path, sheet_title, header_fill_color):
            if not os.path.exists(csv_path):
                return
            ws = wb.create_sheet(title=sheet_title)
            with open(csv_path, "r", encoding="utf-8") as f:
                reader = csv.reader(f)
                for row_idx, row in enumerate(reader, start=1):
                    for col_idx, val in enumerate(row, start=1):
                        cell = ws.cell(row=row_idx, column=col_idx)
                        if row_idx == 1:
                            cell.value = val
                            cell.font = Font(name="Segoe UI", size=10, bold=True, color="FFFFFF")
                            cell.fill = PatternFill(start_color=header_fill_color, end_color=header_fill_color, fill_type="solid")
                        else:
                            try:
                                if "." in val:
                                    cell.value = float(val)
                                else:
                                    cell.value = int(val)
                            except ValueError:
                                cell.value = val
                            cell.font = Font(name="Segoe UI", size=9.5)
                            if row_idx % 2 == 0:
                                cell.fill = PatternFill(start_color="F4F4F6", end_color="F4F4F6", fill_type="solid")

        add_csv_sheet(standings_csv_path, "Season_Standings", "C0392B")
        add_csv_sheet(granular_csv_path, "Race_Results_Granular", "2980B9")
        add_csv_sheet(cal_csv_path, f"Calendars_{SEASON_YEAR}", "27AE60")
        if os.path.exists(fp1_csv_path):
            add_csv_sheet(fp1_csv_path, "FP1_Stints_Analysis", "E67E22")
        # Statistiche visite del sito (scritte da snapshot_analytics.py)
        add_csv_sheet(os.path.join(CSV_DIR, "site_visits_daily.csv"), "Site_Visits_Daily", "3B82F6")
        add_csv_sheet(os.path.join(CSV_DIR, "site_breakdowns.csv"), "Site_Breakdowns", "10B981")
        add_csv_sheet(os.path.join(CSV_DIR, "site_news_clicks.csv"), "Site_News_Clicks", "F59E0B")

        xlsx_out = os.path.join(EXPORTS_DIR, f"motorsport_database_{SEASON_YEAR}.xlsx")
        xlsx_tmp = xlsx_out + ".tmp"
        wb.save(xlsx_tmp)
        if same_xlsx_content(xlsx_tmp, xlsx_out):
            os.remove(xlsx_tmp)
            print(f"{xlsx_out} unchanged (same data), left as is")
        else:
            os.replace(xlsx_tmp, xlsx_out)
            print(f"Generated {xlsx_out} via openpyxl")
    except ImportError:
        print("openpyxl not installed in Python environment, skipped .xlsx generation (handled locally via PowerShell).")

def same_xlsx_content(new_path, old_path):
    """True if two .xlsx files hold the same data.

    openpyxl stamps the save time in docProps/core.xml and in the zip entries,
    so the bytes always differ: compare every part except that one instead.
    """
    import zipfile
    if not os.path.exists(old_path):
        return False
    try:
        with zipfile.ZipFile(new_path) as a, zipfile.ZipFile(old_path) as b:
            names = sorted(n for n in a.namelist() if n != "docProps/core.xml")
            if names != sorted(n for n in b.namelist() if n != "docProps/core.xml"):
                return False
            return all(a.read(n) == b.read(n) for n in names)
    except zipfile.BadZipFile:
        return False


if __name__ == "__main__":
    main()
