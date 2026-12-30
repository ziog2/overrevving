#!/usr/bin/env python3
"""
Static results pages for search engines and link previews, rebuilt from the data already in the
repository (no network). Pure HTML (~10-20 KB, no JavaScript needed to read them):

  results/index.html                       archive: every season, links to results and standings
  results/<year>/index.html                season: winners of every MotoGP/Moto2/Moto3, WorldSBK and F1 round
  results/<year>/motogp/<gp>.html          Grand Prix weekend: MotoGP race + sprint, Moto2, Moto3
                                           (before the MotoGP race: its preview, build_gp_previews.py)
  results/<year>/sbk/<round>.html          WorldSBK round: Race 1, Superpole Race, Race 2 (before Race 2: its preview)
  results/<year>/f1/<gp>.html              Formula 1 Grand Prix: race (+ sprint), pole, fastest lap
  img/og/<year>-<series>-<slug>.png        1200x630 link preview with the podium (needs Pillow)

Sources: data/calendars/<year>.json, data/rounds/<year>/<class>/<GP>.json, data/f1/<year>_season.json.
Files are written only when their content changes; files of events that no longer exist are removed.
Run after build_round_files.js and before build_sitemap.py.
"""
import glob
import html
import io
import json
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import date
from functools import lru_cache
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_gp_previews as previews  # noqa: E402
import calendar_io  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR
SITE = "https://overrevving.it"
SEASON = calendar_io.load_season()
MOTO_CLASSES = [("motogp", "MotoGP", "event.html", "#c0392b"),
                ("moto2", "Moto2", "event_moto2.html", "#d35400"),
                ("moto3", "Moto3", "event_moto3.html", "#27ae60")]
COLORS = {"motogp": "#c0392b", "sbk": "#2980b9", "f1": "#e10600"}
SERIES_NAME = {"motogp": "MotoGP", "sbk": "WorldSBK", "f1": "Formula 1"}
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
MONTH_NUM = {m.lower(): i + 1 for i, m in enumerate(MONTHS)}

written, kept = [], set()
esc = html.escape


# ------------------------------------------------------------------ helpers --
def load(path):
    try:
        with open(os.path.join(BASE_DIR, path), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def write(path, data):
    """Write text or bytes only when different; remember the path as still in use."""
    kept.add(path)
    full = os.path.join(BASE_DIR, path)
    raw = data.encode("utf-8") if isinstance(data, str) else data
    if os.path.exists(full):
        with open(full, "rb") as f:
            if f.read() == raw:
                return
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "wb") as f:
        f.write(raw)
    written.append(path)


def slugify(s):
    s = (s or "").lower()
    for a, b in (("á", "a"), ("à", "a"), ("é", "e"), ("è", "e"), ("í", "i"), ("ó", "o"), ("ö", "o"), ("ú", "u"), ("ü", "u"), ("ñ", "n")):
        s = s.replace(a, b)
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-") or "event"


def nice_date(iso):
    try:
        y, m, d = (int(x) for x in iso[:10].split("-"))
        return f"{d} {MONTHS[m - 1]} {y}"
    except (ValueError, AttributeError, IndexError):
        return iso or ""


def date_range(start, end):
    if not start:
        return nice_date(end)
    if not end or start[:10] == end[:10]:
        return nice_date(start)
    s, e = nice_date(start).split(" "), nice_date(end).split(" ")
    if s[1:] == e[1:]:
        return f"{s[0]}–{e[0]} {e[1]} {e[2]}"
    if s[2] == e[2]:
        return f"{s[0]} {s[1]} – {e[0]} {e[1]} {e[2]}"
    return f"{nice_date(start)} – {nice_date(end)}"


def parse_range(text):
    """'27 Feb - 01 Mar 2026' -> ('2026-02-27', '2026-03-01')."""
    m = re.search(r"(\d{1,2})\s*([A-Za-z]{3})?\s*[-–]\s*(\d{1,2})\s*([A-Za-z]{3})\s*(\d{4})", text or "")
    if not m:
        return None, None
    y, m2 = int(m.group(5)), MONTH_NUM.get(m.group(4).lower())
    m1 = MONTH_NUM.get((m.group(2) or m.group(4)).lower())
    if not m1 or not m2:
        return None, None
    y1 = y - 1 if m1 > m2 else y
    return f"{y1}-{m1:02d}-{int(m.group(1)):02d}", f"{y}-{m2:02d}-{int(m.group(3)):02d}"


def secs(t):
    """'40:57.347', "1'32.552", '1:23:06.801' -> seconds."""
    try:
        parts = str(t).replace("'", ":").split(":")
        v = 0.0
        for p in parts:
            v = v * 60 + float(p)
        return v
    except (ValueError, TypeError):
        return None


def lap_str(sec):
    if sec is None:
        return ""
    m, s = divmod(float(sec), 60)
    return f"{int(m)}:{s:06.3f}"


def pts_str(p):
    if p in (None, "", 0, 0.0):
        return ""
    return str(int(p)) if float(p).is_integer() else str(p)


def weather_text(w):
    """'Dry | Air: 28°C | Track: 50°C' -> 'dry, air 28°C, track 50°C'."""
    if not w:
        return ""
    return ", ".join(p.strip().replace(": ", " ").lower() if i == 0 else p.strip().replace(": ", " ").replace("Air", "air").replace("Track", "track")
                     for i, p in enumerate(w.split("|")))


def ipos(r):
    try:
        return int(r.get("pos"))
    except (TypeError, ValueError):
        return None


def ordinal(n):
    try:
        n = int(n)
    except (TypeError, ValueError):
        return str(n)
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def clean_time(t):
    """'01:43.921' -> '1:43.921'."""
    t = str(t or "")
    return t[1:] if re.match(r"^0\d[:']", t) else t


def surname(name):
    return (name or "").split(" ", 1)[-1]


# ------------------------------------------------------------- page layout --
def alternates(url):
    """The same page in the other languages of the site (build_language_pages.js, build_sitemap.py)."""
    links = [("x-default", url), ("en", url)] + [(l, url.replace(SITE, f"{SITE}/{l}", 1)) for l in ("it", "de", "fr")]
    return "\n".join(f'<link rel="alternate" hreflang="{l}" href="{u}">' for l, u in links)


