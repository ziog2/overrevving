#!/usr/bin/env python3
"""
Race weekend schedule of every series, results feed and calendar files.

Writes (only when the content changes):
  data/schedule.json          upcoming and recent events with session start times (UTC)
                              -> calendar.html (countdown, local times, .ics buttons)
  data/results_feed.json      latest finished races/sprints -> "results available"
                              notifications of the installed site (js/pwa.js)
  exports/calendar/<id>.ics   iCalendar files to subscribe to (all.ics = every series)

Sources (free, no key):
  MotoGP/Moto2/Moto3  api.motogp.pulselive.com/motogp/v1/events?seasonYear=<y>
  WorldSBK            api.wsbk.pulselive.com (rounds and sessions)
  F1                  api.jolpi.ca (race weekend sessions)
  MXGP/MX2/SX         data/calendars/<year>.json (race day only)
"""
import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
from build_gp_previews import preview_path, sbk_preview_path  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR
SEASON_YEAR = int(calendar_io.load_season()["year"])
SITE_URL = "https://overrevving.it"
UA = "Mozilla/5.0 (compatible; overrevving-updater/1.0; +https://overrevving.it)"
NOW = datetime.now(timezone.utc)
# Window kept in schedule.json: recent results + the whole next season
PAST_DAYS = 10

SERIES = {
    "motogp": "MotoGP", "moto2": "Moto2", "moto3": "Moto3", "sbk": "WorldSBK",
    "f1": "F1", "mxgp": "MXGP", "mx2": "MX2", "sx450": "SX 450", "sx250e": "SX 250 East", "sx250w": "SX 250 West",
}
MOTOGP_ACRONYMS = {"MGP": "motogp", "MT2": "moto2", "MT3": "moto3"}
MOTOGP_PAGES = {"motogp": "event.html", "moto2": "event_moto2.html", "moto3": "event_moto3.html"}
RACE_KINDS = {"RAC", "SPR", "RC1", "RC2", "SPRC", "Race", "Sprint"}


