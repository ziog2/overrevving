#!/usr/bin/env python3
"""
Static preview of every MotoGP, Moto2 and Moto3 Grand Prix and of every WorldSBK round still to be
raced, for search engines.

Called by build_results_pages.py. A preview is written at the address of the results page of the
same Grand Prix, results/<year>/motogp/<gp>.html: it is online months before the weekend and, once
the MotoGP race is run (or cancelled), the results page takes its place at the same address.
WorldSBK is the same: results/<year>/sbk/<round>.html, until Race 2.

On the page: session times (track and central Europe), race forecast of the three classes after each
session (data/forecast), last races at the same circuit, race pace and tyres of the last one.
Sources: data/schedule.json (this season and the next, build_schedule.py), data/calendars,
data/rounds, data/tyres, data/forecast, data/forecast_scores. No network, no dates "from now":
the page changes only when the data change.
"""
import re
import unicodedata
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import calendar_io

CLASSES = [("motogp", "MotoGP"), ("moto2", "Moto2"), ("moto3", "Moto3")]
# Same names as SHORT_TO_CAL_NAME in season_rollover.js: the address must not change during the season
NAMES = {
    "THA": "Thailand", "BRA": "Brazil", "USA": "USA", "SPA": "Spain", "FRA": "France", "CAT": "Catalonia",
    "ITA": "Italy", "HUN": "Hungary", "CZE": "Czechia", "NED": "Netherlands", "GER": "Germany",
    "GBR": "Great Britain", "ARA": "Aragon", "RSM": "San Marino", "AUT": "Austria", "JPN": "Japan",
    "INA": "Indonesia", "AUS": "Australia", "MAL": "Malaysia", "QAT": "Qatar", "POR": "Portugal", "VAL": "Valencia",
    "AME": "Americas", "ARG": "Argentina", "EMI": "Emilia Romagna", "SLD": "Solidarity", "IND": "India",
    "KAZ": "Kazakhstan", "FIN": "Finland",
}
EUROPE = ZoneInfo("Europe/Rome")  # Italy, Germany, France and Spain share it
ZONES = {
    "TH": "Asia/Bangkok", "QA": "Asia/Qatar", "BR": "America/Sao_Paulo", "AR": "America/Argentina/Buenos_Aires",
    "US": "America/Chicago", "PT": "Europe/Lisbon", "GB": "Europe/London", "JP": "Asia/Tokyo", "MY": "Asia/Kuala_Lumpur",
    "ID": "Asia/Makassar", "AU": "Australia/Melbourne", "IN": "Asia/Kolkata", "KZ": "Asia/Almaty", "FI": "Europe/Helsinki",
    "CN": "Asia/Shanghai", **{c: "Europe/Rome" for c in ("ES", "FR", "IT", "SM", "NL", "DE", "CZ", "AT", "HU")},
}
# Country codes of WorldSBK
COUNTRIES = {"AUS": "AU", "POR": "PT", "PRT": "PT", "ESP": "ES", "NED": "NL", "NLD": "NL", "CZE": "CZ", "ITA": "IT", "SMR": "SM", "GBR": "GB",
             "FRA": "FR", "CHN": "CN", "HUN": "HU", "GER": "DE", "DEU": "DE", "AUT": "AT", "ARG": "AR", "QAT": "QA", "INA": "ID", "IDN": "ID", "USA": "US"}
CIRCUIT_ZONES = {"adelaide": "Australia/Adelaide"}
# Words that do not tell one circuit from another
COMMON = set("""circuit circuito autodromo autodrom automotodrom international internacional internazionale gran grand prix
park resort world street ring raceway speedway the of de del della di do da la le mans-bugatti tt gp marco simoncelli
angel nieto ricardo ayrton senna petronas creditas mobility pertamina red bull""".split())
SESSIONS = {"FP1": "Free Practice 1", "FP2": "Free Practice 2", "FP3": "Free Practice 3", "PR": "Practice",
            "SPQ": "Sprint Qualifying", "Q1": "Qualifying 1", "Q2": "Qualifying 2", "SPR": "Sprint", "WUP": "Warm Up", "RAC": "Race",
            "SP": "Superpole", "RC1": "Race 1", "SPRC": "Superpole Race", "RC2": "Race 2"}
SBK_RACES = [("race1", "Race 1", "RC1"), ("spr", "Superpole Race", "SPRC"), ("race2", "Race 2", "RC2")]
AFTER = {"fp1": "Free Practice 1", "fp2": "Free Practice 2", "fp3": "Free Practice 3", "pr": "Practice", "spq": "Sprint Qualifying",
         "q": "Qualifying", "sprint": "Sprint", "wup": "Warm Up", "sp": "Superpole", "race1": "Race 1", "spr": "Superpole Race"}