def page(path, title, description, h1, sub, body, breadcrumb, series="motogp", og_image=None, ld_event=None, canonical=None):
    url = canonical or f"{SITE}/{path}".replace("/index.html", "/")
    img = f"{SITE}/{og_image}" if og_image else f"{SITE}/img/og-image.png"
    crumbs = [{"@type": "ListItem", "position": i + 1, "name": n, "item": f"{SITE}{u}" if u else url}
              for i, (n, u) in enumerate(breadcrumb)]
    ld = [{"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": crumbs}]
    if ld_event:
        ld.append(dict({"@context": "https://schema.org", "@type": "SportsEvent", "url": url, "image": img,
                        "description": description,
                        "eventAttendanceMode": "https://schema.org/OfflineEventAttendanceMode"}, **ld_event))
    nav = " › ".join(f'<a href="{u}">{esc(n)}</a>' if u else f"<span>{esc(n)}</span>" for n, u in breadcrumb)
    color = COLORS.get(series, series if series.startswith("#") else "#c0392b")
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https://countapi.mileshilliard.com; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<script src="/js/i18n.js"></script>
<title>{esc(title)}</title>
<meta name="description" content="{esc(description)}">
<link rel="canonical" href="{url}">
{alternates(url)}
<meta name="theme-color" content="#18181c">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" sizes="48x48" href="/img/favicon-48.png">
<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Overrevving">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(description)}">
<meta property="og:image" content="{img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="{url}">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="/fonts/inter-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/site.css">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False, separators=(",", ":")).replace("<", chr(92) + "u003c")}</script>
</head>
<body style="--series:{color}">
<header class="site-header">
  <div class="nav-container">
    <a href="/" class="back-btn">← All championships</a>
    <a href="/" class="header-logo-link" title="Overrevving"><img src="/logo.png" alt="Overrevving" class="header-logo-img"></a>
    <div class="nav-spacer"></div>
  </div>
</header>
<main class="res-wrap">
<nav class="res-crumbs" aria-label="Breadcrumb">{nav}</nav>
<div class="hero-band"><h1>{esc(h1)}</h1><div class="hero-sub">{sub}</div></div>
{body}
</main>
{SITE_LINKS}
<script src="/js/stats.js" defer></script>
</body>
</html>
"""


SITE_LINKS = """<nav class="site-links" aria-label="Site">
  <a href="/">Standings</a><a href="/motogp.html">MotoGP</a><a href="/category.html?cat=moto2">Moto2</a><a href="/category.html?cat=moto3">Moto3</a><a href="/category.html?cat=sbk">WorldSBK</a><a href="/category.html?cat=mxgp">MXGP</a><a href="/category.html?cat=mx2">MX2</a><a href="/category.html?cat=sx450">Supercross</a><a href="/f1.html">Formula 1</a><a href="/calendar.html">Race calendar</a><a href="/results/">Results archive</a>
</nav>
<p class="site-copy">© 2026 Overrevving. All rights reserved. Results and timing data belong to their respective owners.</p>"""


def standings_href(year, kind):
    q = "" if year == calendar_io.series_season(kind, SEASON) else f"year={year}"
    base = {"motogp": "/motogp.html", "moto2": "/category.html?cat=moto2", "moto3": "/category.html?cat=moto3",
            "sbk": "/category.html?cat=sbk", "f1": "/f1.html"}[kind]
    return base + (("&" if "?" in base else "?") + q if q else "")


def kpis(items):
    cells = "".join(f'<div class="kpi"><div class="kpi-label">{esc(l)}</div><div class="kpi-value">{esc(v)}</div>'
                    f'<div class="kpi-sub">{esc(s)}</div></div>' for l, v, s in items if v)
    return f'<div class="kpis">{cells}</div>' if cells else ""


def table(caption, rows, cols, limit=None):
    """rows: list of tuples matching cols. cols: list of (header, css class)."""
    if not rows:
        return ""
    head = "".join(f'<th class="{c}">{esc(h)}</th>' for h, c in cols)
    body = []
    for r in rows[:limit] if limit else rows:
        tds = "".join(f'<td class="{c}">{esc(str(v)) if v is not None else ""}</td>' for v, (_, c) in zip(r, cols))
        body.append(f"<tr>{tds}</tr>")
    more = f'<p class="res-note">Top {limit} of {len(rows)}.</p>' if limit and len(rows) > limit else ""
    return (f'<section class="res-card"><h2>{esc(caption)}</h2><div class="res-scroll"><table class="res-table pos">'
            f"<thead><tr>{head}</tr></thead><tbody>{''.join(body)}</tbody></table></div>{more}</section>")


COLS = [("Pos", "num"), ("Rider", "name"), ("Team", "team"), ("Time / gap", "time"), ("Pts", "num")]


def gaps(rows, get_time, get_laps):
    """Winner's total time, then +gap (same laps) or +N laps."""
    out = []
    lead = rows[0] if rows else None
    lt, ll = (get_time(lead), get_laps(lead)) if lead else (None, None)
    for i, r in enumerate(rows):
        t, laps = get_time(r), get_laps(r)
        if i == 0:
            out.append(r.get("time") or "")
        elif ll and laps and laps < ll:
            d = ll - laps
            out.append(f"+{d} lap" + ("s" if d > 1 else ""))
        elif t is not None and lt is not None:
            out.append(f"+{t - lt:.3f}")
        else:
            out.append(r.get("time") or "")
    return out


# --------------------------------------------------------------- og images --
_fonts = {}


