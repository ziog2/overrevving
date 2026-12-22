#!/usr/bin/env python3
"""
Overrevving - season commentary written by an AI model, for motogp.html and category.html.

Writes data/commentary/<year>/<category>.json:
  general   {round, hash, text}        the championship as a whole
  riders    name -> {round, hash, text}  one short text per rider: the page shows those of the
                                       visitor's favourite riders
The favourites are known only to the visitor's browser and an API key cannot go in a public
page, so every text is written here once and the page picks the ones it needs.

Model: gpt-oss-120b on the free plan of Groq (OpenAI-compatible API). The key is the GitHub
Actions secret GROQ_API_KEY: without it this script does nothing.
Free plan limits (Dec 2026): 10 requests/min, 100/day, 8,000 tokens/min. So a text is written
again only when the facts behind it change, a run makes at most MAX_REQUESTS requests and the
following runs carry on. Past seasons are written once, after the seasons in progress.

The model receives only facts computed from the results; a text with a number that is not
among those facts is thrown away and asked again at the next run (MAX_TRIES times).
"""

import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402
from build_season_stats import load_standings, read  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
KEY = os.environ.get("GROQ_API_KEY", "").strip()
URL = os.environ.get("AI_API_URL", "https://api.groq.com/openai/v1/chat/completions")
MODEL = os.environ.get("AI_MODEL") or "openai/gpt-oss-120b"
MAX_REQUESTS = 4
MAX_TRIES = 3
BATCH = 7
LABELS = {"motogp": "MotoGP", "moto2": "Moto2", "moto3": "Moto3", "sbk": "WorldSBK"}

SYSTEM = (
    "You write short commentary in English for a motorcycle racing statistics site. Interpret the season: what "
    "decided it, strengths, weaknesses, trends. Do not just list the figures. Use ONLY the facts given: no outside "
    "knowledge, no injuries, transfers, quotes or causes that are not in the facts. Never calculate new numbers: every "
    "figure you write must appear in the facts. Write figures as digits. Refer to riders by name and never use "
    "gendered pronouns. Plain, lively sentences, no emojis, no markdown, no headings."
)


class Stop(Exception):
    """No more requests in this run."""


def fmt(v):
    return f"{v:g}"


def split_points(history):
    half = len(history) // 2
    return sum(history[:half]), sum(history[half:]), half


def facts(cat, year, live):
    """(rounds done, facts of the championship, rider -> facts)."""
    stats = read(os.path.join(DATA, "season_stats", str(year), f"{cat}.json"))
    riders, cons, _ = load_standings(cat, year, live)
    if not stats or not riders:
        return None
    cal = calendar_io.load_calendar(year).get("series", {}).get(cat, [])
    done, total = stats["rounds"], len(cal)
    sprint = "Superpole Race" if cat == "sbk" else "sprint"
    names = [e.get("name") for e in cal]
    riders = sorted(riders, key=lambda r: -(r.get("pts") or 0))
    lead = riders[0]["pts"] or 0
    gained = {g[0]: g[1] for g in stats["gained"]}
    mate = {}
    for t in stats["teammates"]:
        a, b = t["riders"]
        for me, other, x, y in ((a, b, 0, 1), (b, a, 1, 0)):
            mate[me] = (f"against team-mate {other}: qualifying {t['quali'][x]}-{t['quali'][y]}, "
                        f"races {t['race'][x]}-{t['race'][y]}, points {fmt(t['pts'][x])}-{fmt(t['pts'][y])}")
    status = f"Season finished after {done} rounds." if done == total else f"{done} of {total} rounds done, {total - done} to go."

    lines = {}
    for i, r in enumerate(riders):
        n, h = r["name"], (r.get("history") or [])[:done]
        pts = r.get("pts") or 0
        if not h or (not pts and i >= 25):
            continue
        first, second, half = split_points(h)
        bits = [f"{n} ({r.get('team') or 'no team'}): position {i + 1}, {fmt(pts)} points"]
        if i:
            bits.append(f"{fmt(lead - pts)} points behind the leader {riders[0]['name']}")
            bits.append(f"{fmt((riders[i - 1].get('pts') or 0) - pts)} behind position {i}")
        elif len(riders) > 1:
            bits.append(f"{fmt(pts - (riders[1].get('pts') or 0))} ahead of {riders[1]['name']}")
        for key, label in (("wins", "race wins"), ("podiums", "race podiums"), ("sprintWins", f"{sprint} wins"), ("poles", "poles")):
            if key != "sprintWins" or stats["sprintWins"]:
                bits.append(f"{stats[key].get(n, 0)} {label}")
        if r.get("sprint_pts"):
            bits.append(f"{fmt(r['sprint_pts'])} points in {sprint}s and {fmt(r.get('long_pts') or 0)} in main races")
        bits.append(f"{sum(stats['zeros'].get(n, []))} main races started without scoring")
        if done >= 4:
            bits.append(f"{fmt(first)} points in the first {half} rounds, {fmt(second)} in the last {done - half}")
        top = max(range(len(h)), key=lambda k: h[k])
        if h[top]:
            bits.append(f"best weekend {names[top]} with {fmt(h[top])} points")
        bits.append("points in the last rounds: " + ", ".join(f"{names[k]} {fmt(h[k])}" for k in range(max(0, done - 4), done)))
        if n in gained:
            bits.append(f"on average {gained[n]:+g} positions from grid to finish")
        if n in mate:
            bits.append(mate[n])
        lines[n] = "; ".join(bits)

    # Championship leader after each round
    run, leaders = {r["name"]: 0 for r in riders}, []
    for k in range(done):
        for r in riders:
            h = r.get("history") or []
            run[r["name"]] += h[k] if k < len(h) else 0
        top = max(run, key=run.get)
        if not leaders or leaders[-1][0] != top:
            leaders.append((top, names[k]))
    general = [status, "Riders:"] + [lines[r["name"]] for r in riders[:6] if r["name"] in lines]
    general.append("Championship leaders: " + ", ".join(f"{n} from {g}" for n, g in leaders))
    general.append("Constructors: " + ", ".join(f"{c['name']} {fmt(c['pts'])}" for c in cons))
    general.append(f"Different race winners: {len(stats['wins'])}")
    return done, status, "\n".join(general), lines