TYRES = {"S": "soft", "M": "medium", "H": "hard"}
ROWS = 10


def gp_name(short):
    return NAMES.get(short)


def preview_path(year, short):
    """Address of the preview (then of the results) of a Grand Prix, None when its name is not known."""
    name = gp_name(short)
    return f"results/{year}/motogp/{re.sub(r'[^a-z0-9]+', '-', name.lower())}.html" if name else None


def sbk_preview_path(year, place):
    """The same for a WorldSBK round; place = short name given by the official API ("Phillip Island")."""
    s = unicodedata.normalize("NFKD", place or "").encode("ascii", "ignore").decode().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return f"results/{year}/sbk/{slug}.html" if slug else None


# ------------------------------------------------------------------ helpers --
def words(circuit):
    s = unicodedata.normalize("NFKD", circuit or "").encode("ascii", "ignore").decode().lower()
    return {w for w in re.findall(r"[a-z]+", s) if len(w) > 2 and w not in COMMON}


def zone(ev):
    for key, name in CIRCUIT_ZONES.items():
        if key in (ev.get("circuit") or "").lower():
            return ZoneInfo(name)
    try:
        return ZoneInfo(ZONES[COUNTRIES.get(ev.get("country"), ev.get("country"))])
    except (KeyError, ZoneInfoNotFoundError):
        return None


