#!/usr/bin/env python3
"""
Laps of MXGP, MX2 and Supercross for the event page (event_mx.html): every lap of every session with
its sectors, position and gap to the leader. Runs after update_offroad.py and adds to its files
data/rounds/<year>/<cat>/<CODE>.json the global EVENT_TIMING_DATA[CODE][session]:

  races     {"splits": n, "riders": {name: {"laps": [[lap_s, position, gap_s, split 1, ... split n], ...],
             "gate": gate pick, "start": position at the first crossing of the line (MX), "t0": time of that
             crossing, "holeshot": true, "total": race time in seconds, "n": laps completed}}}
  practice  {"splits": n, "riders": {name: {"runs": [[[lap_s, split 1, ...], ...], ...], "group": "A"}}}
  "names": names of the splits when two are joined (timing loop out of order in the whole session)
  "cuts": where the 6-9 splits of a Supercross track are joined to draw four sectors
  "pdf": [[label, session on results.supercrosslive.com], ...] for the official PDFs; "sig", "final": when to read it again

Official timing, free and without key: results.mxgp.com (2024 onwards) and results.supercrosslive.com
(2025 onwards: earlier Supercross seasons only have the classifications). A session is read until two
readings are the same, and once more when the late corrections are over. Supercross sessions that
mxgpresults.com has not published yet get their classification from here ("live" lists them).
index.json of each class is written too, and the numbers of the page are then computed by
build_round_files.js --offroad.

Usage: update_offroad_events.py            season in progress of each championship (workflow)
       update_offroad_events.py 2025 2024  past seasons (add --force to read everything again)
"""
import hashlib
import json
import os
import re
import statistics
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from html import unescape

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
from update_offroad import (CATS, DATA, MX, MX_SESSIONS, SX, SX_MAIN, SX_OFFICIAL, TODAY, MxSite, Names, closed, event_of, make_name,  # noqa: E402
                            place_key, plain, rider_name, rounds_path, rome_now, seconds, sx_event_ids, sx_team)
from update_series import http, load_json, write_json_if_changed  # noqa: E402

RACES = {"qr", "race1", "race2", "race", "main1", "main2", "main3", "heat1", "heat2", "lcq"}
GLOBALS = ["EVENT_GP_POINTS_DATA", "EVENT_PRACTICE_STATS_DATA", "EVENT_STATS_DATA", "EVENT_TIMING_DATA", "STATIC_EVENT_DATA"]


# ------------------------------------------------------------------- shared --