def http(url, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            last = e
            if getattr(e, "code", None) == 404:  # not published: asking again changes nothing
                break
            time.sleep(1 + 2 * i)
    raise RuntimeError(f"{url}: {last}")


def iso_utc(s):
    """'2026-11-29T14:00:00+0100' or '...+01:00' -> '2026-11-29T13:00:00Z'."""
    if not s:
        return None
    s = s.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    if len(s) > 5 and s[-5] in "+-" and s[-3] != ":":
        s = s[:-2] + ":" + s[-2:]
    try:
        d = datetime.fromisoformat(s)
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_utc(s):
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def in_window(end_iso):
    return end_iso and parse_utc(end_iso) >= NOW - timedelta(days=PAST_DAYS)


def write_if_changed(path, text):
    full = os.path.join(BASE_DIR, path)
    if os.path.exists(full):
        with open(full, encoding="utf-8") as f:
            if f.read() == text:
                return False
    os.makedirs(os.path.dirname(full) or ".", exist_ok=True)
    with open(full, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    print("✓ scritto", path)
    return True


def load_existing(path):
    try:
        with open(os.path.join(BASE_DIR, path), encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return None


# ------------------------------------------------------------------ sources --

def motogp_events(year, feed):
    out = []
    data = http(f"https://api.motogp.pulselive.com/motogp/v1/events?seasonYear={year}")
    gp_rounds = {r.get("short"): r.get("round") for r in calendar_io.load_calendar(year).get("motogp_rounds", [])}
    for ev in data:
        kind = ev.get("kind")
        if kind not in ("GP", "TEST"):
            continue
        start, end = iso_utc(ev.get("date_start")), iso_utc(ev.get("date_end"))
        if not in_window(end):
            continue
        short = ev.get("shortname")
        per_class = {}
        for b in ev.get("broadcasts") or []:
            if b.get("type") != "SESSION":
                continue
            cls = MOTOGP_ACRONYMS.get((b.get("category") or {}).get("acronym"))
            if not cls:
                continue
            s = {"code": b.get("shortname"), "name": (b.get("name") or "").strip(),
                 "start": iso_utc(b.get("date_start")), "end": iso_utc(b.get("date_end")),
                 "status": b.get("status")}
            per_class.setdefault(cls, []).append(s)
            if kind == "GP" and s["code"] in ("RAC", "SPR") and s["status"] == "FINISHED" and in_window(s["end"]):
                rnd = gp_rounds.get(short)
                url = f"{MOTOGP_PAGES[cls]}?year={year}&round={rnd}&session={'race' if s['code'] == 'RAC' else 'sprint'}" if rnd else MOTOGP_PAGES[cls]
                feed.append({"id": f"{year}-{cls}-{short}-{s['code']}", "series": cls,
                             "title": f"{SERIES[cls]} {(ev.get('additional_name') or short).title()}: {s['name']} results",
                             "time": s["end"] or s["start"], "url": url})
        name = (ev.get("name") or "").strip().title().replace("Of", "of").replace("And The", "and the")
        if kind == "TEST":
            # No sessions yet: the class is in the name ("Jerez Moto3 Test")
            named = [c for c in ("moto2", "moto3") if c in name.lower()]
            classes = list(per_class) or named or ["motogp"]
        else:
            classes = ["motogp", "moto2", "moto3"]
        for cls in classes:
            sessions = sorted(per_class.get(cls, []), key=lambda s: s["start"] or "")
            if kind == "GP" and not sessions and cls != "motogp":
                continue
            rnd = gp_rounds.get(short)
            out.append({
                "series": cls, "kind": "test" if kind == "TEST" else "race",
                "name": name, "short": short,
                "circuit": (ev.get("circuit") or {}).get("name"), "country": ev.get("country"),
                "start": start, "end": end, "sessions": sessions,
                "url": (f"{MOTOGP_PAGES[cls]}?year={year}&round={rnd}" if (kind == "GP" and rnd) else None),
                # Times, race pace and forecast before the race, results after it (build_gp_previews.py)
                **({"preview": preview_path(year, short)} if kind == "GP" and preview_path(year, short) else {}),
            })
    return out


def sbk_events(year, feed):
    api = "https://api.wsbk.pulselive.com"
    out = []
    rounds = http(f"{api}/wsbk-events/v1/seasons/{year}/rounds").get("data", [])
    for r in rounds:
        a = r["attributes"]
        end_day = (a.get("end_date") or "")[:10]
        if not end_day:
            continue
        end = f"{end_day}T23:59:00Z"
        if not in_window(end):
            continue
        code = a.get("source_id")
        sessions = []
        try:
            for s in http(f"{api}/wsbk-events/v1/seasons/{year}/rounds/{code}/sessions").get("data", []):
                if ((s.get("relationships", {}).get("category") or {}).get("data") or {}).get("id") != "SBK":
                    continue
                sa = s["attributes"]
                st = iso_utc(sa.get("start_date_utc"))
                sessions.append({"code": sa.get("short_name"), "name": sa.get("description"),
                                 "start": st, "end": iso_utc(sa.get("end_date_utc")), "status": sa.get("status")})
                if sa.get("short_name") in ("RC1", "RC2", "SPRC") and sa.get("status") == "FINISHED" and in_window(st):
                    feed.append({"id": f"{year}-sbk-{code}-{sa.get('short_name')}", "series": "sbk",
                                 "title": f"WorldSBK {a.get('brief_description')}: {sa.get('description')} results",
                                 "time": iso_utc(sa.get("effective_end_date_utc")) or st,
                                 "url": f"event_sbk.html?year={year}&round={code}"})
        except Exception as e:  # noqa: BLE001
            print("SBK sessioni", code, e)
        sessions.sort(key=lambda s: s["start"] or "")
        out.append({"series": "sbk", "kind": "race", "name": a.get("description") or a.get("brief_description"),
                    "short": code, "circuit": a.get("name"), "country": a.get("country_iso"),
                    "start": (sessions[0]["start"] if sessions and sessions[0]["start"] else f"{(a.get('start_date') or '')[:10]}T00:00:00Z"),
                    "end": end, "sessions": sessions, "url": f"event_sbk.html?year={year}&round={code}",
                    # Same name as the calendar (update_series.py), so as the results page
                    "place": a.get("brief_description") or a.get("description"),
                    "preview": sbk_preview_path(year, a.get("brief_description") or a.get("description"))})
    return out


F1_SESSIONS = [("FirstPractice", "FP1", "Practice 1"), ("SecondPractice", "FP2", "Practice 2"),
               ("ThirdPractice", "FP3", "Practice 3"), ("SprintQualifying", "SQ", "Sprint Qualifying"),
               ("SprintShootout", "SQ", "Sprint Shootout"), ("Sprint", "SPR", "Sprint"),
               ("Qualifying", "Q", "Qualifying")]


def f1_events(year):
    out = []
    races = http(f"https://api.jolpi.ca/ergast/f1/{year}.json")["MRData"]["RaceTable"]["Races"]
    for r in races:
        def at(d):
            if not d or not d.get("date"):
                return None
            return iso_utc(f"{d['date']}T{d.get('time') or '12:00:00Z'}")
        sessions = []
        for key, code, label in F1_SESSIONS:
            st = at(r.get(key))
            if st:
                sessions.append({"code": code, "name": label, "start": st, "end": None})
        race_start = at({"date": r["date"], "time": r.get("time")})
        sessions.append({"code": "RAC", "name": "Race", "start": race_start, "end": None})
        sessions.sort(key=lambda s: s["start"])
        end = (parse_utc(race_start) + timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        if not in_window(end):
            continue
        out.append({"series": "f1", "kind": "race", "name": r["raceName"], "short": r["round"],
                    "circuit": r["Circuit"]["circuitName"], "country": r["Circuit"]["Location"]["country"],
                    "start": sessions[0]["start"], "end": end, "sessions": sessions, "url": None})
    return out


def calendar_only_events(year, series_ids):
    """Series with only the race day in the calendar file (all-day events)."""
    out = []
    cal = calendar_io.load_calendar(year).get("series", {})
    for sid in series_ids:
        for e in cal.get(sid, []):
            day = e.get("date")
            if not day:
                continue
            end = f"{day}T23:59:00Z"
            if not in_window(end):
                continue
            out.append({"series": sid, "kind": "race", "name": e.get("name"), "short": str(e.get("round")),
                        "circuit": e.get("location") or e.get("circuit"), "country": e.get("country"),
                        "start": f"{day}T00:00:00Z", "end": end, "allDay": True, "sessions": [],
                        "url": f"event_mx.html?cat={sid}&year={year}&round={e['code']}" if e.get("code") else f"category.html?cat={sid}"})
    return out


# ------------------------------------------------------------------- output --

def ics_escape(s):
    return (s or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def ics_dt(iso):
    return iso.replace("-", "").replace(":", "")


def build_ics(events, title):
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//overrevving.it//Motorsport calendar//EN",
             "CALSCALE:GREGORIAN", "METHOD:PUBLISH", f"X-WR-CALNAME:{ics_escape(title)}",
             "X-PUBLISHED-TTL:PT6H", "REFRESH-INTERVAL;VALUE=DURATION:PT6H"]
    stamp = "20260101T000000Z"  # fixed: the file changes only when events change
    for ev in events:
        label = SERIES.get(ev["series"], ev["series"])
        loc = ", ".join(x for x in (ev.get("circuit"), ev.get("country")) if x)
        url = f"{SITE_URL}/{ev['url']}" if ev.get("url") else SITE_URL
        items = ev["sessions"] if ev["sessions"] else [None]
        for s in items:
            uid = f"{ev['series']}-{ev['start'][:10]}-{ev['short']}-{s['code'] if s else 'day'}@overrevving.it"
            lines += ["BEGIN:VEVENT", f"UID:{uid}", f"DTSTAMP:{stamp}"]
            if s is None or ev.get("allDay"):
                day = ev["start"][:10].replace("-", "")
                nxt = (datetime.strptime(day, "%Y%m%d") + timedelta(days=1)).strftime("%Y%m%d")
                lines += [f"DTSTART;VALUE=DATE:{day}", f"DTEND;VALUE=DATE:{nxt}",
                          f"SUMMARY:{ics_escape(label + ' · ' + (ev['name'] or ''))}"]
            else:
                end = s.get("end") or (parse_utc(s["start"]) + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
                if end <= s["start"]:
                    end = (parse_utc(s["start"]) + timedelta(minutes=45)).strftime("%Y-%m-%dT%H:%M:%SZ")
                lines += [f"DTSTART:{ics_dt(s['start'])}", f"DTEND:{ics_dt(end)}",
                          f"SUMMARY:{ics_escape(label + ' ' + (s['name'] or s['code']) + ' · ' + (ev['name'] or ''))}"]
            if loc:
                lines.append(f"LOCATION:{ics_escape(loc)}")
            lines += [f"URL:{url}", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    # RFC 5545: lines folded at 75 octets, CRLF line endings
    return "\r\n".join(fold(l) for l in lines) + "\r\n"


def fold(line):
    out, cur = [], ""
    for ch in line:
        if len((cur + ch).encode("utf-8")) > 74:
            out.append(cur)
            cur = " " + ch
        else:
            cur += ch
    out.append(cur)
    return "\r\n".join(out)


def with_next_season(ids, read, old_by_series):
    """Events of the season in progress and of the next one. The sources answer
    with an error until the next calendar is out: that never stops this season."""
    events = read(SEASON_YEAR)
    try:
        return events + read(SEASON_YEAR + 1)
    except Exception as e:  # noqa: BLE001
        print(f"  {SEASON_YEAR + 1} non ancora disponibile:", ids, e)
        return events + [x for sid in ids for x in old_by_series.get(sid, [])
                         if str(x.get("start"))[:4] == str(SEASON_YEAR + 1)]


def main():
    old = load_existing("data/schedule.json") or {}
    old_by_series = {}
    for e in old.get("events", []):
        old_by_series.setdefault(e["series"], []).append(e)

    events, feed = [], []
    ok_series = set()
    offroad = ["mxgp", "mx2", "sx450", "sx250e", "sx250w"]
    sources = [
        ({"motogp", "moto2", "moto3"}, lambda y: motogp_events(y, feed)),
        ({"sbk"}, lambda y: sbk_events(y, feed)),
        ({"f1"}, f1_events),
        (set(offroad), lambda y: calendar_only_events(y, offroad)),
    ]
    for ids, read in sources:
        try:
            got = with_next_season(ids, read, old_by_series)
            events += got
            ok_series |= ids
        except Exception as e:  # noqa: BLE001
            print("⚠ fonte non disponibile, tengo i dati precedenti:", ids, e)
            for sid in ids:
                events += [x for x in old_by_series.get(sid, []) if in_window(x.get("end"))]

    # de-duplicate (same series + start + short) and sort
    seen, uniq = set(), []
    for e in sorted(events, key=lambda e: (e.get("start") or "", e["series"])):
        k = (e["series"], e.get("start"), e.get("short"))
        if k in seen:
            continue
        seen.add(k)
        uniq.append(e)

    write_if_changed("data/schedule.json", json.dumps({"series": SERIES, "events": uniq}, ensure_ascii=False, separators=(",", ":")))

    old_feed = (load_existing("data/results_feed.json") or {}).get("items", [])
    known = {i["id"] for i in feed}
    items = sorted(feed + [i for i in old_feed if i["id"] not in known and in_window(i.get("time"))],
                   key=lambda i: i.get("time") or "", reverse=True)[:30]
    write_if_changed("data/results_feed.json", json.dumps({"items": items}, ensure_ascii=False, separators=(",", ":")))

    upcoming = [e for e in uniq if e.get("end") and parse_utc(e["end"]) >= NOW - timedelta(days=1)]
    write_if_changed("exports/calendar/all.ics", build_ics(upcoming, "Overrevving · All series"))
    for sid, label in SERIES.items():
        write_if_changed(f"exports/calendar/{sid}.ics", build_ics([e for e in upcoming if e["series"] == sid], f"Overrevving · {label}"))


if __name__ == "__main__":
    main()