def utc(iso):
    return datetime.strptime(iso, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def clock(iso, tz):
    return utc(iso).astimezone(tz).strftime("%a %H:%M")


def local_day(iso, tz):
    return utc(iso).astimezone(tz or timezone.utc).strftime("%Y-%m-%d")


def rider(row):
    return row[1].split(" #")[0]


def raced(R, data):
    """The MotoGP race has a result, or was cancelled: the results page takes over."""
    d = data.get("motogp")
    if not d:
        return False
    rows = R.moto_rows(d, "race")
    return bool(rows and rows[0][0] == 1) or "cancel" in (d["weather"].get("race") or "").lower()


# ------------------------------------------------------------------- events --
def upcoming(R):
    """{year: [preview event]} in date order."""
    by_gp = {}
    for e in (R.load("data/schedule.json") or {}).get("events", []):
        if e.get("kind") == "race" and e.get("series") in dict(CLASSES) and e.get("start") and e.get("end"):
            by_gp.setdefault((int(e["start"][:4]), e["short"]), {})[e["series"]] = e
    out = {}
    for (year, short), series in by_gp.items():
        main, path = series.get("motogp"), preview_path(year, short)
        if not main or not path:
            continue
        rounds = calendar_io.load_calendar(year).get("motogp_rounds", [])
        gp = next((r for r in rounds if r.get("short") == short), {})
        data = {cls: R.moto_class_data(year, cls, short) for cls, _ in CLASSES}
        if raced(R, data):
            continue
        tz = zone(main)
        name = gp_name(short)
        out.setdefault(year, []).append({
            "year": year, "short": short, "name": name, "slug": path.rsplit("/", 1)[1][:-5], "path": path, "series": series, "data": data,
            "circuit": main.get("circuit") or gp.get("circuit") or "", "country": main.get("country") or "", "official": main.get("name") or "",
            "round": gp.get("round"), "tz": tz, "start": local_day(main["start"], tz), "end": local_day(main["end"], tz), "preview": True})
    for events in out.values():
        events.sort(key=lambda e: e["end"])
    return out


def past_races(R, ev, years):
    """The races run at the same circuit, latest first: one entry for each Grand Prix."""
    mine, out = words(ev["circuit"]), []
    for year in years:
        cal = calendar_io.load_calendar(year)
        names = cal.get("series", {}).get("motogp", [])
        rounds = cal.get("motogp_rounds", [])
        for i in reversed(range(len(rounds))):
            gp = rounds[i]
            if (year, gp.get("short")) == (ev["year"], ev["short"]) or not mine & words(gp.get("circuit")):
                continue
            data = {cls: R.moto_class_data(year, cls, gp["short"]) for cls, _ in CLASSES}
            if not raced(R, data):
                continue
            name = (names[i].get("name") if i < len(names) else None) or gp_name(gp["short"]) or gp["short"]
            tyres = ((R.load(f"data/tyres/motogp/{year}.json") or {}).get("rounds") or {}).get(gp["short"]) or {}
            out.append({"year": year, "name": name, "data": data, "tyres": tyres, "href": f"/results/{year}/motogp/{R.slugify(name)}.html"})
    return out


def race_tyres(past, who):
    """Front and rear tyre used for most of the race, e.g. 'SM'."""
    runs = (past["tyres"].get("race") or {}).get(who) or []
    if not runs:
        return ""
    front, rear, _ = max(runs, key=lambda x: x[2] or 0)
    return (front or "?") + (rear or "?")


def tyre_text(pair):
    f, r = (TYRES.get(c) for c in pair) if len(pair) == 2 else (None, None)
    return f"{f} / {r}" if f and r else ("wet" if "W" in pair else "")


def wet(d):
    return "wet" in (d["weather"].get("race") or "").lower()


# ----------------------------------------------------------------- sections --
def timetable(R, ev, title, classes):
    rows = []
    for cls, label in classes:
        for s in (ev["series"].get(cls) or {}).get("sessions") or []:
            if s.get("start"):
                rows.append((s["start"], label, SESSIONS.get(s.get("code"), s.get("name") or s.get("code") or ""), s.get("code")))
    title = f"{title} session times"
    many = len(classes) > 1
    if not rows:
        return (f'<section class="res-card"><h2>{R.esc(title)}</h2><div class="res-list"><p>The session times are not published yet. '
                f"They appear here as soon as they are official.</p></div></section>")
    rows.sort()
    track = ev["tz"] and any(clock(r[0], ev["tz"]) != clock(r[0], EUROPE) for r in rows)
    body = "".join(
        "<tr>" + (f'<td class="name">{label}</td><td>{R.esc(what)}</td>' if many else f'<td class="name">{R.esc(what)}</td>')
        + f'<td class="time"><time datetime="{iso}">{clock(iso, EUROPE)}</time></td>'
        + (f'<td class="time">{clock(iso, ev["tz"])}</td>' if track else "") + "</tr>" for iso, label, what, _ in rows)
    return (f'<section class="res-card"><h2>{R.esc(title)}</h2><div class="res-scroll"><table class="res-table" id="gp-times"><thead><tr>'
            + ('<th class="name">Class</th><th>Session</th>' if many else '<th class="name">Session</th>') + '<th class="time">Central Europe</th>' + ('<th class="time">Track time</th>' if track else "")
            + f'</tr></thead><tbody>{body}</tbody></table></div></section>'
            + '<p class="res-note">Central Europe is the time of Italy, Germany, France and Spain.</p>' + LOCAL_TIME)


# A column with the time of the visitor, only where it is not the one of central Europe
LOCAL_TIME = """<script>
(function () {
  var table = document.getElementById('gp-times'), times = [].slice.call(table.querySelectorAll('time'));
  function text(t, zone) {
    var p = {};
    new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: zone }).formatToParts(new Date(t.dateTime))
      .forEach(function (x) { p[x.type] = x.value; });
    return p.weekday + ' ' + p.hour + ':' + p.minute;
  }
  if (times.every(function (t) { return text(t) === t.textContent; }) || times.every(function (t) { return text(t) === text(t, 'Europe/Rome'); })) return;
  function add(row, tag, value) {
    var c = document.createElement(tag);
    c.className = 'time';
    c.textContent = value;
    row.insertBefore(c, row.querySelector('.time'));
  }
  add(table.tHead.rows[0], 'th', 'Your time');
  times.forEach(function (t) { add(t.closest('tr'), 'td', text(t)); });
})();
</script>"""


def forecasts(R, ev):
    """[(class, label, target, target label, forecast after, riders)] of the races not run yet."""
    out = []
    for cls, label in CLASSES:
        doc = R.load(f"data/forecast/{cls}/{ev['year']}/{ev['short']}.json") or {}
        for target, name in (("sprint", "Sprint"), ("race", "race")):
            t = (doc.get("targets") or {}).get(target) or {}
            done = ev["data"].get(cls) and R.moto_rows(ev["data"][cls], target)
            if t.get("stages") and not t.get("actual") and not t.get("cancelled") and not done:
                stage = t["stages"][-1]
                out.append((cls, label, target, name, stage["after"], stage["riders"]))
    return out


def pct(v):
    return "–" if v is None or v < 0.005 else f"{round(v * 100)}%"


def forecast_section(R, ev, found):
    title = f"{ev['name']} GP {ev['year']}"
    out = []
    for cls, label, _, name, after, riders in found:
        tyres = any(r.get("tyres") for r in riders)
        rows = [(r["pos"], r["rider"], R.lap_str(r.get("pace")), *((tyre_text(r.get("tyres") or ""),) if tyres else ()), pct(r.get("win")), pct(r.get("podium")))
                for r in riders]
        cols = [("Pos", "num"), ("Rider", "name"), ("Race pace", "time"), *((("Tyres (front / rear)", "team"),) if tyres else ()), ("Win", "num"), ("Podium", "num")]
        out.append(R.table(f"{label} {name} forecast – {title}", rows, cols, limit=ROWS))
        out.append(f'<p class="res-note">Forecast for a dry race, updated after {AFTER.get(after, after)}.</p>')
    if out:
        return out
    errors = []
    for cls, label in CLASSES:
        for year in range(ev["year"], ev["year"] - 3, -1):
            t = ((R.load(f"data/forecast_scores/{cls}/{year}.json") or {}).get("totals") or {}).get("race") or {}
            if t.get("places") is not None:
                errors.append((year, label, t["places"]))
                break
    text = ("<p>The forecast of race pace and finishing places for MotoGP, Moto2 and Moto3, and of the MotoGP tyres, appears here after the first "
            "practice session and is updated after every session.</p>")
    if errors and len({y for y, *_ in errors}) == 1:
        text += (f"<p>Average error of the race forecasts in {errors[0][0]}: " + ", ".join(f"{label} {p:.1f} places" for _, label, p in errors) + ".</p>")
    return [f'<section class="res-card"><h2>{R.esc(title)} forecast</h2><div class="res-list">{text}'
            '<p><a href="/forecast.html">How good the forecasts are</a></p></div></section>']


def weekend_results(R, ev):
    """What has already been raced or qualified on the weekend."""
    out = []
    title = f"{ev['name']} GP {ev['year']}"
    for cls, label in CLASSES:
        d = ev["data"].get(cls)
        if not d:
            continue
        if cls == "motogp":
            out.append(R.table(f"MotoGP Sprint – {title}", R.moto_rows(d, "sprint"), R.COLS, limit=ROWS))
        else:
            out.append(R.table(f"{label} race – {title}", R.moto_rows(d, "race"), R.COLS, limit=ROWS))
        q = sorted([dict(r, pos=R.ipos(r)) for r in d["static"].get("q2") or [] if R.ipos(r)], key=lambda r: r["pos"])[:3]
        if q:
            out.append(f'<p class="res-note"><b>{label} qualifying:</b> '
                       + R.esc(", ".join(f"{r['pos']}. {r['rider']} {R.clean_time(r.get('time'))}" for r in q)) + "</p>")
    return out


def history(R, ev, past):
    out = []
    for cls, label in CLASSES:
        rows = ""
        for p in past:
            d = p["data"].get(cls)
            res = R.moto_rows(d, "race") if d else []
            if not res or res[0][0] != 1:
                continue
            stats = d["stats"].get("race") or {}
            fl, pole = (stats.get("kpi") or {}).get("fastestLap") or {}, R.moto_pole(d) or {}
            pace = next((r.get("avgPace") for r in stats.get("riders") or [] if r.get("rider") == rider(res[0])), None)
            cells = [("name", f'<a href="{p["href"]}">{R.esc(p["name"])} {p["year"]}</a>'), ("name", R.esc(rider(res[0]))), ("time", R.lap_str(pace)),
                     *([("team", tyre_text(race_tyres(p, rider(res[0]))))] if cls == "motogp" else []),
                     ("", R.esc(" ".join(x for x in (pole.get("rider"), R.clean_time(pole.get("time"))) if x))),
                     ("", R.esc(" ".join(x for x in (fl.get("rider"), R.lap_str(fl.get("sec"))) if x))), ("", "Wet" if wet(d) else "Dry")]
            rows += "<tr>" + "".join(f'<td class="{c}">{v}</td>' for c, v in cells) + "</tr>"
        if rows:
            heads = [("name", "Grand Prix"), ("name", "Winner"), ("time", "Winner’s race pace"), *([("team", "Tyres (front / rear)")] if cls == "motogp" else []),
                     ("", "Pole"), ("", "Fastest lap"), ("", "Conditions")]
            out.append(f'<section class="res-card"><h2>{label}: last races at this circuit</h2><div class="res-scroll"><table class="res-table"><thead><tr>'
                       + "".join(f'<th class="{c}">{h}</th>' for c, h in heads) + f"</tr></thead><tbody>{rows}</tbody></table></div></section>")
    return out


def pace_section(R, past):
    """Average lap of the last dry race here, fastest first."""
    out = []
    for cls, label in CLASSES:
        for p in past:
            d = p["data"].get(cls)
            riders = [] if not d or wet(d) else [r for r in (d["stats"].get("race") or {}).get("riders") or [] if r.get("avgPace") and r.get("pos")]
            if len(riders) < 5:
                continue
            riders.sort(key=lambda r: r["avgPace"])
            best = riders[0]["avgPace"]
            tyres = cls == "motogp" and p["tyres"].get("race")
            rows = [(i + 1, r["rider"], R.lap_str(r["avgPace"]), *((tyre_text(race_tyres(p, r["rider"])),) if tyres else ()),
                     f"+{r['avgPace'] - best:.3f}" if i else "", R.lap_str(r.get("bestLap")), f"P{r['pos']}") for i, r in enumerate(riders)]
            cols = [("#", "num"), ("Rider", "name"), ("Average lap", "time"), *((("Tyres (front / rear)", "team"),) if tyres else ()), ("Gap", "time"),
                    ("Best lap", "time"), ("Result", "num")]
            out.append(R.table(f"{label} race pace – {p['name']} GP {p['year']}", rows, cols, limit=ROWS))
            break
    return out


def tyre_section(R, ev, past):
    """Which tyres were used in the last dry MotoGP races at the circuit."""
    lines = []
    for p in past:
        if not p["data"].get("motogp"):
            continue
        for kind, label in (("race", "Race"), ("sprint", "Sprint")):
            count = {}
            for runs in (p["tyres"].get(kind) or {}).values():
                pair = max(runs, key=lambda x: x[2] or 0) if runs else None
                text = tyre_text((pair[0] or "?") + (pair[1] or "?")) if pair else ""
                if text:
                    count[text] = count.get(text, 0) + 1
            if count:
                total = sum(count.values())
                rows = sorted(count.items(), key=lambda x: (-x[1], x[0]))
                lines.append((f"{p['name']} {p['year']}", label, rows[0][0], f"{rows[0][1]} of {total}", ", ".join(f"{k} ({n})" for k, n in rows[1:])))
    if not lines:
        return []
    out = [R.table("MotoGP tyres at this circuit", lines, [("Grand Prix", "name"), ("Race", ""), ("Most used (front / rear)", "name"), ("Riders", "num"), ("Others", "team")])
           .replace('res-table pos', 'res-table')]
    if ev["year"] >= 2027 and any(p["year"] < 2027 for p in past):
        out.append('<p class="res-note">Until 2026 the MotoGP tyres were Michelin and the bikes 1000 cc. From 2027 they are Pirelli and 850 cc: '
                   "the numbers of the past seasons are a reference, not a forecast.</p>")
    return out


# --------------------------------------------------------------------- page --
def preview_page(R, ev, prev_ev, next_ev, years):
    year, name = ev["year"], ev["name"]
    gp_title = f"{name} GP {year}"
    past = past_races(R, ev, years)
    found = forecasts(R, ev)
    race = next((s["start"] for s in (ev["series"]["motogp"].get("sessions") or []) if s.get("code") == "RAC" and s.get("start")), None)
    dates = R.date_range(ev["start"], ev["end"])
    sents = [f"The {gp_title} of MotoGP, Moto2 and Moto3 is at {ev['circuit']}, {dates}."]
    if race:
        europe = utc(race).astimezone(EUROPE)
        same = not ev["tz"] or clock(race, ev["tz"]) == clock(race, EUROPE)
        sents.append(f"The MotoGP race starts on {europe.strftime('%A')} at {europe.strftime('%H:%M')} central European time"
                     + ("." if same else f", {utc(race).astimezone(ev['tz']).strftime('%H:%M')} at the track."))
    last = next((p for p in past if p["data"].get("motogp") and (R.moto_rows(p["data"]["motogp"], "race") or [(0,)])[0][0] == 1), None)
    last_race = R.moto_rows(last["data"]["motogp"], "race") if last else []
    kpi = (last["data"]["motogp"]["stats"].get("race") or {}).get("kpi") or {} if last else {}
    if last:
        sents.append(f"{rider(last_race[0])} won the last MotoGP race at this circuit, in {last['year']}.")
    elif not past:
        sents.append(f"There are no races at this circuit in the archive, which starts in {min(years)}.")
    for cls, label, target, tname, after, riders in found:
        if target == "race" or not any(f[0] == cls and f[2] == "race" for f in found):
            sents.append(f"{label} {tname} forecast after {AFTER.get(after, after)}: {riders[0]['rider']} first, ahead of {riders[1]['rider']} and {riders[2]['rider']}.")
    fl, speed = kpi.get("fastestLap") or {}, kpi.get("topSpeed") or {}
    body = [f'<p class="res-intro">{R.esc(" ".join(sents))}</p>',
            R.kpis([("MotoGP race", clock(race, EUROPE) if race else "", "Central Europe"),
                    ("Last winner here", rider(last_race[0]) if last else "", str(last["year"]) if last else ""),
                    ("Fastest race lap", R.lap_str(fl.get("sec")) if fl else "", f"{fl.get('rider')}, {last['year']}" if fl else ""),
                    ("Top speed", f"{speed.get('kmh')} km/h" if speed else "", f"{speed.get('rider')}, {last['year']}" if speed else "")]),
            *weekend_results(R, ev), *(forecast_section(R, ev, found) if found else []), timetable(R, ev, gp_title, CLASSES),
            *([] if found else forecast_section(R, ev, found)), *pace_section(R, past), *tyre_section(R, ev, past), *history(R, ev, past)]
    links = []
    if ev["round"]:
        links = [f'<a class="page-link" href="/{pg}?year={year}&amp;round={ev["round"]}">{label} full analysis: lap times, sectors, stints →</a>'
                 for cls, label, pg, _ in R.MOTO_CLASSES if ev["data"].get(cls)]
    links += ['<a class="page-link" href="/calendar.html">Race calendar</a>',
              '<a class="page-link" href="/practice.html">How riders and manufacturers work</a>']
    body += ['<div class="res-links">' + "".join(links) + "</div>", R.prev_next(prev_ev, next_ev, "motogp", year)]

    img = R.og_image(f"img/og/{year}-motogp-{ev['slug']}.png", R.COLORS["motogp"], f"MotoGP · Moto2 · Moto3 · {year}", f"{name} GP",
                     f"{ev['circuit']} · {dates}", [], note="Session times, race pace, tyres, forecast")
    desc = (f"{gp_title}, {dates}: session times, race pace, tyres and race forecast for MotoGP, Moto2 and Moto3 at {ev['circuit']}."
            + (f" Last winner: {rider(last_race[0])}." if last else ""))
    ld = {"name": f"MotoGP {gp_title}", "sport": "Motorcycle racing", "startDate": ev["start"], "endDate": ev["end"],
          "eventStatus": "https://schema.org/EventScheduled",
          "location": {"@type": "Place", "name": ev["circuit"], "address": {"@type": "PostalAddress", "addressCountry": ev["country"]}},
          "superEvent": {"@type": "SportsEvent", "name": f"MotoGP World Championship {year}"}}
    R.write(ev["path"], R.page(ev["path"], f"MotoGP {gp_title}: times, race pace, tyres and forecast · Overrevving", desc, f"{gp_title} preview",
                               f"{R.esc(ev['official'])} · {R.esc(ev['circuit'])} · {dates}", "\n".join(b for b in body if b),
                               [("Overrevving", "/"), ("Results", "/results/"), (str(year), f"/results/{year}/"), (f"MotoGP {name} GP", None)],
                               "motogp", img, ld))


# ---------------------------------------------------------------- WorldSBK --
def sbk_past(R, years):
    """Every WorldSBK round of the archive, latest first."""
    return [e for year in years for e in reversed(R.sbk_events(year, calendar_io.load_calendar(year)))]


def upcoming_sbk(R, archive):
    """{year: [preview event]} in date order. archive = sbk_past()."""
    known = {}
    for e in reversed(archive):
        known[e["code"]] = e["name"]
    out = {}
    for e in (R.load("data/schedule.json") or {}).get("events", []):
        if e.get("kind") != "race" or e.get("series") != "sbk" or not e.get("start") or not e.get("end"):
            continue
        year, short = int(e["start"][:4]), e["short"]
        name = e.get("place") or known.get(short)
        path = sbk_preview_path(year, name)
        if not path:
            continue
        done = next((x for x in archive if (x["year"], x["code"]) == (year, short)), None)
        races = {k: R.sbk_rows(done["static"].get(k)) if done else [] for k, _, _ in SBK_RACES}
        cancelled = any(s.get("code") == "RC2" and "CANCEL" in (s.get("status") or "").upper() for s in e.get("sessions") or [])
        if races["race2"] or cancelled:
            continue
        tz = zone(e)
        out.setdefault(year, []).append({
            "year": year, "short": short, "name": name, "slug": path.rsplit("/", 1)[1][:-5], "path": path, "series": {"sbk": e}, "done": done,
            "races": races, "circuit": e.get("circuit") or "", "country": e.get("country") or "", "official": e.get("name") or "", "tz": tz,
            "start": local_day(e["start"], tz) if e.get("sessions") else e["start"][:10], "end": e["end"][:10], "preview": True})
    for events in out.values():
        events.sort(key=lambda e: e["end"])
    return out


def sbk_wet(race):
    return "wet" in ((race.get("kpi") or {}).get("weather") or "").lower()


def sbk_page(R, ev, prev_ev, next_ev, archive):
    year = ev["year"]
    title = f"WorldSBK {ev['name']} {year}"
    mine = words(ev["circuit"])
    past = [e for e in archive if e is not ev["done"] and mine & words(e["info"].get("circuit")) and R.sbk_rows(e["static"].get("race2") or e["static"].get("race1"))]
    dates = R.date_range(ev["start"], ev["end"])
    starts = {s.get("code"): s["start"] for s in ev["series"]["sbk"].get("sessions") or [] if s.get("start")}
    targets = (R.load(f"data/forecast/sbk/{year}/{ev['short']}.json") or {}).get("targets") or {}
    found = [(k, label, targets[k]["stages"][-1]) for k, label, _ in SBK_RACES
             if (targets.get(k) or {}).get("stages") and not targets[k].get("actual") and not targets[k].get("cancelled") and not ev["races"][k]]

    sents = [f"The {ev['name']} round of WorldSBK {year} is at {ev['circuit']}, {dates}."]
    for k, label, code in SBK_RACES:
        if code in starts and k != "spr":
            t = utc(starts[code])
            same = not ev["tz"] or clock(starts[code], ev["tz"]) == clock(starts[code], EUROPE)
            sents.append(f"{label} starts on {t.astimezone(EUROPE).strftime('%A')} at {t.astimezone(EUROPE).strftime('%H:%M')} central European time"
                         + ("." if same else f", {t.astimezone(ev['tz']).strftime('%H:%M')} at the track."))
    last = past[0] if past else None
    won = {k: rider(rows[0]) for k, _, _ in SBK_RACES if last for rows in [R.sbk_rows(last["static"].get(k))] if rows and rows[0][0] == 1}
    if len(won) == 3:
        sents.append(f"{won['race1']} won all three races here in {last['year']}." if len(set(won.values())) == 1 else
                     f"Winners here in {last['year']}: {won['race1']} in Race 1, {won['spr']} in the Superpole Race, {won['race2']} in Race 2.")
    elif not past:
        sents.append(f"There are no races at this circuit in the archive, which starts in {min(e['year'] for e in archive)}.")
    for _, label, stage in found:
        a, b, c = (r["rider"] for r in stage["riders"][:3])
        sents.append(f"{label} forecast after {AFTER.get(stage['after'], stage['after'])}: {a} first, ahead of {b} and {c}.")

    stats = [(k, label, (last["stats"].get(k) or {})) for k, label, _ in SBK_RACES] if last else []
    laps = [x["kpi"]["fastestLap"] for _, _, x in stats if (x.get("kpi") or {}).get("fastestLap")]
    speeds = [x["kpi"]["topSpeed"] for _, _, x in stats if (x.get("kpi") or {}).get("topSpeed")]
    fl, speed = min(laps, key=lambda x: x["sec"], default={}), max(speeds, key=lambda x: x["kmh"], default={})
    body = [f'<p class="res-intro">{R.esc(" ".join(sents))}</p>',
            R.kpis([(label, clock(starts[code], EUROPE) if code in starts else "", "Central Europe") for _, label, code in SBK_RACES]
                   + [("Last winner here", won.get("race2") or won.get("race1") or "", str(last["year"]) if last else ""),
                      ("Fastest race lap", R.lap_str(fl.get("sec")) if fl else "", f"{fl.get('rider')}, {last['year']}" if fl else ""),
                      ("Top speed", f"{speed.get('kmh')} km/h" if speed else "", f"{speed.get('rider')}, {last['year']}" if speed else "")])]

    # The weekend so far
    body += [R.table(f"{label} – {title}", ev["races"][k], R.COLS, limit=ROWS) for k, label, _ in SBK_RACES]
    pole = sorted([dict(r, pos=R.ipos(r)) for r in (ev["done"] or {"static": {}})["static"].get("sp") or [] if R.ipos(r)], key=lambda r: r["pos"])[:3]
    if pole:
        body.append('<p class="res-note"><b>Superpole:</b> ' + R.esc(", ".join(f"{r['pos']}. {r['rider']} {r.get('time')}" for r in pole)) + "</p>")
    for _, label, stage in found:
        body.append(R.table(f"{label} forecast – {title}", [(r["pos"], r["rider"], R.lap_str(r.get("pace")), pct(r.get("win")), pct(r.get("podium"))) for r in stage["riders"]],
                            [("Pos", "num"), ("Rider", "name"), ("Race pace", "time"), ("Win", "num"), ("Podium", "num")], limit=ROWS))
        body.append(f'<p class="res-note">Forecast for a dry race, updated after {AFTER.get(stage["after"], stage["after"])}.</p>')
    body.append(timetable(R, ev, title, [("sbk", "WorldSBK")]))
    if not found and not any(ev["races"].values()):
        text = ("<p>The forecast of race pace and finishing places for the three races appears here after the first practice session and is updated "
                "after every session.</p>")
        for y in range(year, year - 3, -1):
            t = (R.load(f"data/forecast_scores/sbk/{y}.json") or {}).get("totals") or {}
            if all((t.get(k) or {}).get("places") is not None for k, _, _ in SBK_RACES):
                text += f"<p>Average error of the race forecasts in {y}: " + ", ".join(f"{label} {t[k]['places']:.1f} places" for k, label, _ in SBK_RACES) + ".</p>"
                break
        body.append(f'<section class="res-card"><h2>{R.esc(title)} forecast</h2><div class="res-list">{text}'
                    '<p><a href="/forecast.html?cat=sbk">How good the forecasts are</a></p></div></section>')

    # Average lap of the last dry race here: a long one and the Superpole Race
    for kinds in (("race2", "race1"), ("spr",)):
        for p, k in ((p, k) for p in past for k in kinds):
            race = p["stats"].get(k) or {}
            riders = sorted((r for r in race.get("riders") or [] if r.get("avgPace") and r.get("pos")), key=lambda r: r["avgPace"])
            if len(riders) < 5 or sbk_wet(race):
                continue
            best = riders[0]["avgPace"]
            body.append(R.table(f"Race pace – {p['name']} {p['year']}, {dict((a, b) for a, b, _ in SBK_RACES)[k]}",
                                [(i + 1, r["rider"], R.lap_str(r["avgPace"]), f"+{r['avgPace'] - best:.3f}" if i else "", R.lap_str(r.get("bestLap")), f"P{r['pos']}")
                                 for i, r in enumerate(riders)],
                                [("#", "num"), ("Rider", "name"), ("Average lap", "time"), ("Gap", "time"), ("Best lap", "time"), ("Result", "num")], limit=ROWS))
            break
    rows = ""
    for p in past:
        for k, label, _ in SBK_RACES:
            res, race = R.sbk_rows(p["static"].get(k)), p["stats"].get(k) or {}
            if not res or res[0][0] != 1:
                continue
            lap = (race.get("kpi") or {}).get("fastestLap") or {}
            pace = next((r.get("avgPace") for r in race.get("riders") or [] if r.get("rider") == rider(res[0])), None)
            rows += (f'<tr><td class="name"><a href="/results/{p["year"]}/sbk/{p["slug"]}.html">{R.esc(p["name"])} {p["year"]}</a></td><td>{label}</td>'
                     f'<td class="name">{R.esc(rider(res[0]))}</td><td class="time">{R.lap_str(pace)}</td>'
                     f'<td>{R.esc(" ".join(x for x in (lap.get("rider"), R.lap_str(lap.get("sec"))) if x))}</td><td>{"Wet" if sbk_wet(race) else "Dry"}</td></tr>')
    if rows:
        body.append('<section class="res-card"><h2>WorldSBK: last races at this circuit</h2><div class="res-scroll"><table class="res-table"><thead><tr>'
                    '<th class="name">Round</th><th>Race</th><th class="name">Winner</th><th class="time">Winner’s race pace</th><th>Fastest lap</th><th>Conditions</th>'
                    f"</tr></thead><tbody>{rows}</tbody></table></div></section>")
    links = [f'<a class="page-link" href="/event_sbk.html?year={year}&amp;round={ev["short"]}">Full analysis: lap times, sectors, stints →</a>'] if ev["done"] else []
    links += ['<a class="page-link" href="/calendar.html">Race calendar</a>',
              '<a class="page-link" href="/practice.html?cat=sbk">How riders and manufacturers work</a>']
    body += ['<div class="res-links">' + "".join(links) + "</div>", R.prev_next(prev_ev, next_ev, "sbk", year)]

    img = R.og_image(f"img/og/{year}-sbk-{ev['slug']}.png", R.COLORS["sbk"], f"WorldSBK · {year}", ev["name"], f"{ev['circuit']} · {dates}", [],
                     note="Session times, race pace, forecast")
    desc = f"{title}, {dates}: session times, race pace and forecast of Race 1, Superpole Race and Race 2 at {ev['circuit']}."
    ld = {"name": title, "sport": "Motorcycle racing", "startDate": ev["start"], "endDate": ev["end"],
          "eventStatus": "https://schema.org/EventScheduled",
          "location": {"@type": "Place", "name": ev["circuit"], "address": {"@type": "PostalAddress", "addressCountry": ev["country"]}},
          "superEvent": {"@type": "SportsEvent", "name": f"FIM Superbike World Championship {year}"}}
    R.write(ev["path"], R.page(ev["path"], f"{title}: times, race pace and forecast · Overrevving", desc, f"{title} preview",
                               f"{R.esc(ev['official'])} · {R.esc(ev['circuit'])} · {dates}", "\n".join(b for b in body if b),
                               [("Overrevving", "/"), ("Results", "/results/"), (str(year), f"/results/{year}/"), (f"WorldSBK {ev['name']}", None)],
                               "sbk", img, ld))


def upcoming_table(R, title, column, events):
    """List of the previews, for the season page."""
    rows = "".join(f'<tr><td class="name"><a href="/{e["path"]}">{R.esc(e["name"])}{" GP" if "/motogp/" in e["path"] else ""}</a></td>'
                   f'<td class="time">{R.date_range(e["start"], e["end"])}</td><td>{R.esc(e["circuit"])}</td></tr>' for e in events)
    return (f'<section class="res-card"><h2>{title}: times, race pace and forecasts</h2><div class="res-scroll"><table class="res-table">'
            f'<thead><tr><th class="name">{column}</th><th class="time">Date</th><th>Circuit</th></tr></thead><tbody>{rows}</tbody></table></div></section>') if rows else ""