def digest(text):
    return hashlib.sha1(text.encode()).hexdigest()[:12]


def numbers(text):
    return {n.replace(",", ".") for n in re.findall(r"\d+(?:[.,]\d+)?", text)}


def valid(text, source):
    """Long enough, plain text and no number that is not in the facts."""
    return 60 <= len(text) <= 1500 and not re.search(r"[<>*#]", text) and numbers(text) <= numbers(source)


calls = 0


def ask(prompt, schema):
    """One request to the model; the answer is JSON in the shape of `schema`."""
    global calls
    for attempt in range(2):
        if calls >= MAX_REQUESTS:
            raise Stop("requests of this run used up")
        calls += 1
        body = {
            "model": MODEL,
            "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": prompt}],
            "reasoning_effort": "low",
            "max_completion_tokens": 3000,
            "response_format": {"type": "json_schema", "json_schema": {"name": "commentary", "strict": True, "schema": schema}},
        }
        req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={
            "Authorization": f"Bearer {KEY}", "Content-Type": "application/json", "User-Agent": "season-commentary/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                return json.loads(json.load(res)["choices"][0]["message"]["content"])
        except urllib.error.HTTPError as e:
            wait = float(e.headers.get("retry-after") or 60)
            if e.code != 429 or attempt or wait > 45:
                raise Stop(f"HTTP {e.code}: {e.read()[:300].decode(errors='replace')}") from e
            time.sleep(wait + 1)
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            raise Stop(f"no usable answer: {e!r}") from e


def due(entry, h):
    return not entry or entry.get("hash") != h and (entry.get("failed") != h or entry.get("tries", 0) < MAX_TRIES)


def store(old, text, source, h, rnd):
    """New entry; the previous text stays when the new one is not valid."""
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    if valid(text, source):
        return {"round": rnd, "hash": h, "text": text}
    print(f"  text rejected: {text[:120]!r} {sorted(numbers(text) - numbers(source))}")
    keep = dict(old or {"text": ""})
    keep["tries"] = keep.get("tries", 0) + 1 if keep.get("failed") == h else 1
    keep["failed"] = h
    return keep


def update(cat, year, live):
    data = facts(cat, year, live)
    if not data:
        return
    rnd, status, general, riders = data
    path = os.path.join(DATA, "commentary", str(year), f"{cat}.json")
    doc = read(path) or {"season": year, "category": cat, "general": None, "riders": {}}
    title = f"{LABELS[cat]} {year}"
    text_schema = {"type": "string"}

    def save():
        doc["model"] = MODEL.split("/")[-1]
        doc["updated"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")

    h = digest(general)
    if due(doc["general"], h):
        out = ask(f"{title} championship. Facts:\n{general}\n\nWrite 90 to 130 words on the championship as a whole.",
                  {"type": "object", "properties": {"text": text_schema}, "required": ["text"], "additionalProperties": False})
        doc["general"] = store(doc["general"], out.get("text"), f"{title}\n{general}", h, rnd)
        save()

    todo = [n for n, f in riders.items() if due(doc["riders"].get(n), digest(f))]
    for i in range(0, len(todo), BATCH):
        names = todo[i:i + BATCH]
        listed = "\n".join(riders[n] for n in names)
        item = {"type": "object", "properties": {"name": {"type": "string", "enum": names}, "text": text_schema},
                "required": ["name", "text"], "additionalProperties": False}
        out = ask(f"{title} championship. {status} Facts, one rider per line:\n{listed}\n\n"
                  "For each rider write 35 to 55 words on that rider's season, using only that rider's line.",
                  {"type": "object", "properties": {"riders": {"type": "array", "items": item}}, "required": ["riders"],
                   "additionalProperties": False})
        texts = {x.get("name"): x.get("text") for x in out.get("riders") or []}
        for n in names:
            doc["riders"][n] = store(doc["riders"].get(n), texts.get(n), f"{title}\n{status}\n{riders[n]}", digest(riders[n]), rnd)
        save()
    print(f"✓ commentary {year} {cat}: up to date")


def main():
    if not KEY:
        print("No GROQ_API_KEY: AI commentary skipped")
        return
    season = calendar_io.load_season()
    root = os.path.join(DATA, "season_stats")
    years = sorted((int(y) for y in os.listdir(root) if y.isdigit()), reverse=True)
    live = {c: calendar_io.series_season(c, season) for c in LABELS}
    jobs = [(c, live[c]) for c in LABELS] + [(c, y) for y in years for c in LABELS if y != live[c]]
    try:
        for cat, year in jobs:
            update(cat, year, live[cat])
    except Stop as e:
        print(f"AI commentary: {e} (continues at the next run)")


if __name__ == "__main__":
    main()
