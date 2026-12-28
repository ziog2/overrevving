#!/usr/bin/env python3
"""
sitemap.xml for search engines, rebuilt from the data already in the repository (no network).

Lists the main pages and every event page that really has data:
  MotoGP/Moto2/Moto3  event*.html?year=<y>&round=<Rnn>   when data/rounds/<y>/<class>/<SHORT>.json exists
  WorldSBK            event_sbk.html?year=<y>&round=<code> rounds of data/rounds/<y>/sbk with results
  MXGP, MX2, SX       event_mx.html?cat=<class>&year=<y>&round=<code>   same rule
  MotoGP tests        test_event.html?year=<y>&test=<Tnn> tests of the season with data, already started
  Formula 1           f1_event.html?year=<y>&round=<n>     rounds of data/f1/<y>_season.json with data
Also: standings of past seasons and the static results pages (results/).
Every season found in data/calendars/ (up to the current one) is included, so past seasons added
later appear on their own. Each address lists the same page in the other languages of the site
(hreflang, ?lang=it|de|fr: js/i18n.js). <lastmod> = the "updated" date of the round file (or the race date),
so the file only changes when the data changes. Run as the last data step of the workflow.
"""
import glob
import json
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

BASE_DIR = calendar_io.BASE_DIR
SITE_URL = "https://overrevving.it"
SEASON = calendar_io.load_season()
TESTS_YEAR = 2026  # SITE_TESTS_YEAR in js/season.js
LANGS = ("it", "de", "fr")  # js/i18n.js; English is the address without ?lang=
TODAY = date.today().isoformat()
MOTOGP_PAGES = {"motogp": "event.html", "moto2": "event_moto2.html", "moto3": "event_moto3.html"}


OFFROAD = ("mxgp", "mx2", "sx450", "sx250e", "sx250w")


def load(path):
    try:
        with open(os.path.join(BASE_DIR, path), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def seasons():
    years = []
    for p in glob.glob(os.path.join(BASE_DIR, "data", "calendars", "*.json")):
        name = os.path.splitext(os.path.basename(p))[0]
        if name.isdigit() and int(name) <= calendar_io.latest_season(SEASON):
            years.append(int(name))
    return sorted(years, reverse=True)


def day(s):
    s = str(s or "")[:10]
    return s if len(s) == 10 and s[4] == "-" and s <= TODAY else None


def build():
    urls = [("", None), ("calendar.html", None), ("motogp.html", None), ("practice.html", None),
            *((f"practice.html?cat={c}", None) for c in ("moto2", "moto3", "sbk")), ("f1.html", None), ("f1_habits.html", None),
            ("forecast.html", None), *((f"forecast.html?cat={c}", None) for c in ("moto2", "moto3", "sbk", "f1")),
            ("category.html?cat=moto2", None), ("category.html?cat=moto3", None), ("category.html?cat=sbk", None),
            *((f"category.html?cat={c}", None) for c in OFFROAD)]
    for year in seasons():
        cal = calendar_io.load_calendar(year)
        race_day = {cls: {r.get("round"): r.get("date") for r in cal.get("series", {}).get(cls, [])}
                    for cls in MOTOGP_PAGES}
        for i, gp in enumerate(cal.get("motogp_rounds", [])):
            for cls, page in MOTOGP_PAGES.items():
                rf = load(f"data/rounds/{year}/{cls}/{gp.get('short')}.json")
                if not rf:
                    continue
                urls.append((f"{page}?year={year}&round={gp['round']}",
                             day(rf.get("updated")) or day(race_day[cls].get(i + 1))))
        for r in cal.get("series", {}).get("sbk", []):
            rf = load(f"data/rounds/{year}/sbk/{r.get('code')}.json") if r.get("code") else None
            if rf and any((rf.get("globals", {}).get("STATIC_EVENT_DATA", {}).get(r["code"]) or {}).values()):
                urls.append((f"event_sbk.html?year={year}&round={r['code']}", day(r.get("date"))))
        for cls in OFFROAD:
            for r in cal.get("series", {}).get(cls, []):
                rf = load(f"data/rounds/{year}/{cls}/{r.get('code')}.json") if r.get("code") else None
                if rf and any((rf.get("globals", {}).get("STATIC_EVENT_DATA", {}).get(r["code"]) or {}).values()):
                    urls.append((f"event_mx.html?cat={cls}&year={year}&round={r['code']}", day(r.get("date"))))
        if year == TESTS_YEAR:
            for t in cal.get("motogp_tests", []):
                if day(t.get("date")):
                    urls.append((f"test_event.html?year={year}&test={t['round']}", day(t.get("endDate")) or day(t.get("date"))))
        f1 = load(f"data/f1/{year}_season.json") or {}
        for r in f1.get("rounds", []):
            if r.get("data") and os.path.exists(os.path.join(BASE_DIR, "data", "rounds", str(year), "f1", f"{int(r['round']):02d}.json")):
                urls.append((f"f1_event.html?year={year}&round={r['round']}", day(r.get("date"))))

    # standings of past seasons (the current one is listed above without ?year)
    pages = (("motogp", "motogp.html?"), ("moto2", "category.html?cat=moto2&"), ("moto3", "category.html?cat=moto3&"),
             ("sbk", "category.html?cat=sbk&"), ("f1", "f1.html?"),
             *((c, f"category.html?cat={c}&") for c in OFFROAD))
    for year in seasons():
        urls += [(f"{page}year={year}", None) for cat, page in pages if year < calendar_io.series_season(cat, SEASON)]
    # static results pages (build_results_pages.py): lastmod = date of their last change in content
    for p in sorted(glob.glob(os.path.join(BASE_DIR, "results", "**", "*.html"), recursive=True)):
        rel = os.path.relpath(p, BASE_DIR).replace(os.sep, "/")
        urls.append((rel[:-len("index.html")] if rel.endswith("index.html") else rel, None))

    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
    for path, lastmod in urls:
        page = f"{SITE_URL}/{path}"
        versions = {"en": page, **{l: f"{page}{'&' if '?' in path else '?'}lang={l}" for l in LANGS}}
        links = "".join(f'<xhtml:link rel="alternate" hreflang="{l}" href="{u}"/>' for l, u in [*versions.items(), ("x-default", page)])
        for u in versions.values():
            out.append((f"  <url><loc>{u}</loc>" + (f"<lastmod>{lastmod}</lastmod>" if lastmod else "") + links + "</url>").replace("&", "&amp;"))
    out.append("</urlset>")
    return "\n".join(out) + "\n", len(urls)


def main():
    text, n = build()
    path = os.path.join(BASE_DIR, "sitemap.xml")
    old = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
    if old != text:
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(text)
        print(f"✓ scritto sitemap.xml ({n} indirizzi)")
    else:
        print(f"sitemap.xml invariata ({n} indirizzi)")


if __name__ == "__main__":
    main()