def font(size, bold=False):
    key = (size, bold)
    if key in _fonts:
        return _fonts[key]
    from PIL import ImageFont
    f = None
    for path in (os.path.join(BASE_DIR, "fonts", "inter-latin.woff2"),
                 "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        try:
            f = ImageFont.truetype(path, size)
            try:
                f.set_variation_by_axes([800 if bold else 500])
            except Exception:  # noqa: BLE001 - static font
                pass
            break
        except Exception:  # noqa: BLE001
            continue
    if f is None:
        f = ImageFont.load_default(size)
    _fonts[key] = f
    return f


pictures = []  # (path, arguments of draw_og), drawn together at the end


def og_image(path, color, label, title, sub, podium, note=None):
    """Link preview of a page, drawn by save_pictures(). Skipped if Pillow is missing."""
    try:
        import PIL  # noqa: F401
    except ImportError:
        return None
    pictures.append((path, (color, label, title, sub, podium, note)))
    return path


def save_pictures():
    """On all the processors: drawing them is most of the time of this script."""
    with ProcessPoolExecutor() as pool:
        for (path, _), png in zip(pictures, pool.map(draw_og, [args for _, args in pictures], chunksize=8)):
            write(path, png)


def draw_og(args):
    """1200x630 PNG: series band, event name and the podium."""
    from PIL import Image, ImageDraw
    color, label, title, sub, podium, note = args
    W, H = 1200, 630
    im = Image.new("RGB", (W, H), (24, 24, 28))
    d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 18, H], fill=color)
    try:
        logo = Image.open(os.path.join(BASE_DIR, "logo.png")).convert("RGBA")
        bbox = logo.getbbox()
        if bbox:
            logo = logo.crop(bbox)
        lw = 330
        logo = logo.resize((lw, max(1, round(logo.height * lw / logo.width))), Image.LANCZOS)
        im.paste(logo, (W - lw - 50, 48), logo)
    except Exception:  # noqa: BLE001
        pass
    d.text((70, 60), label.upper(), font=font(30, True), fill=color)
    t = title
    while d.textlength(t, font=font(76, True)) > W - 140 and len(t) > 10:
        t = t[:-2].rstrip() + "…" if not t.endswith("…") else t[:-2] + "…"
    d.text((70, 108), t, font=font(76, True), fill=(255, 255, 255))
    d.text((70, 206), sub, font=font(30), fill=(150, 150, 158))
    medals = [(255, 215, 0), (200, 205, 210), (205, 127, 50)]
    y = 290
    if note:
        d.text((70, y + 20), note, font=font(44, True), fill=(230, 230, 230))
    for i, (name, team) in enumerate(podium[:3]):
        d.ellipse([70, y + 6, 70 + 64, y + 70], fill=medals[i])
        n = str(i + 1)
        d.text((70 + 32 - d.textlength(n, font=font(36, True)) / 2, y + 14), n, font=font(36, True), fill=(24, 24, 28))
        d.text((160, y + 8), name, font=font(46, True), fill=(255, 255, 255))
        if team:
            d.text((160 + d.textlength(name, font=font(46, True)) + 24, y + 22), team, font=font(30), fill=(150, 150, 158))
        y += 96
    d.text((70, H - 56), "overrevving.it", font=font(26, True), fill=(120, 120, 128))
    buf = io.BytesIO()
    im.quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(buf, "PNG", optimize=True)
    return buf.getvalue()


# ------------------------------------------------------- MotoGP weekends ----
@lru_cache(maxsize=None)  # the previews read the past races again
def moto_class_data(year, cls, short):
    rf = load(f"data/rounds/{year}/{cls}/{short}.json")
    if not rf:
        return None
    g = rf.get("globals", {})
    st = (g.get("STATIC_EVENT_DATA") or {}).get(short, {})
    stats = (g.get("EVENT_STATS_DATA") or {}).get(short, {})
    weather = (g.get("SESSION_WEATHER_DATA") or {}).get(short, {})
    teams = {}
    for kind in ("race", "sprint"):
        for r in (stats.get(kind) or {}).get("riders", []) or []:
            teams.setdefault(r.get("rider"), (r.get("team") or "", r.get("number") or ""))
    return {"static": st, "stats": stats, "weather": weather, "teams": teams, "updated": rf.get("updated")}


def moto_rows(d, kind):
    rows = [r for r in d["static"].get(kind) or [] if r.get("rider")]
    cl = sorted([dict(r, pos=ipos(r)) for r in rows if ipos(r)], key=lambda r: r["pos"])
    nc = [r for r in rows if not ipos(r)]
    g = gaps(cl, lambda r: secs(r.get("time")), lambda r: r.get("laps"))
    out = []
    for r, gap in zip(cl, g):
        team, num = d["teams"].get(r["rider"], ("", ""))
        out.append((r["pos"], r["rider"] + (f" #{num}" if num else ""), team, gap, pts_str(r.get("pts"))))
    for r in nc:
        team, num = d["teams"].get(r["rider"], ("", ""))
        out.append(("–", r["rider"] + (f" #{num}" if num else ""), team, "DNF" if (r.get("laps") or 0) > 0 else "DNS", ""))
    return out


def moto_pole(d):
    for k in ("q2", "grid"):
        rows = sorted([dict(r, pos=ipos(r)) for r in d["static"].get(k) or [] if ipos(r)], key=lambda r: r["pos"])
        if rows:
            return rows[0]
    return None


def moto_weekends(year, cal):
    events = []
    series = cal.get("series", {}).get("motogp", [])
    used = set()
    for i, gp in enumerate(cal.get("motogp_rounds", [])):
        short = gp.get("short")
        data = {cls: moto_class_data(year, cls, short) for cls, *_ in MOTO_CLASSES}
        if not any(d and (d["static"].get("race") or d["static"].get("q2") or d["static"].get("sprint")) for d in data.values()):
            continue
        info = series[i] if i < len(series) else {}
        name = info.get("name") or gp.get("location") or short
        slug = slugify(name)
        if slug in used:
            slug = f"{slug}-{gp['round'].lower()}"
        used.add(slug)
        start, end = parse_range(gp.get("date"))
        events.append({"year": year, "gp": gp, "info": info, "name": name, "slug": slug, "data": data,
                       "start": start, "end": end or info.get("date"), "index": i, "total": len(cal.get("motogp_rounds", []))})
    return events


