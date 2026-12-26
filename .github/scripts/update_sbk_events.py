#!/usr/bin/env python3
"""
WorldSBK event pages: every session of every round, lap by lap.

Sources (both free, no key):
  api.wsbk.pulselive.com    rounds, sessions and the classification of each
                            session (riders, teams, laps, best lap, top speed)
  resources.worldsbk.com    the official "Chronological Analysis" PDF of each
                            session: every lap of every rider with the four
                            sector times, the speed trap and the crossing time
                            (files/results/<year>/<ROUND>/SBK/<session>/LAP/
                            ChronologicalAnalysis.pdf or Analysis.pdf, session =
                            L1A, L2A, L3A, Q1A, W1A, 001, 002, 003)
                            CLA/Results.pdf = weather of the session

    python3 .github/scripts/update_sbk_events.py            season in progress
    python3 .github/scripts/update_sbk_events.py 2025 2024  past seasons

For every round it writes data/rounds/<year>/sbk/<ROUND>.json (read by
event_sbk.html through js/event_round_data.js) and data/rounds/<year>/sbk/
index.json. A round already stored as complete (every session finished and
read, same SBK_EVENTS_VERSION) is not downloaded again, so the run every few
minutes during a race weekend only reads what is new.

Practice runs (stints) are split at the pit stops and classified as race pace,
time attack or other by js/stint_classifier.js (the same code as the MotoGP
pages), through node.
"""
import glob
import io
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pypdf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
from build_season_stats import make_of  # noqa: E402
from update_series import (  # noqa: E402
    SBK_API, RACE_POINTS, SPRINT_POINTS, http, included_map, rel_id, title_name, sbk_clock, ms_to_time,
)

BASE_DIR = calendar_io.BASE_DIR
ROOT_DIR = os.path.join(BASE_DIR, "data", "rounds")
PDF_BASE = "https://resources.worldsbk.com/files/results"
# Bump when the way rounds are read changes: complete rounds are read again once.
SBK_EVENTS_VERSION = 1

# API short_name -> key used in the files and on the page, in weekend order.
SESSIONS = [
    ("FP1", "fp1"), ("FP2", "fp2"), ("FP3", "fp3"), ("SP", "sp"),
    ("RC1", "race1"), ("WUP", "wup"), ("SPRC", "spr"), ("RC2", "race2"),
]
PRACTICE = {"fp1": "FP1", "fp2": "FP2", "fp3": "FP3", "sp": "SP"}
RACES = {"race1": RACE_POINTS, "spr": SPRINT_POINTS, "race2": RACE_POINTS}
NO_TIME_MS = 600 * 60000  # the API gives 10000'39.999 to riders without a time
UA = {"User-Agent": "Mozilla/5.0 (compatible; overrevving-updater/1.0; +https://overrevving.it)"}


def get_bytes(url):
    import urllib.request
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


# ---- Chronological Analysis PDF -------------------------------------------
# A rider block starts with "11 N. BULEGA (1'37.573)1°" (or "RET"), then one
# line per lap. pypdf gives the cells of a lap line in this order:
#   lap  seg3  seg4  lap-time  seg1  seg2  [marks]  km/h  local-time
# Seg1 is missing on the first lap of a race (standing start). A lap without
# lap time (out-lap of the 2024 format, lap cut short by a crash) is kept only
# to count laps. Marks: P = pit lane (in-lap, or out-lap with the time in the
# box), C = lap time cancelled (track limits).
SPEED = re.compile(r"^\d{2,3},\d$")
LOCAL = re.compile(r"^\d{1,2}:\d\d'\d\d\.\d{3}$")
NUM = re.compile(r"^(\d+')?\d{1,2}\.\d{3}$")
MARK = re.compile(r"^[A-Z]{1,3}$")
HEAD = re.compile(r"^(\d{1,3})\s+([^\d()°]*[A-Z][^\d()°]*?)\s*(?:\(([^)]*)\))?\s*(\d{1,2}°|RET|DNS|DNF|NC|DSQ|EXC|DNQ|NQ)?$")
LENGTH = re.compile(r"(\d)[.,](\d{3}) m\b")


