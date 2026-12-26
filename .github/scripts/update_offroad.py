#!/usr/bin/env python3
"""
Motocross and Supercross: MXGP, MX2, AMA Supercross 450SX, 250SX East, 250SX West.

Writes, for every season asked for:
  data/rounds/<year>/<cat>/<CODE>.json  every session of every round (same layout as the other
                                        championships: globals.STATIC_EVENT_DATA[CODE][session])
  data/calendars/<year>.json            rounds with date, circuit, country and code
  standings with the points of every round, manufacturers and teams: data/standings_latest.json
  for the season in progress, data/<cat>/<year>.json for the past ones
  data/sx_manufacturers/<year>.json     official Supercross Manufacturers Championship (450 + 250 together, 2026 onwards)

Free public sources, no key:
  results.mxgp.com            official MXGP/MX2 timing: sessions, championship, manufacturers, teams
  mxgpresults.com             calendars, circuits, MXGP/MX2 entry list, Supercross results and standings
  results.supercrosslive.com  official Supercross timing: points of every round, entry lists (teams)
Every source is optional: when one fails the data already saved is kept. A round is read again
until it is complete, so a run without new races makes only a few requests.

Usage: update_offroad.py            season in progress of each championship (workflow)
       update_offroad.py 2025 2024  past seasons (backfill_series.py)
"""
import difflib
import json
import os
import re
import sys
import unicodedata
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from html import unescape
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
from update_series import UA, _cells, http, load_json, parse_mx_calendar, parse_mx_standings, write_json_if_changed  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
MXR = "https://mxgpresults.com"
MX_OFFICIAL = "https://results.mxgp.com/reslists.aspx"
SX_OFFICIAL = "https://results.supercrosslive.com"
TODAY = datetime.now(timezone.utc).date()

MX = {"mxgp": "9", "mx2": "7"}                       # class id on results.mxgp.com
SX = {"sx450": ("", "450"), "sx250e": ("250sxe", "250 East"), "sx250w": ("250sxw", "250 West")}
CATS = (*MX, *SX)