def moto_page(ev, prev_ev, next_ev):
    year, gp, name, data = ev["year"], ev["gp"], ev["name"], ev["data"]
    path = f"results/{year}/motogp/{ev['slug']}.html"
    mgp = data.get("motogp") or {"static": {}, "stats": {}, "weather": {}, "teams": {}}
    race = moto_rows(mgp, "race") if data.get("motogp") else []
    sprint = moto_rows(mgp, "sprint") if data.get("motogp") else []
    cancelled = "cancel" in (mgp["weather"].get("race") or "").lower() and not race
    kpi = (mgp["stats"].get("race") or {}).get("kpi") or {}
    pole = moto_pole(mgp) if data.get("motogp") else None
    gp_title = f"{name} GP {year}"

    # summary text
    sents = []
    where = f"at {gp.get('circuit')}" + (f", {gp.get('location')}" if gp.get("location") else "")
    if race and race[0][0] == 1:
        w = race[0][1].split(" #")[0]
        s = f"{w} ({race[0][2]}) won the MotoGP race of the {gp_title} {where}, on {nice_date(ev['end'])}"
        if kpi.get("margin") is not None and len(race) > 2:
            s += f", {kpi['margin']:.3f} s ahead of {race[1][1].split(' #')[0]} and {race[2][1].split(' #')[0]}"
        sents.append(s + ".")
    elif cancelled:
        sents.append(f"The MotoGP race of the {gp_title} {where} was cancelled.")
    else:
        sents.append(f"The {gp_title} weekend {where}: {date_range(ev['start'], ev['end'])}.")
    if sprint and sprint[0][0] == 1:
        sents.append(f"{sprint[0][1].split(' #')[0]} won the Sprint.")
    if pole:
        sents.append(f"Pole position: {pole['rider']} in {clean_time(pole.get('time'))}.")
    if kpi.get("fastestLap"):
        fl = kpi["fastestLap"]
        sents.append(f"Fastest race lap: {fl['rider']}, {lap_str(fl.get('sec'))} on lap {fl.get('lap')}.")
    if kpi.get("topSpeed"):
        ts = kpi["topSpeed"]
        sents.append(f"Top speed: {ts['rider']}, {ts.get('kmh')} km/h.")
    if kpi.get("mostGained") and kpi["mostGained"].get("gained", 0) > 0:
        mg = kpi["mostGained"]
        sents.append(f"{mg['rider']} gained the most places: from {ordinal(mg.get('grid'))} on the grid to P{mg.get('pos')}.")
    wt = weather_text(mgp["weather"].get("race"))
    if wt and not cancelled:
        sents.append(f"Race conditions: {wt}.")
    for cls, label, _, _ in MOTO_CLASSES[1:]:
        d = data.get(cls)
        if d:
            rr = moto_rows(d, "race")
            if rr and rr[0][0] == 1:
                sents.append(f"{label}: {rr[0][1].split(' #')[0]} won" + (f" ahead of {rr[1][1].split(' #')[0]}" if len(rr) > 1 else "") + ".")
    body = [f'<p class="res-intro">{esc(" ".join(sents))}</p>']
    body.append(kpis([
        ("Winner", race[0][1].split(" #")[0] if race else ("Cancelled" if cancelled else ""), race[0][2] if race else ""),
        ("Sprint", sprint[0][1].split(" #")[0] if sprint else "", sprint[0][2] if sprint else ""),
        ("Pole", pole["rider"] if pole else "", clean_time(pole.get("time")) if pole else ""),
        ("Fastest lap", (kpi.get("fastestLap") or {}).get("rider", ""), lap_str((kpi.get("fastestLap") or {}).get("sec")) if kpi.get("fastestLap") else ""),
        ("Top speed", f"{(kpi.get('topSpeed') or {}).get('kmh')} km/h" if kpi.get("topSpeed") else "", (kpi.get("topSpeed") or {}).get("rider", "")),
    ]))
    links = []
    for cls, label, pg, _ in MOTO_CLASSES:
        d = data.get(cls)
        if not d:
            continue
        rr = moto_rows(d, "race")
        if cls == "motogp":
            body.append(table(f"MotoGP race – {gp_title}", rr, COLS))
            body.append(table(f"MotoGP Sprint – {gp_title}", moto_rows(d, "sprint"), COLS))
        else:
            body.append(table(f"{label} race – {gp_title}", rr, COLS))
        p = moto_pole(d)
        q = sorted([dict(r, pos=ipos(r)) for r in d["static"].get("q2") or [] if ipos(r)], key=lambda r: r["pos"])[:3]
        if q:
            body.append(f'<p class="res-note"><b>{label} qualifying:</b> ' + esc(", ".join(f"{r['pos']}. {r['rider']} {clean_time(r.get('time'))}" for r in q)) + "</p>")
        elif p:
            body.append(f'<p class="res-note"><b>{label} pole:</b> {esc(p["rider"])} {esc(clean_time(p.get("time")))}</p>')
        links.append(f'<a class="page-link" href="/{pg}?year={year}&amp;round={gp["round"]}">{label} full analysis: lap times, sectors, stints →</a>')
    body.append('<div class="res-links">' + "".join(links) + "</div>")
    body.append(prev_next(prev_ev, next_ev, "motogp", year))

    podium = [(r[1].split(" #")[0], r[2]) for r in race[:3]] if race else [(r[1].split(" #")[0], r[2]) for r in sprint[:3]]
    img = og_image(f"img/og/{year}-motogp-{ev['slug']}.png", COLORS["motogp"],
                   f"MotoGP · Round {ev['index'] + 1} · {year}", f"{name} GP", (gp.get("circuit") or "") + (" · Sprint" if not race and sprint else ""),
                   podium, note="Race cancelled" if cancelled and not podium else None)
    if race and race[0][0] == 1:
        lead = f"{race[0][1].split(' #')[0]} won the MotoGP {gp_title}" + (f" ahead of {surname(race[1][1].split(' #')[0])} and {surname(race[2][1].split(' #')[0])}" if len(race) > 2 else "") + "."
    else:
        lead = sents[0]
    desc = f"{lead} Full results: race, Sprint, Moto2, Moto3, pole, fastest lap and top speed."
    ld = {"name": f"MotoGP {gp_title}", "sport": "Motorcycle racing",
          "startDate": ev["start"] or ev["end"], "endDate": ev["end"],
          "eventStatus": "https://schema.org/EventCancelled" if cancelled else "https://schema.org/EventScheduled",
          "location": {"@type": "Place", "name": gp.get("circuit"), "address": {"@type": "PostalAddress",
                       "addressLocality": gp.get("location") or "", "addressCountry": (gp.get("countryCode") or "").upper()}},
          "superEvent": {"@type": "SportsEvent", "name": f"MotoGP World Championship {year}"}}
    if race and race[0][0] == 1:
        ld["winner"] = {"@type": "Person", "name": race[0][1].split(" #")[0]}
    sub = f"{esc(gp.get('name') or '')} · {esc(gp.get('circuit') or '')} · {date_range(ev['start'], ev['end'])} · Round {ev['index'] + 1} of {ev['total']}"
    write(path, page(path, f"MotoGP {gp_title} results: race, sprint, Moto2 & Moto3 · Overrevving", desc,
                     f"{gp_title} results", sub, "\n".join(b for b in body if b),
                     [("Overrevving", "/"), ("Results", "/results/"), (str(year), f"/results/{year}/"), (f"MotoGP {name} GP", None)],
                     "motogp", img, ld))
    return {"path": path, "winners": {cls: (moto_rows(data[cls], "race")[:1] or [None])[0] if data.get(cls) else None for cls, *_ in MOTO_CLASSES},
            "cancelled": cancelled}


