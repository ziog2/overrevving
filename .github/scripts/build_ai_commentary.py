#!/usr/bin/env python3
"""
Overrevving - season commentary written by an AI model, for motogp.html and category.html.

Writes data/commentary/<year>/<category>.json:
  general   {round, version, hash, text}        the championship as a whole
  riders    name -> {the same}            one short text per rider: the page shows those of the
                                       visitor's favourite riders
The favourites are known only to the visitor's browser and an API key cannot go in a public
page, so every text is written here once and the page picks the ones it needs.

Model: gpt-oss-120b on the free plan of Groq (OpenAI-compatible API). The key is the GitHub
Actions secret GROQ_API_KEY: without it this script does nothing.
Free plan limits (Dec 2026): 10 requests/min, 100/day, 8,000 tokens/min, 200,000/day. So a text
is written again only when the facts behind it change, requests are spaced out, a run makes at
most MAX_REQUESTS of them and the following runs carry on. Past seasons are written once, after
the seasons in progress.

The model receives only facts computed from the results, with every comparison already made
("out-qualified by"): asked to compare by itself, it gets the direction wrong. Each text is
then checked twice: no number that is not among the facts, and a second request that looks for
statements the facts contradict. A text that fails is thrown away and asked again (MAX_TRIES times).

Usage: build_ai_commentary.py [category]   (workflow ai-commentary.yaml)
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
MAX_REQUESTS = 14
TOKENS_PER_MINUTE = 8000
VERSION = 2  # raise it when the prompts or the facts change: every text is written again
MAX_TRIES = 3
BATCH = 7
LABELS = {"motogp": "MotoGP", "moto2": "Moto2", "moto3": "Moto3", "sbk": "WorldSBK"}

SYSTEM = (
    "You write short commentary in English for a motorcycle racing statistics site. The readers already see the "
    "standings with position, points and wins, so never open with those: choose the two or three facts that explain "
    "the season and say what they mean (where the points came from, what cost points, how the season turned, the "
    "team-mate comparison). Use ONLY the facts given: no outside knowledge, no injuries, transfers, quotes or causes "
    "that are not in the facts. Compare two riders only where the facts make that comparison, and keep its direction. "
    "Never calculate new numbers: every figure you write must appear in the facts, as digits. Use at most five figures "
    "per text. Call riders by surname instead of he, she, his or her. Plain, lively sentences, no emojis, no "
    "markdown, no headings."
)
CHECKER = (
    "You are a strict fact checker for a motorcycle racing site. For each text list every statement that the facts "
    "contradict or do not support: wrong direction of a comparison, wrong rider, figure given to the wrong thing, "
    "invented cause. Pay attention to who is ahead of whom, to 'more', 'higher', 'better', 'best', 'only' and to what each number "
    "measures. Opinions and fair wording are not errors. Return an empty list for a text without errors."
)


class Stop(Exception):
    """No more requests in this run."""


def fmt(v):
    return f"{v:g}"


def count(n, word):
    return f"{n} {word}" + ("" if n == 1 else "s")


def ranks(riders, key):
    """rider -> place in the ranking of `key` points (same points, same place)."""
    vals = sorted((r.get(key) or 0 for r in riders), reverse=True)
    return {r["name"]: vals.index(r.get(key) or 0) + 1 for r in riders}


def versus(x, y, win, lose, level):
    """A comparison in words, so that its direction cannot be misread."""
    return level.format(x, y) if x == y else win.format(x, y) if x > y else lose.format(y, x)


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
            q, r, p = t["quali"], t["race"], t["pts"]
            mate[me] = "; ".join((
                versus(q[x], q[y], f"out-qualified team-mate {other} {{}}-{{}}", f"was out-qualified by team-mate {other} {{}}-{{}}",
                       f"level in qualifying with team-mate {other} {{}}-{{}}"),
                versus(r[x], r[y], f"finished ahead of {other} {{}}-{{}} when both finished the race",
                       f"finished behind {other} {{}}-{{}} when both finished the race", f"level with {other} {{}}-{{}} when both finished the race"),
                versus(p[x], p[y], f"scored more points than {other}", f"scored fewer points than {other}", f"same points as {other}")))
    status = f"Season finished after {done} rounds." if done == total else f"{done} of {total} rounds done, {total - done} to go."

    spr_rank, race_rank = ranks(riders, "sprint_pts"), ranks(riders, "long_pts")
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
        for key, label in (("wins", "race win"), ("podiums", "race podium"), ("sprintWins", f"{sprint} win"), ("poles", "pole")):
            if key != "sprintWins" or stats["sprintWins"]:
                bits.append(count(stats[key].get(n, 0), label))
        if stats["sprintWins"]:
            bits.append(f"{fmt(r.get('sprint_pts') or 0)} points in {sprint}s (number {spr_rank[n]} of all riders)")
            bits.append(f"{fmt(r.get('long_pts') or 0)} points in main races (number {race_rank[n]} of all riders)")
        zero = sum(stats["zeros"].get(n, []))
        bits.append("scored in every main race started" if not zero else f"no points in {count(zero, 'main race')} started")
        if done >= 4:
            trend = "stronger second part of the season" if second > first else "weaker second part of the season" if second < first else "steady season"
            bits.append(f"{trend}: {fmt(first)} points in the first {half} rounds, {fmt(second)} in the last {done - half}")
        top = max(range(len(h)), key=lambda k: h[k])
        if h[top]:
            bits.append(f"best weekend {names[top]} with {fmt(h[top])} points")
        bits.append("points in the last rounds: " + ", ".join(f"{names[k]} {fmt(h[k])}" for k in range(max(0, done - 4), done)))
        if n in gained:
            g = gained[n]
            bits.append(f"on average {'gained' if g > 0 else 'lost'} {abs(g):g} positions from grid to finish" if g
                        else "on average finished where the race started")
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
    general.append("Championship lead, round by round: " + "; ".join(f"{n} took the lead at {g}" for n, g in leaders))
    general.append("Constructors: " + ", ".join(f"{c['name']} {fmt(c['pts'])}" for c in cons))
    general.append(f"Different race winners: {len(stats['wins'])}")
    return done, status, "\n".join(general), lines


def digest(text):
    return hashlib.sha1(f"{VERSION}\n{text}".encode()).hexdigest()[:12]


def numbers(text):
    return {n.replace(",", ".") for n in re.findall(r"\d+(?:[.,]\d+)?", text)}


def valid(text, source):
    """Long enough, plain text and no number that is not in the facts."""
    return 60 <= len(text) <= 1500 and not re.search(r"[<>*#]", text) and numbers(text) <= numbers(source)


calls = 0


ready_at = 0.0


def ask(prompt, schema, system=SYSTEM, effort="medium"):
    """One request to the model; the answer is JSON in the shape of `schema`."""
    global calls, ready_at
    for attempt in range(2):
        if calls >= MAX_REQUESTS:
            raise Stop("requests of this run used up")
        calls += 1
        time.sleep(max(0.0, ready_at - time.time()))
        body = {
            "model": MODEL,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
            "reasoning_effort": effort,
            "max_completion_tokens": 4000,
            "response_format": {"type": "json_schema", "json_schema": {"name": "commentary", "strict": True, "schema": schema}},
        }
        req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={
            "Authorization": f"Bearer {KEY}", "Content-Type": "application/json", "User-Agent": "season-commentary/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                doc = json.load(res)
            used = (doc.get("usage") or {}).get("total_tokens") or 4000
            ready_at = time.time() + used * 60 / TOKENS_PER_MINUTE + 1
            return json.loads(doc["choices"][0]["message"]["content"])
        except urllib.error.HTTPError as e:
            wait = float(e.headers.get("retry-after") or 60)
            if e.code != 429 or attempt or wait > 45:
                raise Stop(f"HTTP {e.code}: {e.read()[:300].decode(errors='replace')}") from e
            time.sleep(wait + 1)
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            raise Stop(f"no usable answer: {e!r}") from e


def due(entry, h):
    return not entry or entry.get("hash") != h and (entry.get("failed") != h or entry.get("tries", 0) < MAX_TRIES)


def clean(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()


def check(source, texts):
    """name -> errors found by the model in its own texts, read again next to the facts."""
    item = {"type": "object", "properties": {"name": {"type": "string", "enum": list(texts)},
                                             "errors": {"type": "array", "items": {"type": "string"}}},
            "required": ["name", "errors"], "additionalProperties": False}
    listed = "\n".join(f"[{n}] {t}" for n, t in texts.items())
    out = ask(f"Facts:\n{source}\n\nTexts to check:\n{listed}",
              {"type": "object", "properties": {"texts": {"type": "array", "items": item}}, "required": ["texts"], "additionalProperties": False},
              system=CHECKER)
    found = {x["name"]: x["errors"] for x in out["texts"]}
    return {n: found.get(n, ["not checked"]) for n in texts}


def approve(source, facts_of, texts):
    """name -> text, only for the texts that pass both checks."""
    good = {}
    for n, t in texts.items():
        t = clean(t)
        if valid(t, facts_of[n]):
            good[n] = t
        else:
            print(f"  rejected (numbers or shape) {n}: {t} {sorted(numbers(t) - numbers(facts_of[n]))}")
    if not good:
        return {}
    for n, errors in check(source, good).items():
        if errors:
            print(f"  rejected (facts) {n}: {good.pop(n)} {errors}")
    return good


def entry(old, text, h, rnd):
    """New entry; a text written from other facts stays only if it is of this VERSION."""
    if text:
        return {"round": rnd, "version": VERSION, "hash": h, "text": text}
    keep = dict(old) if old and old.get("version") == VERSION else {"version": VERSION, "round": rnd, "text": ""}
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
    # Texts of an older version are dropped at once
    if (doc["general"] or {}).get("version") != VERSION:
        doc["general"] = None
    doc["riders"] = {n: e for n, e in doc["riders"].items() if e.get("version") == VERSION}

    def save():
        doc["model"] = MODEL.split("/")[-1]
        doc["updated"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")

    h = digest(general)
    while due(doc["general"], h):
        out = ask(f"{title} championship. Facts:\n{general}\n\nWrite 90 to 130 words on the championship as a whole: how the title "
                  "was decided, then the most telling stories behind it.",
                  {"type": "object", "properties": {"text": text_schema}, "required": ["text"], "additionalProperties": False})
        source = f"{title}\n{general}"
        ok = approve(source, {"championship": source}, {"championship": out.get("text")})
        doc["general"] = entry(doc["general"], ok.get("championship"), h, rnd)
        save()

    while True:
        names = [n for n, f in riders.items() if due(doc["riders"].get(n), digest(f))][:BATCH]
        if not names:
            break
        listed = "\n".join(riders[n] for n in names)
        item = {"type": "object", "properties": {"name": {"type": "string", "enum": names}, "text": text_schema},
                "required": ["name", "text"], "additionalProperties": False}
        out = ask(f"{title} championship. {status} Facts, one rider per line:\n{listed}\n\n"
                  "For each rider write 35 to 55 words on that rider's season, using only that rider's line. Vary the "
                  "opening and the angle from rider to rider.",
                  {"type": "object", "properties": {"riders": {"type": "array", "items": item}}, "required": ["riders"],
                   "additionalProperties": False})
        texts = {x.get("name"): x.get("text") for x in out.get("riders") or [] if x.get("name") in names}
        ok = approve(f"{title}. {status}\n{listed}", {n: f"{title}\n{status}\n{riders[n]}" for n in names}, texts)
        for n in names:
            doc["riders"][n] = entry(doc["riders"].get(n), ok.get(n), digest(riders[n]), rnd)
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
    if len(sys.argv) > 1:
        jobs = [j for j in jobs if j[0] == sys.argv[1]]
    try:
        for cat, year in jobs:
            update(cat, year, live[cat])
    except Stop as e:
        print(f"AI commentary: {e} (continues at the next run)")


if __name__ == "__main__":
    main()