def tsec(s):
    if "'" in s:
        m, r = s.split("'")
        return int(m) * 60 + float(r)
    return float(s)


def clock_sec(s):
    h, rest = s.split(":")
    m, sec = rest.split("'")
    return int(h) * 3600 + int(m) * 60 + float(sec)


def fmt_lap(sec):
    m = int(sec // 60)
    return f"{m}'{sec - m * 60:06.3f}"


def parse_chrono(data):
    reader = pypdf.PdfReader(io.BytesIO(data))
    riders, cur, length_km = [], None, None
    for page in reader.pages:
        for line in page.extract_text().splitlines():
            ls = line.strip()
            if not ls:
                continue
            if length_km is None:
                m = LENGTH.search(ls)
                if m:
                    length_km = float(f"{m.group(1)}.{m.group(2)}")
            toks = ls.split()
            if toks[0].isdigit() and len(toks) > 1 and (NUM.match(toks[1]) or SPEED.match(toks[1])):
                if cur is None:
                    continue
                rest = toks[1:]
                speed = next((float(t.replace(",", ".")) for t in rest if SPEED.match(t)), None)
                local = next((t for t in rest if LOCAL.match(t)), None)
                marks = "".join(t for t in rest if MARK.match(t))
                nums = [t for t in rest if NUM.match(t)]
                lap = {"lap": int(toks[0])}
                if local and len(nums) in (4, 5):
                    if len(nums) == 5:
                        s3, s4, lt, s1, s2 = nums
                    else:
                        s3, s4, lt, s2 = nums
                        s1 = None
                    sec = tsec(lt)
                    seg = [tsec(x) if x else None for x in (s1, s2, s3, s4)]
                    if seg[0] is None:
                        seg[0] = round(sec - sum(seg[1:]), 3)
                    lap.update({"time": fmt_lap(sec), "sec": round(sec, 3),
                                "t1": seg[0], "t2": seg[1], "t3": seg[2], "t4": seg[3]})
                    lap["at"] = local
                if speed:
                    lap["speed"] = speed
                if "P" in marks:
                    lap["pit"] = True
                if "C" in marks:
                    lap["cancelled"] = True
                cur["laps"].append(lap)
                continue
            m = HEAD.match(ls)
            if m and "Lap" not in ls and "/" not in ls and ("(" in ls or m.group(4)):
                cur = {"number": int(m.group(1)), "short": m.group(2).strip(), "laps": []}
                riders.append(cur)
    return riders, length_km


# ---- Practice runs ----------------------------------------------------------
def split_runs(laps):
    """Runs of a practice session: a new run starts after a pit stop (an in-lap
    marked P followed by an out-lap marked P, the time in the box falls in one of
    them) and at the first lap. Returns lists of laps; the in-lap keeps pit=True."""
    runs, prev_pit = [], False
    for lap in laps:
        if not runs or (prev_pit and lap.get("pit")):
            runs.append([])
        runs[-1].append(lap)
        prev_pit = bool(lap.get("pit"))
    # In-lap = last P lap of a run that is not its first lap; the out-lap (first
    # lap of a run) is left out of the timed laps by the charts anyway.
    for run in runs:
        for i, lap in enumerate(run):
            if lap.get("pit") and i == 0:
                lap.pop("pit", None)
                lap["out"] = True
    return runs


def rider_code(name, number):
    parts = (name or "").split()
    ini = (parts[0][:1] + parts[-1][:1]).upper() if len(parts) >= 2 else (name or "X")[:2].upper()
    return f"{ini}{number}"


def practice_data(laps_by_rider, results):
    """EVENT_<S>_STINTS_DATA and EVENT_<S>_SECTORS_DATA entries (same shape as the
    MotoGP/Moto2/Moto3 pages, read by js/fp1_analysis.js)."""
    stints, sectors = {}, {}
    order = {r["rider"]: i for i, r in enumerate(results)}
    for name in sorted(laps_by_rider, key=lambda n: order.get(n, 99)):
        rd = laps_by_rider[name]
        runs = split_runs(rd["laps"])
        st_runs, se_runs = [], []
        for i, run in enumerate(runs):
            timed = [l for l in run if l.get("sec")]
            valid = [l for l in timed if not l.get("pit") and not l.get("out") and not l.get("cancelled")]
            best = min(valid, key=lambda l: l["sec"]) if valid else None
            flying = sorted(l["sec"] for l in valid if best and l["sec"] <= best["sec"] * 1.15 and l["sec"] < 240)
            st_runs.append({
                "front": "", "rear": "", "lapsCount": len(run),
                "startLap": run[0]["lap"], "endLap": run[-1]["lap"],
                "fastest": best["time"] if best else "", "fastestSec": best["sec"] if best else None,
                "flying": flying,
            })
            se_runs.append({"run": i + 1, "front": "", "rear": "", "laps": [
                {k: v for k, v in {
                    "lap": l["lap"], "time": l.get("time"), "sec": l.get("sec"),
                    "t1": l.get("t1"), "t2": l.get("t2"), "t3": l.get("t3"), "t4": l.get("t4"),
                    "speed": l.get("speed"), "pit": bool(l.get("pit") or l.get("out")),
                    "cancelled": l.get("cancelled"),
                }.items() if v is not None and v is not False or k == "pit"}
                for l in run if l.get("sec")]})
        stints[name] = {"number": str(rd["number"]), "code": rider_code(name, rd["number"]),
                        "totalLaps": len(rd["laps"]), "runs": st_runs}
        sectors[name] = {"number": str(rd["number"]), "name": name, "runs": se_runs}
    return stints, sectors


# ---- Races ------------------------------------------------------------------
def race_data(laps_by_rider, results):
    """Lap by lap of a race: laps (time, sectors, speed), position and gap to the
    leader at the end of every lap, from the crossing times of the PDF."""
    laps_out, crossings = {}, {}
    for name, rd in laps_by_rider.items():
        rows = []
        for l in rd["laps"]:
            if not l.get("sec"):
                continue
            row = {k: l[k] for k in ("lap", "time", "sec", "t1", "t2", "t3", "t4") if k in l}
            if l.get("speed"):
                row["speed"] = l["speed"]
            if l.get("pit"):
                row["pit"] = True
            if l.get("cancelled"):
                row["cancelled"] = True
            rows.append(row)
            if l.get("at"):
                crossings.setdefault(l["lap"], []).append((clock_sec(l["at"]), name))
        laps_out[name] = rows
    total = max(crossings) if crossings else 0
    positions = {n: [] for n in laps_out}
    gaps = {n: [] for n in laps_out}
    for lap in range(1, total + 1):
        rows = sorted(crossings.get(lap, []))
        if not rows:
            continue
        lead = rows[0][0]
        seen = set()
        for pos, (t, name) in enumerate(rows, 1):
            positions[name].append(pos)
            gaps[name].append(round(t - lead, 3))
            seen.add(name)
    return laps_out, {"totalLaps": total, "riders": positions, "gaps": gaps}


def fix_race_times(results, laps):
    """Race stopped and restarted: the total times of the API do not match the order of arrival (2026 FRA
    Race 2: the third 1.3 s "ahead" of the winner). The laps of the PDF give the times of the official
    classification. True if the times were replaced."""
    total = {n: round(sum(l["sec"] for l in ls) * 1000) for n, ls in laps.items() if ls}
    win = next((r for r in results if r.get("pos") == 1), None)
    if not win or not win.get("time_ms") or len(laps.get(win["rider"], [])) != win.get("laps"):
        return False
    if abs(total[win["rider"]] - win["time_ms"]) <= 1000:
        return False
    for r in results:
        r["time_ms"] = total.get(r["rider"])
        r["time"] = ms_to_time(r["time_ms"]) if r is win else None
    return True


# ---- API --------------------------------------------------------------------
def session_results(year, code, sid, key, laps_total):
    doc = http(f"{SBK_API}/wsbk-results/v1/seasons/{year}/categories/SBK/rounds/{code}/sessions/{sid}/results")
    inc = included_map(doc)
    rows = []
    table = RACES.get(key)
    factor = 1
    if table:
        win_laps = next((d.get("attributes", {}).get("laps") for d in doc.get("data", [])
                         if d.get("attributes", {}).get("position") == 1), None)
        if win_laps and laps_total and win_laps < laps_total:
            factor = 0 if win_laps < 3 else (0.5 if win_laps * 3 < laps_total * 2 else 1)
    for it in doc.get("data", []):
        at = it.get("attributes", {})
        rider = inc.get(("rider", rel_id(it, "rider"))) or {}
        team = inc.get(("team", rel_id(it, "team"))) or {}
        pos = at.get("position")
        classified = at.get("status") == "Classified"
        row = {
            "pos": pos if classified else None,
            "number": at.get("number"),
            "rider": title_name(rider.get("name"), rider.get("surname")),
            "nat": rider.get("country_iso"),
            "team": team.get("name"),
            "manufacturer": make_of("sbk", {}, team.get("name")),
            "laps": at.get("laps"),
            "status": at.get("status"),
            "top_speed": at.get("speed"),
        }
        ms = sbk_clock(at.get("time"))
        if table:
            row["time_ms"] = ms
            row["time"] = ms_to_time(ms) if pos == 1 else None
            fl = sbk_clock(at.get("fastest_lap_time"))
            row["best_lap"] = fmt_lap(fl / 1000) if fl else None
            pts = table[pos - 1] * factor if (classified and pos and pos <= len(table)) else 0
            row["pts"] = int(pts) if pts == int(pts) else pts
        else:
            row["time"] = fmt_lap(ms / 1000) if ms else None
            row["time_ms"] = ms
        rows.append(row)
    rows.sort(key=lambda r: (r["pos"] is None, r["pos"] or 0))
    return rows


def add_weather(year, code, g):
    """Weather of the sessions held, from the AIR and TRACK boxes of their results PDF, written like MotoGP
    ("Dry | Air: 23°C | Track: 40°C") plus the humidity. Empty text = the PDF has none: not asked again."""
    weather, changed = g["SESSION_WEATHER_DATA"].setdefault(code, {}), False
    for key, info in g["SESSION_INFO_DATA"][code].items():
        if key in weather or not info.get("sid") or not g["STATIC_EVENT_DATA"][code].get(key):
            continue
        try:
            pdf = pypdf.PdfReader(io.BytesIO(get_bytes(f"{PDF_BASE}/{year}/{code}/SBK/{info['sid']}/CLA/Results.pdf")))
            text = "\n".join(page.extract_text() for page in pdf.pages)
        except Exception as e:  # noqa: BLE001
            print(f"SBK {year} {code} {key}: meteo non letto ({e})")
            continue
        # The cells come in a different order in races and practice, but air before track; now and then all backwards
        box = re.search(r"AIR\s+Humidity:.{0,160}", text, re.S)
        back = None if box else re.search(r".{0,80}Humidity:\s*AIR", text, re.S)
        box = (box or back).group(0) if box or back else ""
        temps = re.findall(r"(-?\d+)\s*°C", box)[::-1 if back else 1]
        humidity = re.findall(r"(\d+)\s*%", box)[::-1 if back else 1]
        state = re.search(r"\b(Dry|Wet|Damp|Mixed)\b", box, re.I)
        if len(temps) < 2 or not state:
            if info.get("status") == "FINISHED":
                weather[key] = ""
                changed = True
            continue
        weather[key] = f"{state.group(1).capitalize()} | Air: {temps[0]}°C | Track: {temps[1]}°C" + (f" | Humidity: {humidity[0]}%" if humidity else "")
        changed = True
    return changed


def pick_sessions(sessions):
    """SBK sessions of the round by key; a race stopped and restarted has two
    sessions with the same short name ("003", restart "103"): the restart counts."""
    out = {}
    for short, key in SESSIONS:
        same = sorted((s for s in sessions if rel_id(s, "category") == "SBK"
                       and (s["attributes"].get("short_name") or "").strip() == short),
                      key=lambda s: str(s["attributes"].get("source_id") or ""))
        if same:
            out[key] = same[-1]["attributes"]
    return out


def local_start(sa):
    # "2026-10-16T10:35:00+00:00" (circuit time written as UTC by the API)
    v = sa.get("start_date_circuit") or ""
    return v[:16]


def build_round(year, rnd, old):
    a = rnd["attributes"]
    code = a.get("source_id")
    sessions = pick_sessions(http(f"{SBK_API}/wsbk-events/v1/seasons/{year}/rounds/{code}/sessions").get("data", []))
    g = old.get("globals") if old else None
    done = set((old or {}).get("sessionsRead", [])) if old and old.get("version") == SBK_EVENTS_VERSION else set()
    # Read during the weekend and now final: every session once more (penalties, corrected results).
    if old and old.get("roundStatus") != "FINISHED" and a.get("status") == "FINISHED":
        done = set()
    if not g or old.get("version") != SBK_EVENTS_VERSION:
        g = {"STATIC_EVENT_DATA": {code: {}}, "SESSION_INFO_DATA": {code: {}}, "SESSION_WEATHER_DATA": {code: {}},
             "EVENT_RACE_LAPS_DATA": {code: {}}, "EVENT_RACE_CHART_DATA": {code: {}}, "EVENT_STATS_DATA": {code: {}},
             "EVENT_SBK_INFO": {code: {}}}
        for k in PRACTICE.values():
            g[f"EVENT_{k}_STINTS_DATA"] = {code: {}}
            g[f"EVENT_{k}_SECTORS_DATA"] = {code: {}}
    static = g["STATIC_EVENT_DATA"][code]
    info = g["EVENT_SBK_INFO"][code]
    info.update({"round": a.get("sequence_order"), "name": a.get("description") or a.get("brief_description"),
                 "circuit": a.get("name"), "country": a.get("country_iso"),
                 "start": (a.get("start_date") or "")[:10], "end": (a.get("end_date") or "")[:10]})
    changed = False
    for short, key in SESSIONS:
        sa = sessions.get(key)
        if not sa:
            continue
        g["SESSION_INFO_DATA"][code].setdefault(key, {}).update(
            {"start": local_start(sa), "status": sa.get("status"), "sid": sa.get("source_id")})
        if sa.get("status") != "FINISHED" or key in done:
            continue
        sid = sa.get("source_id")
        try:
            results = session_results(year, code, sid, key, sa.get("laps"))
        except Exception as e:  # noqa: BLE001
            print(f"SBK {year} {code} {key}: risultati non letti ({e})")
            continue
        if not results:
            continue
        static[key] = results
        changed = True
        parsed, length_km, err = None, None, None
        # Same document, two names: ChronologicalAnalysis.pdf (most rounds), Analysis.pdf (e.g. 2026 HUN, CZE)
        for fname in ("ChronologicalAnalysis.pdf", "Analysis.pdf"):
            try:
                parsed, length_km = parse_chrono(get_bytes(f"{PDF_BASE}/{year}/{code}/SBK/{sid}/LAP/{fname}"))
                if parsed:
                    g["SESSION_INFO_DATA"][code][key]["pdf"] = fname
                    break
            except Exception as e:  # noqa: BLE001
                err = e
        if not parsed:
            print(f"SBK {year} {code} {key}: PDF giri non letto ({err})")
            continue  # results stored; the laps are tried again on the next run
        if length_km:
            info["lengthKm"] = length_km
        by_number = {r["number"]: r["rider"] for r in results}
        laps_by_rider = {}
        for pr in parsed:
            name = by_number.get(pr["number"]) or pr["short"].title()
            laps_by_rider[name] = {"number": pr["number"], "laps": pr["laps"]}
        if key in PRACTICE:
            st, se = practice_data(laps_by_rider, results)
            g[f"EVENT_{PRACTICE[key]}_STINTS_DATA"][code] = st
            g[f"EVENT_{PRACTICE[key]}_SECTORS_DATA"][code] = se
        elif key in RACES:
            laps, chart = race_data(laps_by_rider, results)
            if fix_race_times(results, laps):
                g["SESSION_INFO_DATA"][code][key]["timesFromLaps"] = True
            g["EVENT_RACE_LAPS_DATA"][code][key] = laps
            g["EVENT_RACE_CHART_DATA"][code][key] = chart
        elif key == "wup":
            pass  # results only
        done.add(key)
        print(f"SBK {year} {code} {key}: {len(results)} piloti, {sum(len(r['laps']) for r in parsed)} giri")
    changed = add_weather(year, code, g) or changed
    all_keys = [k for _, k in SESSIONS if k in sessions]
    complete = a.get("status") == "FINISHED" and bool(all_keys) and all(k in done for k in all_keys)
    return {"year": year, "cls": "sbk", "short": code, "version": SBK_EVENTS_VERSION, "roundStatus": a.get("status"),
            "sessionsRead": sorted(done), "complete": complete, "globals": g}, changed


def classify_stints(paths):
    """runs[].stintType with js/stint_classifier.js (same rules as MotoGP)."""
    if not paths:
        return
    js = r"""
const fs = require('fs'); const path = require('path');
const C = require(path.join(process.cwd(), 'js', 'stint_classifier.js'));
for (const file of process.argv.slice(1)) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const g = doc.globals || {}; const code = doc.short;
  for (const s of ['FP1', 'FP2', 'FP3', 'SP']) {
    const st = (g['EVENT_' + s + '_STINTS_DATA'] || {})[code] || {};
    const se = (g['EVENT_' + s + '_SECTORS_DATA'] || {})[code] || {};
    for (const [rider, rd] of Object.entries(st)) {
      const shown = (rd.runs || []).filter(r => r.lapsCount > 0);
      const secRuns = (se[rider] && se[rider].runs) || [];
      const typed = C.classifyRuns(shown.map(r => ({ ...r, stintType: undefined })), {
        session: s === 'SP' ? 'pr' : 'fp1',
        sectorLaps: (_, i) => { const run = secRuns[(rd.runs || []).indexOf(shown[i])]; return run ? run.laps : null; },
      });
      shown.forEach((r, i) => { r.stintType = typed[i].stintType; });
    }
  }
  fs.writeFileSync(file, JSON.stringify(doc));
}
"""
    try:
        subprocess.run(["node", "-e", js, *paths], check=True, cwd=BASE_DIR)
    except Exception as e:  # noqa: BLE001
        print("SBK: classificazione stint non riuscita", e)


def round_stats():
    """Key numbers, grid, pace, ideal laps and manufacturers of every session (EVENT_STATS_DATA and
    EVENT_PRACTICE_STATS_DATA): the same code as MotoGP, in build_round_files.js."""
    subprocess.run(["node", os.path.join(BASE_DIR, ".github", "scripts", "build_round_files.js"), "--sbk"], check=True, cwd=BASE_DIR)


def sync_race_times(year):
    """The race times corrected by fix_race_times, also in data/sbk/results_<year>.json (written by
    update_series.py, which has no lap times)."""
    path = os.path.join(BASE_DIR, "data", "sbk", f"results_{year}.json")
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        text = f.read()
    doc = json.loads(text)
    for code, rnd in (doc.get("rounds") or {}).items():
        rpath = os.path.join(ROOT_DIR, str(year), "sbk", f"{code}.json")
        if not os.path.exists(rpath):
            continue
        with open(rpath, encoding="utf-8") as f:
            g = json.load(f)["globals"]
        for key, race in (rnd.get("races") or {}).items():
            if not g["SESSION_INFO_DATA"][code].get(key, {}).get("timesFromLaps"):
                continue
            right = {r["number"]: r for r in g["STATIC_EVENT_DATA"][code].get(key, [])}
            for r in race.get("rows") or []:
                if r.get("number") in right:
                    r["time_ms"], r["time"] = (right[r["number"]][k] for k in ("time_ms", "time"))
    new = json.dumps(doc, ensure_ascii=False)
    if new.strip() != text.strip():
        with open(path, "w", encoding="utf-8") as f:
            f.write(new + ("\n" if text.endswith("\n") else ""))


def repair_stored():
    """--repair: brings the rounds already stored (every season) to what build_round writes now, without downloads."""
    for path in sorted(glob.glob(os.path.join(ROOT_DIR, "*", "sbk", "*.json"))):
        if os.path.basename(path) == "index.json":
            continue
        with open(path, encoding="utf-8") as f:
            text = f.read()
        doc = json.loads(text)
        g, code = doc["globals"], doc["short"]
        for key, rows in g["STATIC_EVENT_DATA"][code].items():
            for r in rows:
                r["manufacturer"] = make_of("sbk", {}, r.get("team"))
                if (r.get("time_ms") or 0) >= NO_TIME_MS:
                    r["time"] = r["time_ms"] = None
            if key in RACES and fix_race_times(rows, g["EVENT_RACE_LAPS_DATA"][code].get(key, {})):
                g["SESSION_INFO_DATA"][code][key]["timesFromLaps"] = True
        new = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
        if new != text:
            with open(path, "w", encoding="utf-8") as f:
                f.write(new)


def fill_weather():
    """--weather: weather of the rounds stored without it (every season); nothing else is downloaded."""
    for path in sorted(glob.glob(os.path.join(ROOT_DIR, "*", "sbk", "*.json"))):
        if os.path.basename(path) == "index.json":
            continue
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        if add_weather(doc["year"], doc["short"], doc["globals"]):
            with open(path, "w", encoding="utf-8") as f:
                json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))