def prev_next(prev_ev, next_ev, series, year):
    a = []
    if prev_ev:
        a.append(f'<a class="page-link" href="/results/{year}/{series}/{prev_ev["slug"]}.html">← {esc(prev_ev["name"])}</a>')
    a.append(f'<a class="page-link" href="/results/{year}/">All {year} results</a>')
    if next_ev:
        a.append(f'<a class="page-link" href="/results/{year}/{series}/{next_ev["slug"]}.html">{esc(next_ev["name"])} →</a>')
    return '<nav class="res-links res-pager">' + "".join(a) + "</nav>"


# ------------------------------------------------------------- WorldSBK -----
SBK_RACES = [("race1", "Race 1"), ("spr", "Superpole Race"), ("race2", "Race 2")]


def sbk_rows(rows):
    rows = [r for r in rows or [] if r.get("rider")]
    cl = sorted([dict(r, pos=ipos(r)) for r in rows if ipos(r) and (r.get("status") or "Classified") == "Classified"], key=lambda r: r["pos"])
    nc = [r for r in rows if not (ipos(r) and (r.get("status") or "Classified") == "Classified")]
    g = gaps(cl, lambda r: (r.get("time_ms") or 0) / 1000 or secs(r.get("time")), lambda r: r.get("laps"))
    out = [(r["pos"], f"{r['rider']} #{r.get('number')}" if r.get("number") else r["rider"], r.get("team") or "", gap, pts_str(r.get("pts")))
           for r, gap in zip(cl, g)]
    out += [("–", f"{r['rider']} #{r.get('number')}" if r.get("number") else r["rider"], r.get("team") or "",
             "DNF" if (r.get("laps") or 0) > 0 else (r.get("status") or "DNS"), "") for r in nc]
    return out


def sbk_events(year, cal):
    series = {r.get("round"): r for r in cal.get("series", {}).get("sbk", [])}
    events, used = [], set()
    for p in glob.glob(os.path.join(BASE_DIR, "data", "rounds", str(year), "sbk", "*.json")):
        short = os.path.splitext(os.path.basename(p))[0]
        if short == "index":
            continue
        rf = load(os.path.relpath(p, BASE_DIR)) or {}
        g = rf.get("globals", {})
        st = (g.get("STATIC_EVENT_DATA") or {}).get(short, {})
        info = (g.get("EVENT_SBK_INFO") or {}).get(short, {})
        if not any(st.get(k) for k, _ in SBK_RACES) and not st.get("sp"):
            continue
        cinfo = series.get(info.get("round"), {})
        name = cinfo.get("name") or info.get("name") or short
        slug = slugify(name)
        if slug in used:
            slug = f"{slug}-{short.lower()}"
        used.add(slug)
        events.append({"year": year, "short": short, "code": cinfo.get("code") or short, "name": name, "slug": slug,
                       "info": info, "static": st, "stats": (g.get("EVENT_STATS_DATA") or {}).get(short, {}),
                       "round": info.get("round") or 99, "start": info.get("start"), "end": info.get("end") or cinfo.get("date"),
                       "total": len(series)})
    return sorted(events, key=lambda e: e["round"])


def sbk_page(ev, prev_ev, next_ev):
    year, name, st = ev["year"], ev["name"], ev["static"]
    path = f"results/{year}/sbk/{ev['slug']}.html"
    info = ev["info"]
    races = [(k, label, sbk_rows(st.get(k))) for k, label in SBK_RACES]
    sp = sorted([dict(r, pos=ipos(r)) for r in st.get("sp") or [] if ipos(r)], key=lambda r: r["pos"])
    title = f"WorldSBK {name} {year}"
    sents = []
    for k, label, rows in races:
        if rows and rows[0][0] == 1:
            who = rows[0][1].split(' #')[0]
            s = f"{who}{'' if any(who in x for x in sents) else ' (' + rows[0][2] + ')'} won {label}"
            if len(rows) > 1:
                s += f" ahead of {rows[1][1].split(' #')[0]}"
            sents.append(s + ".")
    if sents:
        sents[0] = f"{title} at {info.get('circuit') or ''}, {date_range(ev['start'], ev['end'])}: " + sents[0]
    else:
        sents.append(f"{title} at {info.get('circuit') or ''}, {date_range(ev['start'], ev['end'])}.")
    if sp:
        sents.append(f"Superpole: {sp[0]['rider']} in {clean_time(sp[0].get('time'))}.")
    for k, label, rows in races:
        kpi = (ev["stats"].get(k) or {}).get("kpi") or {}
        if kpi.get("fastestLap") and k == "race1":
            sents.append(f"Fastest lap of Race 1: {kpi['fastestLap']['rider']}, {lap_str(kpi['fastestLap'].get('sec'))}.")
        if kpi.get("topSpeed") and k == "race1":
            sents.append(f"Top speed: {kpi['topSpeed']['rider']}, {kpi['topSpeed'].get('kmh')} km/h.")
    body = [f'<p class="res-intro">{esc(" ".join(sents))}</p>',
            kpis([(label, rows[0][1].split(" #")[0] if rows else "", rows[0][2] if rows else "") for _, label, rows in races]
                 + [("Superpole", sp[0]["rider"] if sp else "", sp[0].get("time") if sp else "")])]
    for k, label, rows in races:
        body.append(table(f"{label} – {title}", rows, COLS))
    if sp:
        body.append(f'<p class="res-note"><b>Superpole:</b> ' + esc(", ".join(f"{r['pos']}. {r['rider']} {r.get('time')}" for r in sp[:3])) + "</p>")
    body.append(f'<div class="res-links"><a class="page-link" href="/event_sbk.html?year={year}&amp;round={ev["code"]}">Full analysis: lap times, sectors, stints →</a></div>')
    body.append(prev_next(prev_ev, next_ev, "sbk", year))
    first = next((rows for _, _, rows in races if rows), [])
    img = og_image(f"img/og/{year}-sbk-{ev['slug']}.png", COLORS["sbk"], f"WorldSBK · Round {ev['round']} · {year}",
                   name, info.get("circuit") or "", [(r[1].split(" #")[0], r[2]) for r in first[:3]])
    wins = [f"{label}: {surname(rows[0][1].split(' #')[0])}" for _, label, rows in races if rows and rows[0][0] == 1]
    desc = f"{title} results at {info.get('circuit') or name}" + (f" ({', '.join(wins)})" if wins else "") + ". Full classifications, Superpole, fastest lap and top speed."
    ld = {"name": title, "sport": "Motorcycle racing", "startDate": ev["start"] or ev["end"], "endDate": ev["end"],
          "eventStatus": "https://schema.org/EventScheduled",
          "location": {"@type": "Place", "name": info.get("circuit") or name,
                       "address": {"@type": "PostalAddress", "addressCountry": info.get("country") or ""}},
          "superEvent": {"@type": "SportsEvent", "name": f"FIM Superbike World Championship {year}"}}
    sub = f"{esc(info.get('name') or '')} · {esc(info.get('circuit') or '')} · {date_range(ev['start'], ev['end'])} · Round {ev['round']}"
    write(path, page(path, f"{title} results: Race 1, Superpole Race, Race 2 · Overrevving", desc, f"{title} results", sub,
                     "\n".join(b for b in body if b),
                     [("Overrevving", "/"), ("Results", "/results/"), (str(year), f"/results/{year}/"), (f"WorldSBK {name}", None)],
                     "sbk", img, ld))
    return {"path": path, "winners": [rows[0] if rows else None for _, _, rows in races]}


