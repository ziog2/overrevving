#!/usr/bin/env python3
"""
Small data file of the home page: data/home.json (written only when it changes).

  events   next race events of every series and next MotoGP tests, with session
           times (UTC) -> countdowns and "Next up" strip (js/home.js)
  winners  winners of the latest event of MotoGP/Moto2/Moto3, WorldSBK and F1
           -> "Latest winners"
  standings  fingerprint of the riders' standings and of the seasons in progress:
           a page left open downloads the standings again only when it changes

Built from data already in the repository (no network): data/schedule.json,
data/calendars/, data/grid/, data/f1/, data/standings_latest.json. Run after
the standings, build_schedule.py and build_results_grid.py.
"""
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR
SEASON = calendar_io.load_season()
OUT = os.path.join(BASE_DIR, "data", "home.json")
RACES_PER_SERIES = 3
TESTS = 3
EVENT_PAGES = {"motogp": "event.html", "moto2": "event_moto2.html", "moto3": "event_moto3.html"}
SESSION_NAMES = {"RAC": "Race", "SPR": "Sprint", "RC1": "Race 1", "RC2": "Race 2", "SPRC": "Superpole Race"}


def load(path):
    try:
        with open(os.path.join(BASE_DIR, path), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def short_name(name):
    name = re.sub(r"^Grand Prix of (the )?", "", name or "", flags=re.I)
    name = re.sub(r" and the .*$", "", name)
    return re.sub(r" Grand Prix$", " GP", name).strip()


def next_events(now):
    """Events that are not over yet: the first races of each series and the first tests."""
    limit = (now - timedelta(days=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    count, out = {}, []
    for e in (load("data/schedule.json") or {}).get("events", []):
        if not e.get("start") or (e.get("end") or e["start"]) < limit:
            continue
        key = "test" if e["kind"] == "test" else e["series"]
        count[key] = count.get(key, 0) + 1
        if count[key] > (TESTS if key == "test" else RACES_PER_SERIES):
            continue
        item = {"series": e["series"], "kind": e["kind"], "name": short_name(e["name"]),
                "start": e["start"], "end": e.get("end") or e["start"]}
        if e.get("circuit"):
            item["circuit"] = e["circuit"]
        sessions = [s for s in e.get("sessions") or [] if s.get("start")]
        if e.get("allDay"):
            item["day"] = 1      # race day only, no times
        elif not sessions:
            item["dates"] = 1    # weekend dates only, session times not published yet
        if sessions:
            item["sessions"] = [{"name": SESSION_NAMES.get(s["code"], s["name"]), "start": s["start"], "end": s.get("end"),
                                 **({"status": s["status"]} if s.get("status") not in (None, "NOT-STARTED") else {})}
                                for s in sessions]
        if e.get("url"):
            item["url"] = e["url"]
        if e.get("preview"):
            item["preview"] = e["preview"]
        out.append(item)
    return out


def grid_winners(cat):
    """Winners of the latest round with a result: (year, round number, [(label, rider)])."""
    current = calendar_io.series_season(cat, SEASON)
    for year in (current, current - 1):
        g = load(f"data/grid/{year}/{cat}.json")
        if not g:
            continue
        for i in range(len(g["rounds"]) - 1, -1, -1):
            found = {}
            for rd in g["riders"]:
                for part, pos in enumerate(str(rd["cells"][i][0]).split("·")):
                    if pos == "1":
                        found[part] = rd["name"]
            if found:
                num = int(re.sub(r"\D", "", str(g["rounds"][i]["round"])))
                return year, num, g["rounds"][i], [found[k] for k in sorted(found)], sorted(found)
    return None


def calendar_round(year, cat, num):
    for r in calendar_io.load_calendar(year).get("series", {}).get(cat, []):
        if r.get("round") == num:
            return r
    return {}


def latest_winners():
    cards = []
    # The three Grand Prix classes share a card when their latest round is the same
    for cat, label in (("motogp", "MotoGP"), ("moto2", "Moto2"), ("moto3", "Moto3")):
        w = grid_winners(cat)
        if not w:
            continue
        year, num, _, names, _ = w
        cal = calendar_round(year, cat, num)
        row = {"series": cat, "label": label, "name": names[0], "url": f"{EVENT_PAGES[cat]}?year={year}&round=R{num:02d}&session=race"}
        same = next((c for c in cards if c["id"] == f"{year}-{num}"), None)
        if same:
            same["rows"].append(row)
        else:
            cards.append({"id": f"{year}-{num}", "name": cal.get("name") or w[2]["name"], "date": cal.get("date"), "rows": [row]})
    w = grid_winners("sbk")
    if w:
        year, num, rnd, names, parts = w
        cal = calendar_round(year, "sbk", num)
        url = f"event_sbk.html?year={year}&round={rnd['code']}"
        cards.append({"id": f"sbk-{year}-{num}", "name": cal.get("name") or rnd["name"], "date": cal.get("date"),
                      "rows": [{"series": "sbk", "label": f"SBK R{p + 1}", "name": n, "url": url} for p, n in zip(parts, names)]})
    current = calendar_io.series_season("f1", SEASON)
    for year in (current, current - 1):
        f1 = load(f"data/f1/{year}_season.json") or {}
        done = [r for r in f1.get("rounds", []) if (f1.get("results", {}).get(str(r["round"])) or {}).get("R")]
        if not done:
            continue
        r = done[-1]
        first = f1["results"][str(r["round"])]["R"][0]
        drv = next((d for d in f1.get("drivers", []) if d["id"] == first[2]), None)
        if drv:
            cards.append({"id": f"f1-{year}-{r['round']}", "name": r["name"], "date": r["date"],
                          "rows": [{"series": "f1", "label": "F1", "name": f"{drv['first']} {drv['last']}",
                                    "url": f"f1_event.html?year={year}&round={r['round']}"}]})
        break
    for c in cards:
        del c["id"]
    return sorted(cards, key=lambda c: c["date"] or "", reverse=True)


def standings_stamp():
    """Changes with the names and points shown in the home page, not with the update time."""
    latest = load("data/standings_latest.json") or {}
    shown = {k: [[r.get("name"), r.get("pts")] for r in v] for k, v in latest.items()
             if isinstance(v, list) and not k.endswith(("_constructors", "_teams"))}
    text = json.dumps([shown, SEASON.get("year"), SEASON.get("series"), SEASON.get("archive")], sort_keys=True)
    return hashlib.sha256(text.encode()).hexdigest()[:12]


def main():
    doc = {"standings": standings_stamp(), "events": next_events(datetime.now(timezone.utc)), "winners": latest_winners()}
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    try:
        with open(OUT, encoding="utf-8") as f:
            if f.read() == text:
                return
    except OSError:
        pass
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(text)
    print(f"✓ data/home.json ({len(doc['events'])} eventi, {len(doc['winners'])} schede vincitori)")


if __name__ == "__main__":
    main()