def cells_of(tr):
    return [re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", c))).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S | re.I)]


def split_cuts(laps):
    """Where to join the splits of a lap to get four sectors of about the same length: [2, 4, 5]."""
    full = [x for x in laps if x and all(x)]
    n = len(full[0]) if full else 0
    if n <= 4:
        return None
    med = [statistics.median(x[i] for x in full) for i in range(n)]
    ends = [sum(med[:i + 1]) / sum(med) for i in range(n)]
    cuts = []
    for k, share in enumerate((0.25, 0.5, 0.75)):
        first, last = (cuts[-1] if cuts else 0) + 1, n - (3 - k)
        cuts.append(min(range(first, last + 1), key=lambda i: abs(ends[i - 1] - share)))
    return cuts


def merge_dead(laps, head):
    """A timing loop out of order for a whole session leaves the two splits around it empty: they become one,
    the lap time less the other splits. laps: rows [lap_s, ..., *splits], the splits start at `head`.
    -> names of the splits ("T1-2" for two joined) or None when nothing had to be joined."""
    rows = [x for x in laps if len(x) > head]
    n = max((len(x) for x in rows), default=head) - head
    if n < 2 or not rows:
        return None
    dead = [i for i in range(n) if sum(bool(x[head + i]) for x in rows) < 0.15 * len(rows)]
    if not dead or len(dead) >= n - 1 or dead[-1] - dead[0] != len(dead) - 1:
        return None
    a, b = dead[0], dead[-1] + 1
    for x in rows:
        others = x[head:head + a] + x[head + b:]
        rest = round(x[0] - sum(others), 3) if all(others) else 0
        x[head + a:head + b] = [rest if rest > 1 else None]
    return [f"T{i + 1}" for i in range(a)] + [f"T{a + 1}-{b}" if b - a > 1 else f"T{b}"] + [f"T{i + 1}" for i in range(b, n)]


def add_gaps(riders):
    """Turns the laps [sec, pos, *splits] into [sec, pos, gap, *splits]. A rider's race time less the sum of
    the laps is the time at the first crossing of the line (zero when the clock of lap 1 starts at the gate).
    A gap that does not agree with the official positions is left empty."""
    first = {}
    for name, r in riders.items():
        n = r.get("n") or 0
        if r.get("total") and 0 < n <= len(r["laps"]):
            first[name] = r["total"] - sum(x[0] for x in r["laps"][:n])
    if first and statistics.median(abs(v) for v in first.values()) < 0.5:
        first = {name: 0.0 for name in riders}
    clock = {name: v for name, v in first.items() if v > -0.5}
    at_line = {name: round(v, 3) for name, v in clock.items() if v > 0.5}
    gaps = {name: [None] * len(r["laps"]) for name, r in riders.items()}
    for i in range(max((len(r["laps"]) for r in riders.values()), default=0)):
        now = []
        for name in clock:
            if i < len(riders[name]["laps"]):
                sec, pos = riders[name]["laps"][i][:2]
                clock[name] += sec
                if pos:
                    now.append((pos, clock[name], name))
        now.sort()
        good = [a for a in now if sum((a[0] < b[0]) != (a[1] <= b[1]) for b in now if b is not a) <= len(now) * 0.25]
        if good and good[0][0] == 1:
            for _, t, name in good:
                if t - good[0][1] >= 0:
                    gaps[name][i] = round(t - good[0][1], 3)
    for name, r in riders.items():
        r["laps"] = [[x[0], x[1], g, *x[2:]] for x, g in zip(r["laps"], gaps[name])]
        if name in at_line:
            r["t0"] = at_line[name]


def drop_wrong_splits(riders, race):
    """Splits that do not add up to the lap time (one not published, a wrong reading) are left empty."""
    head = 3 if race else 1
    laps = [x for r in riders.values() for x in (r["laps"] if race else [y for run in r["runs"] for y in run]) if len(x) > head]
    wrong = [x for x in laps if x[0] and all(v is not None for v in x[head:]) and abs(sum(x[head:]) - x[0]) > 0.05]
    # Most laps wrong: nothing to trust in the whole session
    for x in laps if len(wrong) > len(laps) / 2 else wrong:
        x[head:] = [None] * (len(x) - head)


def finish(key, riders, only=None):
    """Session ready to be stored; None without laps. only: riders kept, once the gaps to the real leader are known."""
    race = key in RACES
    if race:
        add_gaps(riders)
    riders = {n: r for n, r in riders.items() if (r.get("laps") if race else any(r.get("runs") or [])) and (only is None or n in only)}
    if not riders:
        return None
    names = merge_dead([x for r in riders.values() for x in (r["laps"] if race else [y for run in r["runs"] for y in run])], 3 if race else 1)
    laps = [x[3:] for r in riders.values() for x in r["laps"]] if race else [x[1:] for r in riders.values() for run in r["runs"] for x in run]
    cuts, count = split_cuts(laps), max(map(len, laps))
    drop_wrong_splits(riders, race)
    return {"splits": count, **({"cuts": cuts} if cuts else {}), **({"names": names} if names else {}), "riders": riders}


def signature(x):
    return hashlib.md5(json.dumps(x, sort_keys=True).encode()).hexdigest()[:10]


class Round:
    """File of a round, written by update_offroad.py."""

    def __init__(self, year, cat, r):
        self.path = rounds_path(year, cat, r["code"])
        self.old = load_json(self.path, {})
        self.year, self.cat, self.r, self.code = year, cat, r, r["code"]
        g = self.old.get("globals") or {}
        self.sessions = dict((g.get("STATIC_EVENT_DATA") or {}).get(self.code) or {})
        self.timing = dict((g.get("EVENT_TIMING_DATA") or {}).get(self.code) or {})
        self.live = set(self.old.get("live") or [])
        self.failed = False

    def fresh(self, key, sig=None):
        """Already read and unchanged; everything is read once more when the round is closed."""
        t = self.timing.get(key)
        return bool(t and not closed(self.r) and (t.get("final") if sig is None else t.get("sig") == sig))

    def put(self, key, found, sig, **extra):
        if not found:
            return
        before = self.timing.get(key) or {}
        final = before.get("sig") == sig or closed(self.r)
        self.timing[key] = {**extra, **found, "sig": sig, **({"final": True} if final else {})}

    def save(self):
        if not self.timing and not self.sessions:
            return False
        g = dict(self.old.get("globals") or {})
        g["STATIC_EVENT_DATA"] = {self.code: self.sessions}
        g["EVENT_TIMING_DATA"] = {self.code: self.timing}
        doc = {"year": self.year, "cls": self.cat, "short": self.code, "version": 1, "complete": False, "updated": None, **self.old, "globals": g}
        doc.pop("live", None)
        if self.live:
            doc["live"] = sorted(self.live)
        # Two weeks after the race a session that still cannot be read is given up
        if closed(self.r) and (not self.failed or date.fromisoformat(self.r["date"]) + timedelta(days=14) < TODAY):
            doc["timing"] = "complete"
        if doc == self.old:
            return False
        doc["updated"] = rome_now()
        write_json_if_changed(self.path, doc)
        return True


def rounds_to_read(cat, year, force):
    calendar = (calendar_io.load_calendar(year).get("series") or {}).get(cat) or []
    out = []
    for r in calendar:
        if not r.get("code") or not r.get("date") or date.fromisoformat(r["date"]) - timedelta(days=2) > TODAY:
            continue
        doc = Round(year, cat, r)
        if force or doc.old.get("timing") != "complete":
            out.append(doc)
    return out, calendar


# ----------------------------------------------------------------- MXGP/MX2 --

def mx_positions(page):
    """Lap Chart -> {number: [position at the first crossing, lap 1, lap 2, ...]}."""
    out, width = {}, 0
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", re.sub(r"<select.*?</select>", "", page, flags=re.S), re.S | re.I):
        c = [x for x in re.split(r"\x00", re.sub(r"<t[dh][^>]*>", "\x00", tr))[1:]]
        c = [re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", x))).strip() for x in c]
        if "P/L" in c:
            width = len([x for x in c if x == "P/L" or re.match(r"^\d+\.$", x)])
        elif width and c and re.match(r"^\d+\.$", c[0]):
            pos = int(c[0][:-1])
            for i, number in enumerate(c[1:width + 1]):
                if number.isdigit():
                    row = out.setdefault(number, [None] * width)
                    row[i] = pos
    return out


def mx_laps(page):
    """Analysis -> {number: [[lap, s1, s2, s3, s4], ...]}."""
    out = {}
    for number, block in re.findall(r"<b>(\d+) [^<]*</b>(.*?)(?=<b>\d+ |$)", page, re.S):
        laps = []
        for tr in block.split("<tr"):
            t = [seconds(x) for x in re.findall(r"\d+:\d\d\.\d{3}", tr)]
            if len(t) > 1 and t[0]:
                # The last lap may miss a sector: which one is not written, so all are left out
                laps.append([t[0], *(t[1:] if len(t) == 5 else [None] * 4)])
        out[number] = laps
    return out


def read_mx(doc, event):
    """Laps of the sessions whose classification is new or has changed."""
    todo = {}
    for label, key in MX_SESSIONS.items():
        rows = doc.sessions.get(key)
        if rows and not doc.fresh(key, signature(rows)):
            todo[label] = key
    if not todo:
        return
    page = MxSite()
    if not page.open(doc.year, MX[doc.cat]):
        doc.failed = True
        return
    page.select("SelectEvent", event)
    available = {label: v for v, label in page.options("SelectRace")}
    for label, key in todo.items():
        if label not in available:
            continue
        rows = {str(x.get("number")): x for x in doc.sessions[key]}
        try:
            page.select("SelectRace", available[label])
            chart = {}
            if key in RACES:
                page.select("SelectResult", "2")
                chart = mx_positions(page.page)
            page.select("SelectResult", "3")
            laps = mx_laps(page.page)
        except OSError as e:
            print(f"  {doc.cat} {doc.year} {doc.code} {label}: {e}")
            doc.failed = True
            continue
        riders = {}
        for number, x in rows.items():
            if key not in RACES:
                riders[x["rider"]] = {"runs": [laps.get(number) or []]}
                continue
            pos = chart.get(number) or []
            riders[x["rider"]] = {k: v for k, v in {
                "laps": [[t[0], pos[i + 1] if i + 1 < len(pos) else None, *t[1:]] for i, t in enumerate(laps.get(number) or [])],
                "start": pos[0] if pos else None, "total": seconds(x.get("time")), "n": x.get("laps")}.items() if v is not None}
        if key in RACES:  # the last lap of the chart is the finishing order
            last = max((len(r["laps"]) for r in riders.values()), default=0)
            for x in rows.values():
                own = riders[x["rider"]]["laps"]
                if last and len(own) == last and own[-1][1] is None:
                    own[-1][1] = x["pos"]
        doc.put(key, finish(key, riders), signature(doc.sessions[key]))


def update_mx(cat, year, force):
    docs, calendar = rounds_to_read(cat, year, force)
    if not docs:
        return 0
    site = MxSite()
    if not site.open(year, MX[cat]):
        print(f"  {cat} {year}: season not on results.mxgp.com")
        return 0
    events = site.options("SelectEvent")[::-1]
    ids = {place_key(t): v for v, t in events}

    def work(doc):
        event = ids.get(place_key(doc.r["name"])) or (events[doc.r["round"] - 1][0] if len(events) == len(calendar) else None)
        if not event:
            return False
        try:
            read_mx(doc, event)
        except OSError as e:
            print(f"  {cat} {year} {doc.code}: {e}")
            doc.failed = True
        return doc.save()
    with ThreadPoolExecutor(4) as pool:
        return sum(pool.map(work, docs))


# --------------------------------------------------------------- Supercross --

def sx_key(title, cat, both):
    """Session of a title of the event page: (key, run, group); None when it is not of this class."""
    t = re.sub(r"\s+", " ", title)
    low = t.lower()
    if not re.search(rf"\b{SX[cat][1][:3]}\b", t) or "ktm" in low or "results" in low:
        return None
    coast = {"sx250e": "east", "sx250w": "west"}.get(cat)
    named = re.findall(r"east|west", low)
    if both and coast and len(set(named)) == 1 and named[0] != coast:
        return None
    if re.search(r"last chance|lcq", low):
        return "lcq", 1, None
    group = (re.search(r"group ([a-d])", low) or [None, None])[1]
    group = group.upper() if group else "Overflow" if "overflow" in low else None
    number = int((re.search(r"(?:#|\s)(\d)$", low) or [0, 1])[1])
    if "practice" in low:
        return "fp", number, group
    if "quali" in low:
        return "q", number, group
    if "race #" in low:
        return f"main{number}", 1, None
    if "main" in low or "showdown" in low:
        return "race", 1, None
    if "heat" in low or named:  # "250 West" alone is a heat too (Philadelphia 2025)
        return f"heat{1 if both and named else number}", 1, None
    return None


def sx_sessions(event):
    """[(title, id)] of the sessions of an event."""
    html = http(f"{SX_OFFICIAL}/results/?p=view_event&id={event}", as_json=False)
    out = {}
    for sid, title in re.findall(r'href="/results/\?p=view_race_result&(?:amp;)?id=(\d+)"[^>]*>(.*?)</a>', html, re.S):
        title = re.sub(r"\s+", " ", re.sub(r"<[^>]+>|-->", " ", title)).strip()
        if title:
            out.setdefault(sid, title)
    return [(t, sid) for sid, t in out.items()]


def sx_result(sid):
    """Classification and laps of a session: [{id, pos, number, name, bike, team, total, n, best, holeshot, laps}]."""
    page = http(f"{SX_OFFICIAL}/results/?p=view_race_result&id={sid}", as_json=False)
    laps = {}
    for driver, block in re.findall(r"racerLaps\[(\d+)\] = \{(.*?)(?=racerLaps\[\d+\] = \{|</script>|\Z)", page, re.S):
        rows = []
        for b in re.split(r"'lapNum' : ", block)[1:]:
            n = re.match(r"'(\d+)'", b)
            pos, sec = re.search(r"'pos' : '(\d*)'", b), re.search(r"'time' : '([\d.]*)'", b)
            if n and pos and sec:
                rows.append((int(n[1]), int(pos[1] or 0) or None, round(float(sec[1] or 0), 3),
                             [round(float(x), 3) if x and float(x) > 0 else None for x in re.findall(r"\{'sector' : '\d+', 'time' : '([\d.]*)'", b)]))
        laps[driver] = sorted(rows)
    out = []
    for driver, tr in re.findall(r'<tr[^>]*data-driver-id="(\d+)"[^>]*>(.*?)</tr>', page, re.S):
        c = cells_of(tr)
        if len(c) < 9:
            continue
        total = re.match(r"^(\d+)/(?:(\d+):)?(?:(\d+):)?(\d+\.\d+)$", c[6])
        make = re.search(r"/manufacturers/[^\"]*?/([a-z0-9_-]+)\.\w+\"", tr)
        parts = [int(x) for x in total.groups()[1:3] if x] if total else []
        out.append({"pos": int(c[0]) if c[0].isdigit() else None, "number": c[1], "name": re.sub(r"\s+(Holeshot|DQ|DNS|DNF)\b", "", c[3], flags=re.I),
                    "bike": make and make_name(make[1].upper() if len(make[1]) < 4 else make[1].capitalize()), "team": sx_team(c[8]),
                    "status": c[4], "holeshot": bool(re.search(r"Holeshot", c[3], re.I)), "laps": laps.get(driver) or [],
                    "total": round(sum(v * 60 ** (len(parts) - i) for i, v in enumerate(parts)) + float(total[4]), 3) if total else None,
                    "n": int(total[1]) if total else None})
    return out


def sx_name(s):
    """'ELI TOMAC' -> 'Eli Tomac', 'RJ HAMPSHIRE' -> 'RJ Hampshire'."""
    keep = {"AJ", "CJ", "DJ", "JC", "JD", "JJ", "JT", "MJ", "PJ", "RJ", "TJ", "TJ", "II", "III"}
    return rider_name(" ".join(w if w in keep else "-".join(p.capitalize() for p in w.split("-")) for w in s.split(" ")))


def fmt(sec):
    m = int(sec // 60)
    return f"{m}:{sec - m * 60:06.3f}" if m else f"{sec:.3f}"


def sx_classification(key, found):
    """Rows in the layout of update_offroad.py for a session mxgpresults.com does not have (yet)."""
    if key not in RACES:
        best = {}
        for x in found:
            t = min((sec for n, _, sec, _ in x["laps"] if n and sec > 20), default=None)
            if t and (x["rider"] not in best or t < best[x["rider"]][0]):
                best[x["rider"]] = (t, x)
        rows = [{"rider": n, "number": x["number"], "bike": x["bike"], "time": fmt(t), "status": "Classified"}
                for n, (t, x) in sorted(best.items(), key=lambda a: a[1][0])]
        return [{"pos": i, **{k: v for k, v in r.items() if v}} for i, r in enumerate(rows, 1)]
    rows = []
    for x in found:
        row = {"pos": x["pos"], "number": x["number"], "rider": x["rider"], "bike": x["bike"], "time": x["status"], "laps": x["n"], "status": "Classified"}
        if key == "race":
            row["pts"] = SX_MAIN[x["pos"] - 1] if x["pos"] and x["pos"] <= len(SX_MAIN) else 0
        rows.append({k: v for k, v in row.items() if v is not None and v != ""})
    return rows


def read_sx(doc, links, names, region, shared):
    both = any(re.search(r"\bEast\b.*\bWest\b|\bWest\b.*\bEast\b", t) for t, _ in links) or \
        len({c for t, _ in links for c in re.findall(r"^250 (East|West)\b", t)}) == 2
    groups = {}
    for title, sid in links:
        found = sx_key(title, doc.cat, both)
        if found:
            groups.setdefault(found[0], []).append((found[1], found[2], sid))
    triple = "main1" in groups
    for key, parts in groups.items():
        if doc.fresh(key) and len(parts) == len(doc.timing[key].get("pdf") or []):
            continue
        rows = []
        try:
            for run, group, sid in sorted(parts, key=lambda p: (p[0], p[1] or "")):
                if sid not in shared:
                    shared[sid] = sx_result(sid)
                rows += [{**x, "run": run, "group": group, "rider": names.get(sx_name(x["name"]), x["number"])} for x in shared[sid]]
        except OSError as e:
            print(f"  {doc.cat} {doc.year} {doc.code} {key}: {e}")
            doc.failed = True
            continue
        # The classification of the round says who is who: riders of this coast in a Showdown, one spelling
        official = doc.sessions.get(key) if key not in doc.live else None
        if official:
            unmatched = {str(o.get("number")): o["rider"] for o in official if o["rider"] not in {x["rider"] for x in rows}}
            for x in rows:
                other = unmatched.get(x["number"])
                if other and plain(other)[-5:] == plain(x["rider"])[-5:] or other and (plain(other).startswith(plain(x["rider"])) or plain(x["rider"]).startswith(plain(other))):
                    x["rider"] = other
        only = None if not both else {o["rider"] for o in official} if official else region
        if not any(len(x["laps"]) > 1 for x in rows):
            continue
        if not doc.sessions.get(key) or key in doc.live:
            doc.sessions[key] = sx_classification(key, [x for x in rows if only is None or x["rider"] in only])
            doc.live.add(key)
        riders = {}
        for x in rows:
            laps = [(p, sec, s) for n, p, sec, s in x["laps"] if n and sec > 0]
            if key in RACES:
                gate = next((p for n, p, _, _ in x["laps"] if n == 0), None)
                if x["total"] is None and x["n"] is None and not laps:
                    continue
                riders[x["rider"]] = {k: v for k, v in {"laps": [[sec, p, *s] for p, sec, s in laps], "gate": gate, "holeshot": x["holeshot"] or None,
                                                        "total": x["total"], "n": x["n"]}.items() if v is not None}
            else:
                r = riders.setdefault(x["rider"], {"runs": [], **({"group": x["group"]} if x["group"] else {})})
                while len(r["runs"]) < x["run"]:
                    r["runs"].append([])
                r["runs"][x["run"] - 1] = [[sec, *s] for _, sec, s in laps]
        # Splits are as many in every lap of a session, empty where the transponder was not read
        width = max((len(x[3]) for y in rows for x in y["laps"]), default=0)
        for r in riders.values():
            for lap in (r.get("laps") or []) + [a for run in r.get("runs") or [] for a in run]:
                head = 2 if key in RACES else 1
                lap += [None] * (width - len(lap) + head)
        doc.put(key, finish(key, riders, only), signature(riders),
                pdf=[[" ".join(filter(None, ("Results" if len(parts) == 1 else f"Session {run}" if key not in RACES else "Results",
                                             group and (group if group == "Overflow" else f"group {group}")))), sid]
                     for run, group, sid in sorted(parts, key=lambda p: (p[0], p[1] or ""))])
    if both and doc.cat != "sx450":
        doc.old.setdefault("format", "East/West Showdown")
    elif triple:
        doc.old.setdefault("format", "Triple Crown")


def update_sx(cat, year, force, shared):
    docs, calendar = rounds_to_read(cat, year, force)
    if not docs or year < 2025:
        return 0
    if "events" not in shared:
        shared["events"] = sx_event_ids()
    # One spelling per rider, the one of the classifications of the season
    known = [(x["rider"], x.get("number")) for r in calendar if r.get("code")
             for rows in Round(year, cat, r).sessions.values() for x in rows]
    if year == calendar_io.series_season(cat):
        known += [(x["name"], x.get("number")) for x in load_json(os.path.join(DATA, "standings_latest.json"), {}).get(cat) or []]
    names = Names(known)
    region = {names.get(*x) for x in known}

    def work(doc):
        event = event_of(shared["events"], doc.r["date"])
        if not event:
            return False
        try:
            if ("event", event) not in shared:
                shared[("event", event)] = sx_sessions(event)
            read_sx(doc, shared[("event", event)], names, region, shared)
        except OSError as e:
            print(f"  {cat} {year} {doc.code}: {e}")
            doc.failed = True
        return doc.save()
    with ThreadPoolExecutor(4) as pool:
        return sum(pool.map(work, docs))


# --------------------------------------------------------------------- main --

def write_index(cat, year):
    """index.json: rounds and rounds with results, read by js/event_round_data.js."""
    folder = os.path.join(DATA, "rounds", str(year), cat)
    if not os.path.isdir(folder):
        return
    have = set()
    for f in os.listdir(folder):
        if f != "index.json":
            doc = load_json(os.path.join(folder, f), {})
            if any(((doc.get("globals") or {}).get("STATIC_EVENT_DATA") or {}).get(doc.get("short"), {}).values()):
                have.add(doc["short"])
    order = [r["code"] for r in (calendar_io.load_calendar(year).get("series") or {}).get(cat) or [] if r.get("code")]
    write_json_if_changed(os.path.join(folder, "index.json"), {"year": year, "cls": cat, "globals": GLOBALS, "rounds": order,
                                                               "withResults": [c for c in order if c in have]})


def main(years=(), force=False, cats=CATS):
    season, shared, changed = calendar_io.load_season(), {}, 0
    for cat in cats:
        for year in years or (calendar_io.series_season(cat, season),):
            try:
                n = update_mx(cat, year, force) if cat in MX else update_sx(cat, year, force, shared)
                changed += n
                print(f"✓ {cat} {year}: laps of {n} rounds updated")
            except Exception as e:  # noqa: BLE001
                print(f"⚠ {cat} {year}: {e!r} (previous data kept)")
            write_index(cat, year)
    # Always: also the classifications written by update_offroad.py change the numbers of the page
    subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "build_round_files.js"), "--offroad"], check=True)
    return changed


if __name__ == "__main__":
    args = sys.argv[1:]
    main([int(a) for a in args if a.isdigit()], "--force" in args, [a for a in args if a in CATS] or CATS)