# ------------------------------------------------------------------- F1 -----
def f1_events(year):
    s = load(f"data/f1/{year}_season.json") or {}
    drivers = {d["id"]: f"{d.get('first', '')} {d.get('last', '')}".strip() for d in s.get("drivers", [])}
    teams = {t["id"]: t.get("name") or t["id"] for t in s.get("teams", [])}
    events, used = [], set()
    for r in s.get("rounds", []):
        res = (s.get("results") or {}).get(str(r["round"])) or {}
        if not res.get("R") and not res.get("Q"):
            continue
        slug = slugify(r.get("name") or r.get("race"))
        if slug in used:
            slug = f"{slug}-{r['round']}"
        used.add(slug)
        days = sorted(str(v)[:10] for v in (r.get("sessions") or {}).values())
        events.append({"year": year, "r": r, "res": res, "name": r.get("race") or r.get("name"), "slug": slug,
                       "drivers": drivers, "teams": teams, "start": days[0] if days else r.get("date"),
                       "end": r.get("date"), "total": len(s.get("rounds", []))})
    return events


def f1_rows(ev, rows):
    out = []
    for i, x in enumerate(rows or []):
        pos, drv, team, laps, status, pts, tm = x[0], x[2], x[3], x[5], x[6], x[7], x[8]
        name = ev["drivers"].get(drv, drv.replace("_", " ").title())
        gap = tm if tm else ("DNF" if status not in ("Finished", "Lapped") and not str(status).startswith("+") else status)
        out.append((pos, name, ev["teams"].get(team, team), gap, pts_str(pts)))
    return out


def f1_page(ev, prev_ev, next_ev):
    year, r, res = ev["year"], ev["r"], ev["res"]
    path = f"results/{year}/f1/{ev['slug']}.html"
    race, sprint = f1_rows(ev, res.get("R")), f1_rows(ev, res.get("S"))
    q = res.get("Q") or []
    pole = (ev["drivers"].get(q[0][1], q[0][1]), next((t for t in reversed(q[0][3:6]) if t), "")) if q else None
    fl = next((x for x in res.get("R") or [] if len(x) > 10 and str(x[9]) == "1"), None)
    title = f"{ev['name']} {year}"
    sents = []
    if race:
        s = f"{race[0][1]} ({race[0][2]}) won the {title} at {r.get('circuit')}, {r.get('locality')}, on {nice_date(r.get('date'))}"
        if len(race) > 2:
            s += f", ahead of {race[1][1]} and {race[2][1]}"
        sents.append(s + ".")
    else:
        sents.append(f"{title} at {r.get('circuit')}, {date_range(ev['start'], ev['end'])}.")
    if sprint:
        sents.append(f"{sprint[0][1]} won the Sprint.")
    if pole:
        sents.append(f"Pole position: {pole[0]} in {pole[1]}.")
    if fl:
        sents.append(f"Fastest lap: {ev['drivers'].get(fl[2], fl[2])}, {fl[10]}.")
    body = [f'<p class="res-intro">{esc(" ".join(sents))}</p>',
            kpis([("Winner", race[0][1] if race else "", race[0][2] if race else ""),
                  ("Sprint", sprint[0][1] if sprint else "", sprint[0][2] if sprint else ""),
                  ("Pole", pole[0] if pole else "", pole[1] if pole else ""),
                  ("Fastest lap", ev["drivers"].get(fl[2], fl[2]) if fl else "", fl[10] if fl else "")])]
    cols = [("Pos", "num"), ("Driver", "name"), ("Team", "team"), ("Time / gap", "time"), ("Pts", "num")]
    body.append(table(f"Race – {title}", race, cols))
    body.append(table(f"Sprint – {title}", sprint, cols))
    if q:
        body.append(f'<p class="res-note"><b>Qualifying:</b> ' + esc(", ".join(
            f"{x[0]}. {ev['drivers'].get(x[1], x[1])} {next((t for t in reversed(x[3:6]) if t), '')}" for x in q[:3])) + "</p>")
    body.append(f'<div class="res-links"><a class="page-link" href="/f1_event.html?year={year}&amp;round={r["round"]}">Full analysis: lap times, tyres, pit stops →</a></div>')
    body.append(prev_next(prev_ev, next_ev, "f1", year))
    img = og_image(f"img/og/{year}-f1-{ev['slug']}.png", COLORS["f1"], f"Formula 1 · Round {r['round']} · {year}",
                   ev["name"], r.get("circuit") or "", [(x[1], x[2]) for x in race[:3]])
    desc = (f"{race[0][1]} won the {title}" + (f" ahead of {surname(race[1][1])} and {surname(race[2][1])}" if len(race) > 2 else "") + "." if race else sents[0]) + " Full race classification, sprint, pole position and fastest lap."
    ld = {"name": title, "sport": "Formula 1", "startDate": ev["start"] or ev["end"], "endDate": ev["end"],
          "eventStatus": "https://schema.org/EventScheduled",
          "location": {"@type": "Place", "name": r.get("circuit"),
                       "address": {"@type": "PostalAddress", "addressLocality": r.get("locality") or "", "addressCountry": r.get("country") or ""}},
          "superEvent": {"@type": "SportsEvent", "name": f"FIA Formula One World Championship {year}"}}
    if race:
        ld["winner"] = {"@type": "Person", "name": race[0][1]}
    sub = f"{esc(r.get('circuit') or '')}, {esc(r.get('locality') or '')} · {date_range(ev['start'], ev['end'])} · Round {r['round']} of {ev['total']}"
    write(path, page(path, f"F1 {title} results: race, qualifying, fastest lap · Overrevving", desc, f"F1 {title} results", sub,
                     "\n".join(b for b in body if b),
                     [("Overrevving", "/"), ("Results", "/results/"), (str(year), f"/results/{year}/"), (f"F1 {r.get('name')}", None)],
                     "f1", img, ld))
    return {"path": path, "winner": race[0] if race else None, "pole": pole}