MX_RACE = [25, 22, 20, 18, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
MX_QUALI = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
SX_MAIN = [25, 22, 20, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
MX_SESSIONS = {"Free Practice": "fp", "Time Practice": "tp", "Qualifying Race": "qr", "Warm-up": "wup",
               "Grand Prix Race 1": "race1", "Grand Prix Race 2": "race2"}
MAKES = {"HON": "Honda", "KAW": "Kawasaki", "YAM": "Yamaha", "HUS": "Husqvarna", "GAS": "GASGAS", "DUC": "Ducati",
         "BET": "Beta", "FAN": "Fantic", "TRI": "Triumph", "SUZ": "Suzuki", "STA": "Stark"}
CODES = {"argentina": "ARG", "patagoniaargentina": "ARG", "andalucia": "AND", "switzerland": "SUI", "sardegna": "SAR", "trentino": "TRE",
         "germany": "GER", "southafrica": "RSA", "greatbritain": "GBR", "czechrepublic": "CZE", "flanders": "FLA",
         "netherlands": "NED", "turkey": "TUR", "china": "CHN", "turkiye": "TUR", "castillalamancha": "CLM", "westnusatenggara": "WNT",
         "anaheim1": "A1", "anaheim2": "A2", "sandiego": "SD", "sanfrancisco": "SF", "sanantonio": "SA", "stlouis": "STL",
         "eastrutherford": "ERU", "saltlakecity": "SLC", "philadelphia": "PHI", "indianapolis": "IND"}


# ------------------------------------------------------------------ helpers --

def plain(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]", "", s)


def place_key(name):
    """'Grand Prix of The Netherlands', 'Sardegna (Italy)' -> 'netherlands', 'sardegna'."""
    s = re.sub(r"\(.*?\)|\bGrand Prix of\b|\bThe\b|\bRep\. of\b", " ", str(name or ""), flags=re.I)
    return {"turkey": "turkiye"}.get(plain(s), plain(s))


def code_of(name, used):
    key = place_key(name)
    code = CODES.get(key) or CODES.get(plain(name)) or key[:3].upper()
    base, n = code, 2
    while code in used:
        code = f"{base[:2]}{n}"
        n += 1
    used.add(code)
    return code


def rider_name(s):
    """'Herlings, Jeffrey' -> 'Jeffrey Herlings'; 'R.j. Hampshire' -> 'RJ Hampshire'; 'Mcadoo' -> 'McAdoo'."""
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    if "," in s:
        last, first = s.split(",", 1)
        s = f"{first.strip()} {last.strip()}"
    s = re.sub(r"^([A-Z])\.\s?([a-zA-Z])\.", lambda m: (m[1] + m[2]).upper(), s)
    s = " ".join(w.capitalize() if len(w) > 3 and w.isupper() else w for w in s.split(" "))
    return re.sub(r"\bMc([a-z])", lambda m: "Mc" + m[1].upper(), s)


class Names:
    """One spelling per rider in a season, whatever the source writes ('Herlings, J.',
    'Josh' and 'Joshua Cartwright'): same full name, or same number, surname and initial."""

    def __init__(self, known=()):
        self.full, self.short = {}, {}
        for name, number in known:
            self.get(name, number)

    def get(self, name, number):
        name = rider_name(name)
        words = name.split(" ")
        full = plain(name)
        short = (re.sub(r"\D", "", str(number or "")), plain(words[-1]), full[:1])
        found = self.full.get(full) or (self.short.get(short) if short[0] else None)
        if not found:
            found = name
        self.full.setdefault(full, found)
        if short[0]:
            self.short.setdefault(short, found)
        return found


CAPS = {"RED", "BULL", "TEAM", "BETA", "MOTO", "ONLY", "BOLT", "RACING"}


def team_name(s):
    """Official lists mix capitals and lower case: 'RED BULL KTM FACTORY RACING'."""
    s = re.sub(r"\s+", " ", str(s or "")).strip(" -")
    return " ".join(w.capitalize() if w.isupper() and w.isalpha() and w != "TEDDY" and (len(w) > 4 or w in CAPS) else w for w in s.split(" "))


# The entry lists of Supercross are filled in by hand: one name for each of the main teams
SX_TEAMS = [(r"star\b.*yamaha|yamaha.*\bstar\b", "Monster Energy Yamaha Star Racing"),
            (r"pro circuit", "Monster Energy Pro Circuit Kawasaki"), (r"^monster energy kawasaki", "Monster Energy Kawasaki"),
            (r"quad ?lock", "Quad Lock Honda"), (r"club ?mx", "ClubMX Yamaha"), (r"hrc", "Honda HRC Progressive"),
            (r"rockstar.*husq", "Rockstar Energy Husqvarna"), (r"rockstar.*gas ?gas", "Rockstar Energy GASGAS"),
            (r"troy lee.*ducati", "Troy Lee Designs Red Bull Ducati"), (r"troy lee.*gas ?gas", "Troy Lee Designs Red Bull GASGAS"),
            (r"red ?bull.*ktm", "Red Bull KTM Factory Racing"), (r"triumph", "Triumph Racing Factory Team"),
            (r"ecstar|progressive.*suzuki|hep\b", "Progressive Ecstar Suzuki"), (r"twisted tea", "Twisted Tea Suzuki"),
            (r"phoe?nix", "Phoenix Racing Honda"), (r"bar ?x", "Toyota Redlands BarX"), (r"tedder", "Team Tedder Racing"),
            (r"solitaire|nanoxtreme", "Team Solitaire Yamaha"), (r"prmx|partzilla", "Partzilla PRMX Racing"),
            (r"mx6", "MX6 Racing"), (r"mcginley|privateer", "McGinley Clinic Privateer Program"), (r"gizmo", "Gizmo Racing Yamaha"),
            (r"\bslr\b", "SLR Honda"), (r"kmr", "Champion Tool Storage KMR KTM"), (r"dbd ?racing|wmr ktm", "Dirt Legal DBD Racing WMR KTM"),
            (r"friesen", "Grindstone Friesen Group Kawasaki"), (r"madd parts", "Madd Parts Kawasaki"), (r"next level", "Next Level Racing"),
            (r"storm lake", "Storm Lake Honda"), (r"\bbeta\b", "Liqui Moly Beta Factory Racing"), (r"\bisrt\b", "ISRT Kawasaki"),
            (r"dirt bike depot", "The Dirt Bike Depot"), (r"aeo", "AEO Powersports KTM Racing"), (r"rides unlimited", "Rides Unlimited KTM")]


def sx_team(s):
    low = str(s or "").lower().strip()
    return next((name for rx, name in SX_TEAMS if re.search(rx, low)), team_name(str(s or "").split(",")[0]) or None)


def make_name(s):
    s = str(s or "").strip()
    return MAKES.get(s.upper()[:3], s if s.upper() != "GASGAS" else "GASGAS") if s else None


def iso_day(day, month, year):
    return datetime.strptime(f"{int(day)} {month[:3].title()} {year}", "%d %b %Y").date().isoformat()


def rounds_path(year, cat, code):
    return os.path.join(DATA, "rounds", str(year), cat, f"{code}.json")


def sessions_of(year, cat, code):
    doc = load_json(rounds_path(year, cat, code), {})
    return doc, (doc.get("globals", {}).get("STATIC_EVENT_DATA", {}) or {}).get(code) or {}


def rome_now():
    return datetime.now(ZoneInfo("Europe/Rome")).strftime("%Y-%m-%d %H:%M")


def save_round(year, cat, code, sessions, complete, extra=None):
    """Classifications of a round. Laps and numbers (update_offroad_events.py) and the sessions only
    that script has found stay in the file; "live" lists the classifications this one replaces."""
    old, stored = sessions_of(year, cat, code)
    doc = {**old, "year": year, "cls": cat, "short": code, "version": 1, "complete": complete, "updated": old.get("updated"),
           **(extra or {}), "globals": {**(old.get("globals") or {}), "STATIC_EVENT_DATA": {code: {**stored, **sessions}}}}
    live = [k for k in doc.pop("live", []) if k not in sessions]
    if live:
        doc["live"] = live
    # Other riders, or the same with another spelling: the laps are read again under these names
    timing = ((old.get("globals") or {}).get("EVENT_TIMING_DATA") or {}).get(code) or {}
    stale = {k for k in sessions if k in timing and {x["rider"] for x in sessions[k]} != {x["rider"] for x in stored.get(k) or []}}
    if stale:
        doc["globals"]["EVENT_TIMING_DATA"] = {code: {k: {x: v for x, v in t.items() if k not in stale or x != "final"} for k, t in timing.items()}}
    if doc != old:
        doc["updated"] = rome_now()
        write_json_if_changed(rounds_path(year, cat, code), doc)


def to_read(year, cat, r):
    """Rounds under way or finished and not complete yet."""
    if not r.get("date") or (date.fromisoformat(r["date"]) - timedelta(days=2)) > TODAY:
        return False
    return not sessions_of(year, cat, r["code"])[0].get("complete")


def closed(r):
    """Late corrections are over: the round is not read again."""
    return date.fromisoformat(r["date"]) + timedelta(days=4) < TODAY


# ------------------------------------------------------------------ MXGP/MX2 --

class MxSite:
    """results.mxgp.com is a form: each choice is sent with the page that offered it."""

    def __init__(self):
        self.page = self.request()

    def request(self, data=None):
        req = urllib.request.Request(MX_OFFICIAL, data=urllib.parse.urlencode(data).encode() if data else None, headers={"User-Agent": UA})
        for attempt in range(2):
            try:
                with urllib.request.urlopen(req, timeout=40) as r:
                    return r.read().decode("utf-8", errors="replace")
            except OSError:
                if attempt:
                    raise
        return ""

    def options(self, name):
        m = re.search(r'<select name="%s".*?>(.*?)</select>' % name, self.page, re.S)
        return [(v, unescape(t).strip()) for v, t in re.findall(r'value="([^"]*)">([^<]*)', m.group(1))] if m else []

    def chosen(self, name):
        m = re.search(r'<select name="%s".*?>(.*?)</select>' % name, self.page, re.S)
        s = m and re.search(r'selected="selected" value="([^"]*)"', m.group(1))
        return s.group(1) if s else ""

    def select(self, name, value):
        if self.chosen(name) == value:
            return
        form = {n: unescape(v) for n, v in re.findall(r'<input type="hidden" name="([^"]+)" id="[^"]*" value="([^"]*)"', self.page)}
        form.update({n: self.chosen(n) for n in ("SelectYear", "SelectCShip", "SelectClass", "SelectEvent", "SelectRace", "SelectResult")})
        form.update({name: value, "__EVENTTARGET": name, "__EVENTARGUMENT": ""})
        self.page = self.request(form)

    def open(self, year, cls):
        self.select("SelectYear", str(year))
        self.select("SelectCShip", "1")
        self.select("SelectClass", cls)
        return self.chosen("SelectYear") == str(year) and self.chosen("SelectClass") == cls

    def table(self):
        """Rows of the results table as dictionaries, keyed by the header (lower case)."""
        rows = []
        for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", re.sub(r"<br\s*/?>", " ", self.page), re.S | re.I):
            cells = [re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", c))).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S | re.I)]
            if len(cells) > 2:
                rows.append(cells)
        head = next((i for i, r in enumerate(rows) if r[0] == "Pos"), None)
        return (rows[head], [r for r in rows[head + 1:] if r[0].isdigit()]) if head is not None else ([], [])


def seconds(t):
    m = re.match(r"^(?:(\d+):)?(\d+):(\d+\.\d+)$", t or "")
    v = (int(m[1] or 0) * 3600 + int(m[2]) * 60 + float(m[3])) if m else 0
    return round(v, 3) or None


def mx_rows(table, sess, names, teams):
    head, body = table
    out = []
    for cells in body:
        r = dict(zip((h.lower().rstrip(".") for h in head), cells))
        pos = int(r["pos"])
        name = names.get(r.get("rider"), r.get("nr"))
        scale = MX_RACE if sess.startswith("race") else MX_QUALI if sess == "qr" else []
        best = r.get("bestlaptime")
        row = {"pos": pos, "number": r.get("nr"), "rider": name, "nat": r.get("nat"), "bike": make_name(r.get("bike")),
               "team": teams.get(name), "laps": int(r.get("laps") or r.get("tot. laps") or 0), "time": r.get("time") or best,
               "gap": r.get("diff. first"), "status": "Classified", "best_lap": best, "best_lap_s": seconds(best), "avg_speed": float(r.get("speed") or 0) or None}
        if scale:
            row["pts"] = scale[pos - 1] if pos <= len(scale) else 0
        out.append({k: v for k, v in row.items() if v is not None})
    return out


def mx_season_page(cid, year):
    """Rounds of a finished season (the calendar page only shows the next one)."""
    html = http(f"{MXR}/{cid}/{year}/", as_json=False)
    out = []
    for tr in re.split(r"<tr[^>]*>", html):
        c = _cells(tr)
        link = re.search(r'href="/%s/%d/([a-z0-9-]+)"' % (cid, year), tr)
        if len(c) >= 3 and c[0].isdigit() and link:
            out.append({"round": int(c[0]), "name": re.sub(r"\s*\(.*\)", "", c[1]), "slug": link[1]})
    return out


def mx_event_ids(site, calendar):
    """code of the round -> event on results.mxgp.com. By name; a round called in another way
    in the calendar (Payerne, Switzerland) takes the event in its place in the season."""
    events = site.options("SelectEvent")[::-1]
    ids = {place_key(t): v for v, t in events}
    names = {place_key(r["name"]) for r in calendar}
    out = {}
    for r in calendar:
        place = events[r["round"] - 1] if 0 < r["round"] <= len(events) else None
        if place and place_key(place[1]) in names and len(events) != len(calendar):
            place = None
        out[r["code"]] = ids.get(place_key(r["name"])) or (place[0] if place else None)
    return out


def mx_countries(cid, year, rounds):
    """Country of the rounds from the earlier seasons: the calendar page does not have it."""
    if all(r.get("country") for r in rounds):
        return
    places = {}
    for y in range(year - 3, year + 1):
        for r in calendar_io.load_calendar(y).get("series", {}).get(cid, []):
            if r.get("country"):
                places[place_key(r["name"])] = places[r.get("circuit") or r["name"]] = r["country"]
    for r in rounds:
        country = r.get("country") or places.get(r.get("circuit") or r.get("location")) or places.get(place_key(r["name"]))
        if country:
            r["country"] = country


def mx_calendar(cid, year, doc, live):
    """Rounds of the season in doc["series"][cid], each with code, date, circuit and country."""
    rounds = doc["series"].get(cid) or []
    if not rounds and not live:
        rounds = mx_season_page(cid, year)
    mx_countries(cid, year, rounds)
    missing = [r for r in rounds if not r.get("circuit") and not r.get("location") or not r.get("date")
               or not r.get("country") and TODAY - timedelta(days=10) <= date.fromisoformat(r["date"]) < TODAY]
    if missing:
        try:
            slugs = {place_key(r["name"]): r["slug"] for r in mx_season_page(cid, year)}
        except OSError:  # no page before the first round
            slugs = {}

        def fill(r):
            slug = r.pop("slug", None) or slugs.get(place_key(r["name"]))
            if not slug:
                return
            try:
                html = http(f"{MXR}/{cid}/{year}/{slug}", as_json=False)
            except OSError:
                return
            m = re.search(r"Round \d+ - \w+, (\w+) (\d+)\w* (\d{4})", html)
            if m and not r.get("date"):
                r["date"] = iso_day(m[2], m[1], m[3])
            m = re.search(r"taking place at ([^<]+?) in ([^<]+?) on ", html)
            if m:
                r["circuit"], r["country"] = unescape(m[1]).strip(), unescape(m[2]).strip()
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(fill, missing))
    used = set()
    out = []
    for r in sorted(rounds, key=lambda x: x["round"]):
        r = {k: v for k, v in r.items() if k != "code"}
        if "location" in r:
            r["circuit"] = r.pop("location")
        out.append({**r, "code": code_of(r["name"], used)})
    doc["series"][cid] = out
    return out


def mx_entry_list(cid, names):
    """rider -> team, from the entry list of the latest round (teams are nowhere in the results)."""
    html = http(f"{MXR}/{cid}/entry-list", as_json=False)
    out = {}
    for t in re.findall(r"<table[^>]*>(.*?)</table>", html, re.S):
        rows = [_cells(r) for r in re.split(r"<tr[^>]*>", t)[1:]]
        if rows and "Team" in rows[0]:
            for c in rows[1:]:
                r = dict(zip(rows[0], c))
                if r.get("Team"):
                    out[names.get(r["Rider"], r["Num."])] = team_name(r["Team"])
    m = re.search(r"Round (\d+).{0,40}?(\d{4})", re.sub(r"<[^>]+>", "", html))
    return out, (int(m[2]) if m else None)


def by_round(cell):
    """'10 25-25 (60)' -> 60; '-' -> 0."""
    m = re.match(r"^(\d+) (\d+)-(\d+)", cell)
    return sum(map(int, m.groups())) if m else 0


def mx_team_of(rider, races, teams):
    """Team of a rider who is not on the latest entry list: the one whose points, race by race, are his.
    races: {(round, race): points}; teams: [(name, {(round, race): points})] of the same make."""
    scored = {k: v for k, v in races.items() if v}
    best = None
    for name, pts in teams:
        same = sum(pts.get(k) == v for k, v in scored.items())
        if len(scored) >= 2 and same >= 2 and same >= 0.75 * len(scored) and (not best or same > best[0]):
            best = (same, name)
    return best[1] if best else None


def update_mx(cid, year, doc, stored, live):
    """-> standings record {riders, constructors, teams} or None."""
    calendar = mx_calendar(cid, year, doc, live)
    names = Names([(r["name"], r.get("number")) for r in stored.get("riders") or []])
    teams = {r["name"]: r["team"] for r in stored.get("riders") or [] if r.get("team")}
    todo = [r for r in calendar if to_read(year, cid, r)]
    if not todo and stored.get("riders") and stored["riders"][0].get("history"):
        return None
    if live:
        try:
            listed, listed_year = mx_entry_list(cid, names)
            if listed_year == year:
                teams.update(listed)
        except Exception as e:  # noqa: BLE001
            print(f"  {cid} entry list: {e}")

    site = MxSite()
    if not site.open(year, MX[cid]):
        print(f"  {cid} {year}: season not on results.mxgp.com")
        return None
    ids = mx_event_ids(site, calendar)

    def read(r):
        """{session: table} of a round. A page of its own: the site refuses some changes of choice."""
        event = ids[r["code"]]
        page = MxSite()
        if not event or not page.open(year, MX[cid]):
            return {}
        page.select("SelectEvent", event)
        out = {}
        for value, label in page.options("SelectRace"):
            if label in MX_SESSIONS:
                try:
                    page.select("SelectRace", value)
                    page.select("SelectResult", "1")
                    out[MX_SESSIONS[label]] = page.table()
                except OSError as e:  # a session the site cannot show
                    print(f"  {cid} {year} {r['code']} {label}: {e}")
        return out

    def attempt(r):
        try:
            return read(r)
        except OSError as e:
            print(f"  {cid} {year} {r['code']}: {e}")
            return None
    with ThreadPoolExecutor(3) as pool:
        tables = list(pool.map(attempt, todo))
    for r, found in zip(todo, tables):
        sessions = {k: rows for k, t in (found or {}).items() if (rows := mx_rows(t, k, names, teams))}
        if sessions:
            save_round(year, cid, r["code"], sessions, closed(r))
    print(f"✓ {cid} {year}: {sum(bool(t) for t in tables)} of {len(todo)} rounds read")

    # Championship: the points of every race, checked against the official total
    site.select("SelectResult", "5")
    head, official = site.table()
    if not official:
        return None
    raced = ("qr", "race1", "race2")
    done = max((r["round"] for r in calendar if any(sessions_of(year, cid, r["code"])[1].get(k) for k in raced)), default=0)
    points = {}
    for r in calendar[:done]:
        for key, rows in sessions_of(year, cid, r["code"])[1].items():
            if key in ("qr", "race1", "race2"):
                for x in rows:
                    points.setdefault(x["rider"], {})[(r["round"] - 1, key)] = x.get("pts") or 0

    def ranking(result):
        """Manufacturers or teams: [(name, points, {(round, race): points})]."""
        if result not in dict(site.options("SelectResult")):
            return []
        site.select("SelectResult", result)
        rows = []
        for c in site.table()[1]:
            races = {}
            for i, cell in enumerate(c[3:]):
                m = re.match(r"^(\d+) (\d+)-(\d+)", cell)
                if m and i < done:
                    races.update({(i, k): int(v) for k, v in zip(("qr", "race1", "race2"), m.groups())})
            rows.append((c[1], int(c[2]), races))
        return rows

    def cumulative(races, total, label):
        run, out = 0, []
        for i in range(done):
            run += sum(v for (k, _), v in races.items() if k == i)
            out.append(run)
        if run != total:
            print(f"  ! {year} {cid} {label}: {run} from the races, {total} official")
        return out

    # The official table leaves out some race winners: the best bike of each race fills the gaps
    best = {}
    for r in calendar[:done]:
        for key, rows in sessions_of(year, cid, r["code"])[1].items():
            if key in ("qr", "race1", "race2"):
                for x in rows:
                    race = best.setdefault(x.get("bike"), {})
                    race[(r["round"] - 1, key)] = max(race.get((r["round"] - 1, key), 0), x.get("pts") or 0)
    makes = []
    for n, p, x in ranking("6"):
        n = make_name(n[:3]) if n[:3].upper() in MAKES else n
        full = {k: x.get(k) or v for k, v in best.get(n, {}).items()}
        if p:
            makes.append({"name": n, "pts": p, "history": cumulative(full, p, n)})
    squads = []
    raw = [(team_name(n), p, x) for n, p, x in ranking("7") if p]
    for name, team in teams.items():  # one spelling: the one of the championship
        close = difflib.get_close_matches(team, [n for n, _, _ in raw], 1, 0.85)
        teams[name] = close[0] if close else team
    for c in official:
        name = names.get(c[2], c[1])
        if name not in teams:
            found = mx_team_of(name, points.get(name, {}), [(n, x) for n, _, x in raw])
            if found:
                teams[name] = found

    riders = []
    for c in official:
        name, total = names.get(c[2], c[1]), int(c[5].split(" ")[0])
        got = points.get(name, {})
        quali = [got.get((i, "qr"), 0) for i in range(done)]
        races = [got.get((i, "race1"), 0) + got.get((i, "race2"), 0) for i in range(done)]
        diff = total - sum(quali) - sum(races)
        if diff:
            print(f"  ! {year} {cid} {name}: {total - diff} from the races, {total} official")
        riders.append({"name": name, "pts": total, "number": c[1], "nat": c[3], "bike": make_name(c[4]), "manufacturer": make_name(c[4]),
                       **({"team": teams[name]} if teams.get(name) else {}),
                       "history": [a + b for a, b in zip(quali, races)], "sprint_pts": sum(quali), "sprint_history": quali,
                       "long_pts": sum(races), "long_history": races, **({"adjustment": diff} if diff else {})})
    for n, p, x in raw:
        # Two squads with the same name (Red Bull KTM): each one is told by its best rider
        same = [r for r in riders if r.get("team") and plain(r["team"]) == plain(n)]
        label = n
        if sum(plain(o[0]) == plain(n) for o in raw) > 1:
            lead = max(same, key=lambda r: sum(points.get(r["name"], {}).get(k) == v for k, v in x.items() if v), default=None)
            label = f"{n} ({lead['name'].split(' ')[-1]})" if lead else n
            if lead:
                same = [lead]
        squads.append({"name": label, "pts": p, "history": cumulative(x, p, label), **({"rider": same[0]["name"]} if same else {})})
    for r in riders:  # riders of a squad with a double name get the full label
        own = [s["name"] for s in squads if s.get("rider") == r["name"]]
        if own and own[0].startswith(r.get("team") or "-"):
            r["team"] = own[0]
    return {"riders": riders, "constructors": makes, "teams": squads}


# ---------------------------------------------------------------- Supercross --

def sx_season_page(cat, year):
    """Rounds raced: [{round, name, circuit, slug}], from the results page of the season."""
    html = http(f"{MXR}/sx/{year}/{SX[cat][0]}", as_json=False)
    out = []
    for tr in re.split(r"<tr[^>]*>", html):
        c = _cells(tr)
        link = re.search(r'href="/sx/%d/([a-z0-9-]+)/' % year, tr)
        small = re.search(r"<small[^>]*>(.*?)</small>", tr, re.S)
        if len(c) >= 3 and c[0].isdigit() and link:
            venue = unescape(re.sub(r"<[^>]+>", "", small.group(1))).strip() if small else None
            name = c[1].replace(venue, "").strip() if venue else c[1]
            out.append({"round": int(c[0]), "name": name, "circuit": venue, "slug": link.group(1)})
    return sorted(out, key=lambda r: r["round"])


def sx_schedule(cat):
    """(year, rounds) of the schedule page: the season in progress or the next one."""
    html = http(f"{MXR}/sx/schedule/{SX[cat][0]}", as_json=False)
    year, rows = parse_mx_calendar(html)
    return year, [{**{k: v for k, v in r.items() if k != "location"}, "circuit": r.get("location")} for r in rows]


SX_KEYS = [(r"overall", "overall"), (r"main event|showdown", "main"), (r"race (\d)", "main{}"), (r"heat", "heat"),
           (r"last chance", "lcq"), (r"combined", "q")]


def sx_page(cat, year, slug):
    """(html, {session: rows}) of a round; sessions of the other coast are left out."""
    html = http(f"{MXR}/sx/{year}/{slug}/" + ("" if cat == "sx450" else "250sx"), as_json=False)
    coast = {"sx250e": "east", "sx250w": "west"}.get(cat)
    out, mine = {}, set()
    for title, table in re.findall(r"<h3[^>]*>(.*?)</h3>(?:(?!<h3).)*?<table[^>]*>(.*?)</table>", html, re.S):
        low = unescape(re.sub(r"<[^>]+>", "", title)).lower()
        found = next(((rx, k, re.search(rx, low)) for rx, k in SX_KEYS if re.search(rx, low)), None)
        rows = [_cells(r) for r in re.split(r"<tr[^>]*>", table)[1:]]
        if not found or not rows or "Rider" not in rows[0]:
            continue
        _, key, m = found
        key = key.format(*m.groups())
        one = re.findall(r"east|west", low)
        if key == "heat":
            key = "heat" + (re.search(r"heat (\d)", low) or [0, "1"])[1]
        if coast and len(one) == 1 and one[0] != coast:
            continue
        parsed = [dict(zip(rows[0], c)) for c in rows[1:] if c and c[0].isdigit()]
        out[key] = parsed
        if coast and one == [coast]:
            mine |= {plain(rider_name(r["Rider"])) for r in parsed}
    both = bool(coast) and "main" in out and bool(re.search(r"East\s*/\s*West Showdown", html))
    return html, out, mine if both else None


def sx_event_ids():
    """date -> event id on the official site (2025 onwards)."""
    html = http(f"{SX_OFFICIAL}/events/", as_json=False)
    out = {}
    for tr in re.split(r"<tr[^>]*>", html):
        link = re.search(r"p=view_event&(?:amp;)?id=(\d+)", tr)
        day = re.search(r"([A-Z][a-z]{2}) (\d+), (\d{4})", tr)
        if link and day:
            out[iso_day(day[2], day[1], day[3])] = link[1]
    return out


def event_of(events, day):
    """Official event of a race day (dates may differ by one day)."""
    days = ((date.fromisoformat(day) + timedelta(days=off)).isoformat() for off in (0, 1, -1))
    return next((events[d] for d in days if d in events), None)


def sx_official_main(cat, event):
    """(title, rows) of the main event on the official site, with the columns of sx_page."""
    html = http(f"{SX_OFFICIAL}/results/?p=view_event&id={event}", as_json=False)
    for link, title in re.findall(r'href="(/results/\?p=view_race_result&(?:amp;)?id=\d+)"[^>]*>(.*?)</a>', html, re.S):
        title = re.sub(r"<[^>]+>|\s+|-->", " ", title).strip()
        if SX[cat][1][:3] not in title or not re.search(r"main event|showdown", title, re.I):
            continue
        rows = []
        for tr in re.split(r"<tr[^>]*>", http(SX_OFFICIAL + unescape(link), as_json=False)):
            c = _cells(tr)
            if len(c) == 9 and c[0].isdigit():
                rows.append({"Pos.": c[0], "Num.": c[1], "Rider": re.sub(r"\s+Holeshot$", "", c[3]).title(), "Time": c[6].split("/")[-1]})
        if rows:
            return title, rows
    return "", []


def sx_entry_list(event, names):
    """rider -> team in one event."""
    html = http(f"{SX_OFFICIAL}/results/?p=view_entry_list&id={event}", as_json=False)
    out = {}
    for tr in re.split(r"<tr[^>]*>", html):
        c = _cells(tr)
        if len(c) == 5 and re.match(r"^\d+", c[0]) and c[4]:
            out[names.get(c[2].title(), c[0])] = sx_team(c[4])
    return out


def sx_official_points(cat, year, events):
    """rider -> (number, total, adjustments, [points per round]), official championship table."""
    latest = max((d for d in events if d.startswith(str(year))), default=None)
    if not latest:
        return []
    html = http(f"{SX_OFFICIAL}/results/?p=view_event&id={events[latest]}", as_json=False)
    m = re.search(r'p=view_series_points&(?:amp;)?id=(\d+)&(?:amp;)?event_id=\d+"[^>]*>\s*(?:<i[^>]*></i>)?\s*%d SX %s Championship' % (year, SX[cat][1]), html)
    if not m:
        return []
    html = http(f"{SX_OFFICIAL}/results/?p=view_series_points&id={m[1]}&event_id={events[latest]}", as_json=False)
    out, head = [], None
    for tr in re.split(r"<tr[^>]*>", html):
        c = _cells(re.sub(r"<!--.*?-->", "", tr, flags=re.S))
        if "RIDER" in c:
            head = c
        elif head and len(c) == len(head) and c[0].isdigit():
            i = head.index("RIDER")
            total, adj = int(c[i + 1]), int(c[i + 2] or 0)
            pts = [int(m.group()) if (m := re.match(r"-?\d+", x)) else 0 for x in c[i + 3:]]
            out.append((c[i], c[i - 2], total, adj, pts))
    return out


def update_sx_manufacturers(year, events, calendar):
    """Official Manufacturers Championship: best 450 plus best 250 rider of each make in every round."""
    latest = max((d for d in events if d.startswith(str(year))), default=None)
    if not latest:
        return
    html = http(f"{SX_OFFICIAL}/results/?p=view_event&id={events[latest]}", as_json=False)
    m = re.search(r'p=view_series_points&(?:amp;)?id=(\d+)&(?:amp;)?event_id=\d+"[^>]*>\s*(?:<i[^>]*></i>)?\s*%d SX Manufacturers Championship' % year, html)
    if not m:
        return
    html = http(f"{SX_OFFICIAL}/results/?p=view_series_points&id={m[1]}&event_id={events[latest]}", as_json=False)
    rows = []
    for block in html.split('<div class="manufacturer">')[1:]:
        head, *cells = block.split('style="margin: 0; padding: 0;"')  # one cell per round
        text = [c for c in _cells(head) if c]
        if len(text) < 2 or not text[1].isdigit():
            continue
        rounds = []
        for cell in cells[:len(calendar)]:
            total = re.search(r"<b>\s*(\d+)\s*</b>", cell)
            entry = {"pts": int(total[1]) if total else 0}
            for cls, rider, pts in re.findall(r"<u>(450|250)</u>.*?</sup>\s*\S+\s+(.*?)<br.*?\((\d+) pts\)", cell, re.S):
                entry[cls] = {"rider": unescape(rider).strip(), "pts": int(pts)}
            rounds.append(entry)
        name, total = make_name(text[0]), int(text[1])
        if sum(r["pts"] for r in rounds) != total:
            print(f"  ! {year} manufacturers, {name}: {sum(r['pts'] for r in rounds)} from the rounds, {total} official")
        rows.append({"name": name, "pts": total, "rounds": rounds})
    if any(r["pts"] for r in rows):
        path = os.path.join(DATA, "sx_manufacturers", f"{year}.json")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        write_json_if_changed(path, {"season": year, "rounds": [r["code"] for r in calendar],
                                     "manufacturers": [r for r in rows if r["pts"]]}, indent=None)


def update_sx(cat, year, doc, stored, live, shared):
    try:
        listed = sx_season_page(cat, year)
    except OSError:  # no page before the first round
        listed = []
    if live:
        page_year, planned = sx_schedule(cat)
        if page_year == year and planned:
            slugs = {place_key(r["name"]): r["slug"] for r in listed}
            listed = [{**r, "slug": slugs.get(place_key(r["name"]))} for r in planned]
    known = {r["name"]: r for r in doc["series"].get(cat) or [] if str(r.get("date")).startswith(str(year))}
    if not listed:
        return None
    used, calendar = set(), []
    for r in listed:
        r = {**r, "code": code_of(r["name"], used), "country": "United States"}
        r["date"] = r.get("date") or known.get(r["name"], {}).get("date")
        calendar.append(r)

    html = http(f"{MXR}/sx/standings/{SX[cat][0]}", as_json=False)
    m = re.search(r'<section[^>]*id="%d"[^>]*>(.*?)</section>' % year, html, re.S)
    table = parse_mx_standings(m.group(1))[0] if m else []
    names = Names([(r["name"], r.get("number")) for r in table])
    region = {names.get(r["name"], r.get("number")) for r in table}

    if "events" not in shared:
        try:
            shared["events"] = sx_event_ids()
        except Exception as e:  # noqa: BLE001
            print(f"  supercrosslive.com: {e}")
            shared["events"] = {}
    events = shared["events"]
    fetched = 0
    for r in calendar:
        if not r.get("slug") or (r["date"] and not to_read(year, cat, r)):
            continue
        html, sessions, mine = sx_page(cat, year, r["slug"])
        fetched += 1
        if not r["date"]:
            d = re.search(r"Round \d+</strong>[^<]*?- \w+ (\d+)\w* of (\w+)", html) or re.search(r"on \w+ (\d+)\w* of (\w+) %d" % year, html)
            r["date"] = iso_day(d[1], d[2], year) if d else None
        if r["date"] and closed(r) and "main" not in sessions and "main1" not in sessions and event_of(events, r["date"]):
            title, rows = sx_official_main(cat, event_of(events, r["date"]))  # missing on the results page
            if rows:
                sessions["main"] = rows
                if cat != "sx450" and re.search(r"showdown|east.*west", title, re.I):
                    mine = set()
        out = {}
        for key, rows in sessions.items():
            clean = []
            for x in rows:
                name = names.get(x["Rider"], x.get("Num."))
                if mine is not None and plain(rider_name(x["Rider"])) not in mine and name not in region:
                    continue
                pos, time = int(x["Pos."]), x.get("Time") or x.get("Results")
                out_of = time in ("DNS", "DQ", "DSQ")
                clean.append({k: v for k, v in {"pos": None if out_of else pos, "number": x.get("Num.", "").lstrip("#"), "rider": name,
                                                "bike": make_name(x.get("Bike")), "time": time, "status": time if out_of else "Classified"}.items() if v is not None})
            out[key] = clean
        final = "overall" if "overall" in out else "main"
        if out.get(final):
            out["race"] = out.pop(final)
            for x in out["race"]:
                p = x.get("pos")
                x["pts"] = SX_MAIN[p - 1] if p and p <= len(SX_MAIN) else 0
        if out and r["date"]:
            triple = "main1" in out
            save_round(year, cat, r["code"], out, closed(r) and bool(out.get("race")),
                       {"format": "Triple Crown" if triple else "East/West Showdown" if mine is not None else "Main Event"})
    print(f"✓ {cat} {year}: {fetched} rounds read")
    for r in calendar:
        r.pop("slug", None)
        fmt = sessions_of(year, cat, r["code"])[0].get("format")
        if fmt and fmt != "Main Event":
            r["format"] = fmt
    doc["series"][cat] = [{k: v for k, v in r.items() if v} for r in calendar if r.get("date")]
    calendar = doc["series"][cat]
    # A main event known only from the live timing waits for the standings of the same round
    def raced(r):
        doc, sessions = sessions_of(year, cat, r["code"])
        return sessions.get("race") and "race" not in doc.get("live", [])
    done = max((r["round"] for r in calendar if raced(r)), default=0)
    if not table or not done:
        return None

    if cat == "sx450":
        try:
            update_sx_manufacturers(year, events, calendar)
        except Exception as e:  # noqa: BLE001
            print(f"  official manufacturers: {e} (previous data kept)")

    # Points of every round: official table when published, else from the finishing positions
    official = {}
    try:
        official = {names.get(n, num): (num, total, adj, pts) for n, num, total, adj, pts in sx_official_points(cat, year, events)}
    except Exception as e:  # noqa: BLE001
        print(f"  {cat} official points: {e}")
    points, bikes, numbers = {}, {}, {}
    for i, r in enumerate(calendar[:done]):
        for key, rows in sessions_of(year, cat, r["code"])[1].items():
            for x in rows:
                if x.get("bike"):
                    bikes.setdefault(x["rider"], x["bike"])
                numbers.setdefault(x["rider"], x.get("number"))
                if key == "race":
                    points.setdefault(x["rider"], [0] * done)[i] = x["pts"]

    # Teams from the official entry lists, kept once read (2025 onwards)
    teams = {r["name"]: sx_team(r["team"]) for r in stored.get("riders") or [] if r.get("team")}
    if fetched or not teams:
        counts = {}
        for r in calendar[:done]:
            event = event_of(events, r["date"])
            if event is None:
                continue
            key = ("entries", event)
            if key not in shared:
                try:
                    shared[key] = sx_entry_list(event, Names())
                except Exception as e:  # noqa: BLE001
                    print(f"  entry list {event}: {e}")
                    shared[key] = {}
            for n, t in shared[key].items():
                if t:
                    c = counts.setdefault(names.full.get(plain(n), n), {})
                    c[t] = c.get(t, 0) + 1
        teams.update({n: max(c, key=c.get) for n, c in counts.items()})

    riders = []
    for r in table:
        name = names.get(r["name"], r.get("number"))
        hist, adj = points.get(name, [0] * done), 0
        if name in official:
            _, total, adj, pts = official[name]
            if total == r["pts"]:
                hist = (pts + [0] * done)[:done]
        diff = r["pts"] - sum(hist)
        if diff and diff != adj:
            print(f"  ! {year} {cat} {name}: {sum(hist)} from the rounds, {r['pts']} official")
        bike = make_name(r.get("bike") or bikes.get(name))
        riders.append({k: v for k, v in {"name": name, "pts": r["pts"], "number": r.get("number") or numbers.get(name), "bike": bike,
                                         "manufacturer": bike, "team": teams.get(name), "history": hist, "adjustment": diff or None}.items() if v is not None})

    def group(field, best_only):
        """Points per round of the makes (their best rider) or of the teams (all their riders)."""
        rows = {}
        for r in riders:
            if r.get(field):
                per = rows.setdefault(r[field], [[] for _ in range(done)])
                for i, p in enumerate(r["history"]):
                    per[i].append(p)
        out = []
        for name, per in rows.items():
            run, cum = 0, []
            for x in per:
                run += max(x) if best_only else sum(x)
                cum.append(run)
            if run:
                lead = max((r for r in riders if r.get(field) == name), key=lambda r: r["pts"])
                out.append({"name": name, "pts": run, "history": cum, "rider": lead["name"]})
        return sorted(out, key=lambda x: -x["pts"])
    return {"riders": riders, "constructors": group("manufacturer", True), "teams": group("team", False)}


# --------------------------------------------------------------------- main --

def run(cat, year, live, standings, calendars, shared):
    doc = calendars(year)
    if live:
        stored = {"riders": standings.get(cat) or [], "constructors": standings.get(f"{cat}_constructors"), "teams": standings.get(f"{cat}_teams")}
    else:
        stored = load_json(os.path.join(DATA, cat, f"{year}.json"), {})
    rec = update_mx(cat, year, doc, stored, live) if cat in MX else update_sx(cat, year, doc, stored, live, shared)
    if not rec or not rec["riders"]:
        return False
    if live:
        standings[cat], standings[f"{cat}_constructors"], standings[f"{cat}_teams"] = rec["riders"], rec["constructors"], rec["teams"]
        return True
    path = os.path.join(DATA, cat, f"{year}.json")
    new = {"season": year, "category": cat, "lastUpdated": f"{year} final standings · {TODAY.isoformat()}", "calendar": doc["series"].get(cat, []), **rec}
    if {**new, "lastUpdated": 0} != {**stored, "lastUpdated": 0}:
        write_json_if_changed(path, new, indent=2)
    return True


def main(years=()):
    path = os.path.join(DATA, "standings_latest.json")
    standings = load_json(path, {})
    before = json.dumps(standings, sort_keys=True)
    season = calendar_io.load_season()
    docs, shared, loaded = {}, {}, {}

    def calendars(year):
        if year not in docs:
            docs[year] = calendar_io.load_calendar(year)
            docs[year].setdefault("series", {})
        return docs[year]

    for cat in CATS:
        current = calendar_io.series_season(cat, season)
        for year in years or (current,):
            try:
                if run(cat, year, year == current, standings, calendars, shared):
                    loaded.setdefault(year, []).append(cat)
            except Exception as e:  # noqa: BLE001
                print(f"⚠ {cat} {year}: {e!r} (previous data kept)")
        if not years:
            try:  # the calendar of the next season is published early
                if cat in MX:
                    year, rows = parse_mx_calendar(http(f"{MXR}/{cat}/calendar", as_json=False))
                else:
                    year, rows = sx_schedule(cat)
                if rows and year and year >= current:
                    old = {r["name"]: r for r in calendars(year)["series"].get(cat, [])}
                    used = set()
                    for r in rows:
                        if "location" in r:
                            r["circuit"] = r.pop("location")
                        r["code"] = code_of(r["name"], used)
                        for k in ("country", "format", "weather"):
                            if old.get(r["name"], {}).get(k):
                                r[k] = old[r["name"]][k]
                    if cat in MX:
                        mx_countries(cat, year, rows)
                    calendars(year)["series"][cat] = rows
            except Exception as e:  # noqa: BLE001
                print(f"⚠ {cat} calendar: {e!r}")

    for doc in docs.values():
        if calendar_io.save_calendar(doc):
            print(f"✓ data/calendars/{doc['year']}.json")
    if json.dumps(standings, sort_keys=True) != before:
        standings["_updated"] = datetime.now(ZoneInfo("Europe/Rome")).strftime("%Y-%m-%d %H:%M:%S") + " · Auto-update"
        with open(path, "w", encoding="utf-8") as f:
            json.dump(standings, f, ensure_ascii=False, indent=2)
        print("✓ data/standings_latest.json")
    return loaded


if __name__ == "__main__":
    main([int(a) for a in sys.argv[1:] if a.isdigit()])