def rome_now():
    return datetime.now(timezone.utc).astimezone(ZoneInfo("Europe/Rome")).strftime("%d/%m/%Y %H:%M")


def update_year(year):
    rounds = http(f"{SBK_API}/wsbk-events/v1/seasons/{year}/rounds").get("data", [])
    rounds = sorted(rounds, key=lambda r: r["attributes"].get("sequence_order") or 0)
    folder = os.path.join(ROOT_DIR, str(year), "sbk")
    os.makedirs(folder, exist_ok=True)
    written = []
    for rnd in rounds:
        a = rnd["attributes"]
        code = a.get("source_id")
        if a.get("status") not in ("FINISHED", "CURRENT", "IN_PROGRESS", "LIVE"):
            continue
        path = os.path.join(folder, f"{code}.json")
        old = None
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                old = json.load(f)
        if old and old.get("complete") and old.get("version") == SBK_EVENTS_VERSION:
            continue
        try:
            doc, changed = build_round(year, rnd, old)
        except Exception as e:  # noqa: BLE001
            print(f"SBK {year} {code}: round non letto ({e})")
            continue
        if not changed and old and old.get("sessionsRead") == doc["sessionsRead"] and old.get("complete") == doc["complete"]:
            continue
        doc["updated"] = rome_now()
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, separators=(",", ":"))
        written.append(path)
    classify_stints(written)
    # index.json: rounds with data (latest GP with results, list of globals)
    codes, with_results, names = [], [], set()
    for rnd in rounds:
        code = rnd["attributes"].get("source_id")
        codes.append(code)
        path = os.path.join(folder, f"{code}.json")
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                d = json.load(f)
            names.update(d.get("globals", {}).keys())
            if any(d["globals"].get("STATIC_EVENT_DATA", {}).get(code, {}).values()):
                with_results.append(code)
    index = {"year": year, "cls": "sbk", "globals": sorted(names), "rounds": codes, "withResults": with_results}
    ipath = os.path.join(folder, "index.json")
    text = json.dumps(index, ensure_ascii=False)
    if not os.path.exists(ipath) or open(ipath, encoding="utf-8").read() != text:
        with open(ipath, "w", encoding="utf-8") as f:
            f.write(text)
    print(f"SBK {year}: {len(written)} round aggiornati, {len(with_results)} con dati")


def main():
    if "--weather" in sys.argv:
        fill_weather()
        round_stats()
        return
    if "--repair" in sys.argv:
        repair_stored()
        round_stats()
        for y in sorted(d for d in os.listdir(ROOT_DIR) if d.isdigit()):
            sync_race_times(y)
        return
    years = [int(y) for y in sys.argv[1:]] or [calendar_io.series_season("sbk")]
    for y in years:
        update_year(y)
    round_stats()
    for y in years:
        sync_race_times(y)


if __name__ == "__main__":
    main()