# ---------------------------------------------------------------- hubs ------
def season_hub(year, moto, sbk, f1, coming=(), coming_sbk=()):
    path = f"results/{year}/index.html"
    body = [f'<p class="res-intro">Every {year} race result on Overrevving: winners of each MotoGP, Moto2 and Moto3 Grand Prix, '
            f'every WorldSBK round and every Formula 1 Grand Prix, with links to the full classification and the lap-by-lap analysis.</p>']
    results = bool(moto or sbk or f1)
    if not results:
        body = [f'<p class="res-intro">MotoGP, Moto2 and Moto3 Grands Prix and WorldSBK rounds of {year}: dates, session times, race pace and forecasts. '
                'The results are added after every race.</p>']
    tools = SimpleNamespace(esc=esc, date_range=date_range)
    body.append(previews.upcoming_table(tools, f"Next Grands Prix of {year}", "Grand Prix", coming))
    body.append(previews.upcoming_table(tools, f"Next WorldSBK rounds of {year}", "Round", coming_sbk))
    std = "".join(f'<a class="page-link" href="{standings_href(year, k)}">{l} {year} standings</a>'
                  for k, l in (("motogp", "MotoGP"), ("moto2", "Moto2"), ("moto3", "Moto3"), ("sbk", "WorldSBK"), ("f1", "Formula 1"))
                  if year <= calendar_io.series_season(k, SEASON))
    if std:
        body.append(f'<div class="res-links">{std}</div>')

    def w(row):
        return row[1].split(" #")[0] if row and row[0] == 1 else ""
    if moto:
        rows = "".join(f'<tr><td class="num">{e["index"] + 1}</td><td class="name"><a href="/{p["path"]}">{esc(e["name"])} GP</a></td>'
                       f'<td class="time">{nice_date(e["end"])}</td>'
                       + "".join(f'<td class="name">{esc("Cancelled" if (cls == "motogp" and p["cancelled"] and not p["winners"].get(cls)) else w(p["winners"].get(cls)))}</td>' for cls, *_ in MOTO_CLASSES)
                       + "</tr>" for e, p in moto)
        body.append(f'<section class="res-card"><h2>MotoGP, Moto2 and Moto3 {year} winners</h2><div class="res-scroll"><table class="res-table">'
                    f'<thead><tr><th class="num">Rd</th><th class="name">Grand Prix</th><th class="time">Date</th><th class="name">MotoGP</th>'
                    f'<th class="name">Moto2</th><th class="name">Moto3</th></tr></thead><tbody>{rows}</tbody></table></div></section>')
    if sbk:
        rows = "".join(f'<tr><td class="num">{e["round"]}</td><td class="name"><a href="/{p["path"]}">{esc(e["name"])}</a></td>'
                       f'<td class="time">{nice_date(e["end"])}</td>' + "".join(f'<td class="name">{esc(w(x))}</td>' for x in p["winners"]) + "</tr>"
                       for e, p in sbk)
        body.append(f'<section class="res-card"><h2>WorldSBK {year} winners</h2><div class="res-scroll"><table class="res-table">'
                    f'<thead><tr><th class="num">Rd</th><th class="name">Round</th><th class="time">Date</th><th class="name">Race 1</th>'
                    f'<th class="name">Superpole Race</th><th class="name">Race 2</th></tr></thead><tbody>{rows}</tbody></table></div></section>')
    if f1:
        rows = "".join(f'<tr><td class="num">{e["r"]["round"]}</td><td class="name"><a href="/{p["path"]}">{esc(e["name"])}</a></td>'
                       f'<td class="time">{nice_date(e["end"])}</td><td class="name">{esc(p["winner"][1] if p["winner"] else "")}</td>'
                       f'<td class="name">{esc(p["pole"][0] if p["pole"] else "")}</td></tr>' for e, p in f1)
        body.append(f'<section class="res-card"><h2>Formula 1 {year} winners</h2><div class="res-scroll"><table class="res-table">'
                    f'<thead><tr><th class="num">Rd</th><th class="name">Grand Prix</th><th class="time">Date</th><th class="name">Winner</th>'
                    f'<th class="name">Pole</th></tr></thead><tbody>{rows}</tbody></table></div></section>')
    years_nav = years_links(year)
    body.append(years_nav)
    if not results:
        write(path, page(path, f"MotoGP and WorldSBK {year}: dates, times and forecasts · Overrevving",
                         f"Every MotoGP, Moto2 and Moto3 Grand Prix and WorldSBK round of {year}: dates, session times, race pace and race forecasts.",
                         f"{year} season", f"{len(coming)} Grands Prix · {len(coming_sbk)} WorldSBK rounds", "\n".join(b for b in body if b),
                         [("Overrevving", "/"), ("Results", "/results/"), (str(year), None)], "motogp"))
        return
    write(path, page(path, f"{year} race results: MotoGP, Moto2, Moto3, WorldSBK and F1 winners · Overrevving",
                     f"All {year} race winners and results: MotoGP, Moto2 and Moto3 Grands Prix, WorldSBK rounds and Formula 1 Grands Prix, with full classifications.",
                     f"{year} season results", f"{len(moto)} Grands Prix · {len(sbk)} WorldSBK rounds · {len(f1)} F1 races",
                     "\n".join(b for b in body if b), [("Overrevving", "/"), ("Results", "/results/"), (str(year), None)], "motogp"))


