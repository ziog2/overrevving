"""Season calendars shared by the site and the scripts.

data/calendars/<year>.json is the single source for:
  - series:        race calendar of every championship (round, name, date, weather)
  - motogp_rounds: Grand Prix list used by the MotoGP/Moto2/Moto3 event pages
  - motogp_tests:  MotoGP official tests
Written in a compact, diff-friendly layout (one event per line).
"""
import json
import os

BASE_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def season_path():
    return os.path.join(BASE_DIR, "data", "season.json")


def load_season():
    with open(season_path(), encoding="utf-8") as f:
        return json.load(f)


def series_season(cat, season=None):
    """Season in progress of a championship: each one changes year at its own
    first race (series_rollover.py). Default: the MotoGP season."""
    season = season or load_season()
    return int(season.get("series", {}).get(cat) or season["year"])


def latest_season(season=None):
    """Newest season already started by any championship."""
    season = season or load_season()
    return max([int(season["year"]), *map(int, season.get("series", {}).values())])


def calendar_path(year):
    return os.path.join(BASE_DIR, "data", "calendars", f"{year}.json")


def load_calendar(year):
    path = calendar_path(year)
    if not os.path.exists(path):
        return {"year": int(year), "series": {}, "motogp_rounds": [], "motogp_tests": []}
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def dump_calendar(doc):
    def line(obj):
        return json.dumps(obj, ensure_ascii=False)

    def block(items, indent):
        pad = " " * indent
        if not items:
            return "[]"
        return "[\n" + ",\n".join(pad + "  " + line(i) for i in items) + "\n" + pad + "]"

    parts = ['{', f'  "year": {int(doc["year"])},', '  "series": {']
    series = doc.get("series", {})
    keys = list(series.keys())
    for n, k in enumerate(keys):
        comma = "," if n < len(keys) - 1 else ""
        parts.append(f'    {line(k)}: {block(series[k], 4)}{comma}')
    parts.append("  },")
    parts.append(f'  "motogp_rounds": {block(doc.get("motogp_rounds", []), 2)},')
    parts.append(f'  "motogp_tests": {block(doc.get("motogp_tests", []), 2)}')
    parts.append("}")
    return "\n".join(parts) + "\n"


def save_calendar(doc):
    """Write the calendar file; returns True if its content changed."""
    path = calendar_path(doc["year"])
    text = dump_calendar(doc)
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            if f.read() == text:
                return False
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
    return True