ALL_YEARS = []


def years_links(current=None):
    a = "".join(f'<a class="page-link" href="/results/{y}/">{"<b>" if y == current else ""}{y}{"</b>" if y == current else ""}</a>' for y in ALL_YEARS)
    return f'<nav class="res-links" aria-label="Seasons">{a}</nav>'


def archive(summary):
    path = "results/index.html"
    body = ['<p class="res-intro">Race results archive of Overrevving: every MotoGP, Moto2, Moto3, WorldSBK and Formula 1 race since '
            f'{min(ALL_YEARS)}, with winners, full classifications, pole positions, fastest laps and links to the lap-by-lap analysis.</p>']
    for y in ALL_YEARS:
        m, s, f, coming, coming_sbk = summary[y]
        soon_sbk = " · ".join(f'<a href="/{e["path"]}">{esc(e["name"])}</a>' for e in coming_sbk)
        soon = " · ".join(f'<a href="/{e["path"]}">{esc(e["name"])}</a>' for e in coming)
        std = " · ".join(f'<a href="{standings_href(y, k)}">{l}</a>' for k, l in (("motogp", "MotoGP"), ("moto2", "Moto2"), ("moto3", "Moto3"), ("sbk", "WorldSBK"), ("f1", "F1"))
                         if y <= calendar_io.series_season(k, SEASON))
        gps = " · ".join(f'<a href="/{p["path"]}">{esc(e["name"])}</a>' for e, p in m)
        sbks = " · ".join(f'<a href="/{p["path"]}">{esc(e["name"])}</a>' for e, p in s)
        f1s = " · ".join(f'<a href="/{p["path"]}">{esc(e["r"].get("name") or e["name"])}</a>' for e, p in f)
        body.append(f'<section class="res-card"><h2><a href="/results/{y}/">{y} season</a></h2><div class="res-list">'
                    + (f"<p><b>Next Grands Prix:</b> {soon}</p>" if soon else "")
                    + (f"<p><b>Next WorldSBK rounds:</b> {soon_sbk}</p>" if soon_sbk else "")
                    + (f"<p><b>MotoGP · Moto2 · Moto3:</b> {gps}</p>" if gps else "")
                    + (f"<p><b>WorldSBK:</b> {sbks}</p>" if sbks else "")
                    + (f"<p><b>Formula 1:</b> {f1s}</p>" if f1s else "")
                    + (f"<p><b>Standings {y}:</b> {std}</p>" if std else "") + "</div></section>")
    write(path, page(path, "Race results archive: MotoGP, WorldSBK and F1 by season · Overrevving",
                     "Every MotoGP, Moto2, Moto3, WorldSBK and Formula 1 race result by season: winners, classifications, pole positions and fastest laps.",
                     "Results archive", f"Seasons {min(ALL_YEARS)}–{max(ALL_YEARS)}", "\n".join(body),
                     [("Overrevving", "/"), ("Results", None)], "motogp"))


def seasons():
    ys = []
    for p in glob.glob(os.path.join(BASE_DIR, "data", "calendars", "*.json")):
        n = os.path.splitext(os.path.basename(p))[0]
        if n.isdigit() and int(n) <= calendar_io.latest_season(SEASON) and os.path.isdir(os.path.join(BASE_DIR, "data", "rounds", n)):
            ys.append(int(n))
    return sorted(ys, reverse=True)


def main():
    here, past_years = SimpleNamespace(**globals()), seasons()
    upcoming, sbk_archive = previews.upcoming(here), previews.sbk_past(here, past_years)
    upcoming_sbk = previews.upcoming_sbk(here, sbk_archive)
    ALL_YEARS.extend(sorted({*past_years, *upcoming, *upcoming_sbk}, reverse=True))
    summary = {}
    for year in ALL_YEARS:
        cal = calendar_io.load_calendar(year)
        out, coming, coming_sbk = {}, upcoming.get(year, []), upcoming_sbk.get(year, [])
        open_paths = {e["path"] for e in coming + coming_sbk}
        weekends = [e for e in moto_weekends(year, cal) if f"results/{year}/motogp/{e['slug']}.html" not in open_paths]
        rounds = [e for e in sbk_events(year, cal) if f"results/{year}/sbk/{e['slug']}.html" not in open_paths]
        for key, events, fn in (("moto", weekends + coming, moto_page), ("sbk", rounds + coming_sbk, sbk_page),
                                ("f1", f1_events(year), f1_page)):
            out[key] = []
            for i, e in enumerate(events):
                around = (events[i - 1] if i else None, events[i + 1] if i + 1 < len(events) else None)
                if e.get("preview") and key == "sbk":
                    previews.sbk_page(here, e, *around, sbk_archive)
                elif e.get("preview"):
                    previews.preview_page(here, e, *around, past_years)
                else:
                    out[key].append((e, fn(e, *around)))
        summary[year] = (out["moto"], out["sbk"], out["f1"], coming, coming_sbk)
        season_hub(year, *summary[year])
    if ALL_YEARS:
        archive(summary)
    save_pictures()
    # remove pages / images of events that no longer exist
    removed = 0
    for pattern in ("results/**/*.html", "img/og/*.png"):
        for p in glob.glob(os.path.join(BASE_DIR, pattern), recursive=True):
            rel = os.path.relpath(p, BASE_DIR).replace(os.sep, "/")
            if rel not in kept:
                os.remove(p)
                removed += 1
    pages = sum(1 for k in kept if k.endswith(".html"))
    print(f"✓ pagine risultati: {pages} ({sum(1 for k in kept if k.endswith('.png'))} immagini), "
          f"{len(written)} aggiornate, {removed} rimosse")


if __name__ == "__main__":
    main()
