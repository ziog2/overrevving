#!/usr/bin/env python3
"""
Overrevving - season and Grand Prix commentary written by an AI model, for motogp.html,
category.html, f1.html and the MotoGP / Moto2 / Moto3 / WorldSBK event pages.

Writes data/commentary/<year>/<category>.json:
  general   {round, version, hash, text}        the championship as a whole
  riders    name -> {the same}            one short text per rider: the page shows those of the
                                       visitor's favourite riders
Writes data/commentary/gp/<year>/<class>/<GP>.json:
  sessions  sprint | race -> {the same}   a short text on the Sprint and one on the race (WorldSBK:
                                       race1 | spr | race2, MXGP and MX2: race1 | race2, Supercross:
                                       race, or main1-3; <GP> = code of the round), from the
                                       numbers of build_round_files.js (index.json lists the GPs)
The favourites are known only to the visitor's browser and an API key cannot go in a public
page, so every text is written here once and the page picks the ones it needs.

Model: gpt-oss-120b on the free plan of Groq (OpenAI-compatible API). The key is the GitHub
Actions secret GROQ_API_KEY: without it this script does nothing.
Free plan limits (Dec 2026): 10 requests/min, 100/day, 8,000 tokens/min, 200,000/day. So a text
is written again only when the facts behind it change, requests are spaced out, a run makes at
most MAX_REQUESTS of them and the following runs carry on. Order: seasons in progress, their
Grands Prix from the latest, past seasons, past Grands Prix, events of MXGP, MX2 and Supercross.

The model receives only facts computed from the results, already interpreted ("beaten by team-mate
... in qualifying 4-15"): asked to compare by itself, it gets the direction wrong. Each text is then
checked by the code (numbers not in the facts, direction of the team-mate comparison, words that
bring in outside knowledge) and by a second request that looks for statements the facts contradict.
A text that fails is thrown away and asked again with the reason (MAX_TRIES times).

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
MAX_REQUESTS = 20
TOKENS_PER_MINUTE = 8000
OUTPUT_PER_MINUTE = 0  # set by translate_texts.py: some models have a limit on the answers too
VERSION = 5  # raise it when the prompts or the facts change: every text is written again
MAX_TRIES = 5
BATCH = 4
LABELS = {"motogp": "MotoGP", "moto2": "Moto2", "moto3": "Moto3", "sbk": "WorldSBK", "f1": "Formula 1"}
# Off-road championships: season in progress only and best riders only, after all the others, because
# the free daily tokens are not enough for every rider of ten championships
OFFROAD = {"mxgp": "MXGP (motocross)", "mx2": "MX2 (motocross)", "sx450": "Supercross 450SX", "sx250e": "Supercross 250SX East",
           "sx250w": "Supercross 250SX West"}
OFFROAD_RIDERS = 10

SYSTEM = (
    "You write short commentary in English for a motorcycle racing statistics site. The readers already see the "
    "standings, so do not open with position or points: explain the season. Pick the two or three facts that matter "
    "most, link them and say what they mean. Use ONLY the facts given: no outside knowledge (nationality, home race, "
    "age, experience, injuries, transfers) and no causes that are not in the facts. When you compare riders, keep the "
    "comparison exactly as the facts state it. Never calculate new numbers: every figure you write must appear in the "
    "facts, as digits. At most four figures per text. A race 'without points' was "
    "ridden and finished outside the points or not finished, never missed. Use the surname instead of pronouns, once per sentence: 'the second half brought 50 points', not "
    "'Smith saw Smith's second half bring 50 points'. Plain, lively "
    "sentences, no emojis, no markdown, no headings. Example of the style, on an invented rider: 'Smith qualified like "
    "a front-runner and raced like a midfielder. Beating team-mate Brown on Saturdays never turned into points, and "
    "the second part of the season brought far fewer than the first.'"
)
CHECKER = (
    "You are a strict fact checker for a motorcycle racing site. For each text list every statement that the facts "
    "contradict or do not support: wrong direction of a comparison, wrong rider, figure given to the wrong thing, "
    "invented cause. Pay attention to who is ahead of whom, to 'more', 'better', 'best', 'only' and to what each number "
    "measures. Report a statement only if you can quote the fact it contradicts, or if no fact says anything about it: "
    "what follows from the facts is right. Opinions, omissions and fair wording are not errors. List only the texts with errors: an empty list if "
    "every text is right."
)

GP_CLASSES = ("motogp", "moto2", "moto3", "sbk", "f1")
GP_OFFROAD = ("mxgp", "mx2", "sx450", "sx250e", "sx250w")  # after everything else: the daily quota is small
GP_SESSIONS = {"sprint": "Sprint", "race": "race", "race1": "Race 1", "spr": "Superpole Race", "race2": "Race 2",
               "main1": "Race 1", "main2": "Race 2", "main3": "Race 3"}  # main1-3: Supercross Triple Crown
GP_SYSTEM = (
    "You write short race reports in English for a motorcycle racing statistics site. The readers already see the "
    "classification: explain how the race went. Use ONLY the facts given: no outside knowledge (nationality, home race, "
    "championship, injuries, tyres, overtaking places) and no causes that are not in the facts. Never calculate new "
    "numbers: every figure you write must appear in the facts, as digits. At most five figures per text. Keep every "
    "comparison exactly as the facts state it. A rider who 'did not finish' retired or crashed: do not say which. "
    "Write first name and surname the first time a rider appears, then the surname (never the first name alone) instead "
    "of pronouns. Say that a rider led from start to finish only when the facts say 'led every lap'. "
    "Plain, lively sentences, no emojis, no markdown, no headings."
)


def wording(cat, text):
    """The instructions are written for motorcycles: the same ones for Formula 1."""
    if cat != "f1":
        return text
    for a, b in (("motorcycle racing", "Formula 1"), ("was ridden and", "was started and"), ("rider", "driver")):
        text = text.replace(a, b)
    return text


class Stop(Exception):
    """No more requests in this run."""


class Unusable(Stop):
    """The model did not answer in the right shape to this request; the next one can go well."""


class TooLarge(Stop):
    """Over the limits of the model for a single request: to ask in smaller parts."""


def fmt(v):
    return f"{v:g}"


def count(n, word):
    return f"{n} {word}" + ("" if n == 1 else "s")


def ranks(riders, key):
    """rider -> place in the ranking of `key` points (same points, same place)."""
    vals = sorted((r.get(key) or 0 for r in riders), reverse=True)
    return {r["name"]: vals.index(r.get(key) or 0) + 1 for r in riders}


def verdict(t, x, sprint, race):
    """The comparison of rider x with the team-mate, in words whose direction cannot be misread."""
    mate, y = t["riders"][1 - x], 1 - x
    won, lost, level = [], [], []
    for key, label in (("quali", "in qualifying"), ("sprint", f"in the {sprint}s both finished"), ("race", f"in the {race}s both finished"), ("pts", "on points")):
        if key not in t:
            continue
        a, b = t[key][x], t[key][y]
        score = "" if key == "pts" else f" {fmt(a)}-{fmt(b)}"
        (won if a > b else lost if a < b else level).append(label + score)
    return "; ".join(text + " " + " and ".join(where) for text, where in
                     ((f"beat team-mate {mate}", won), (f"beaten by team-mate {mate}", lost), (f"level with team-mate {mate}", level)) if where)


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
    sprint = "Superpole Race" if cat == "sbk" else "Qualifying Race" if cat in ("mxgp", "mx2") else "sprint"
    event = "Grand Prix" if cat in ("mxgp", "mx2") else "main event" if cat in OFFROAD else "race" if cat == "f1" else "main race"
    race = "main event" if cat.startswith("sx") else "race" if cat == "f1" else "main race"
    long = "race" if cat == "f1" else "main race"
    pole = "fastest qualifying time" if cat in OFFROAD else "pole"
    start = {"mxgp": "Qualifying Race", "mx2": "Qualifying Race"}.get(cat, "qualifying" if cat in OFFROAD else "grid")
    names = [e.get("name") for e in cal]
    riders = sorted(riders, key=lambda r: -(r.get("pts") or 0))
    lead = riders[0]["pts"] or 0
    gained = {g[0]: (g[1], g[2]) for g in stats["gained"]}
    mate = {t["riders"][x]: verdict(t, x, sprint, race) for t in stats["teammates"] for x in (0, 1)}
    for t in stats["teammates"]:  # F1: median qualifying gap, when it says the same as the head to head
        gap, (a, b) = t.get("gap") or 0, t["quali"]
        if gap and a != b and (gap < 0) == (a > b):
            fast = 0 if gap < 0 else 1
            for x in (0, 1):
                mate[t["riders"][x]] += (f"; usually {abs(gap):.3f} seconds {'faster' if x == fast else 'slower'} than "
                                         f"{t['riders'][1 - x]} in qualifying")
    status = f"Season finished after {done} rounds." if done == total else f"{done} of {total} rounds done, {total - done} to go."

    spr_rank, race_rank = ranks(riders, "sprint_pts"), ranks(riders, "long_pts")
    last = min(4, done)
    form = ranks([{"name": r["name"], "last": sum((r.get("history") or [])[done - last:done])} for r in riders], "last")
    lines, top6 = {}, []
    for i, r in enumerate(riders):
        n, h = r["name"], (r.get("history") or [])[:done]
        pts = r.get("pts") or 0
        if not h or (not pts and i >= 25) or (cat in OFFROAD and i >= OFFROAD_RIDERS):
            continue
        # Too few races to tell a season: the model fills the text with things that are not in the facts
        if (stats.get("fewRaces") or {}).get(n, done) * 2 < done:
            continue
        bits = [f"{n} ({r.get('team') or 'no team'}): number {i + 1} in the championship"]
        if i:
            gap = f"{fmt(lead - pts)} points behind {riders[0]['name']}"
        else:
            gap = f"{fmt(pts - (riders[1].get('pts') or 0))} points ahead of {riders[1]['name']}" if len(riders) > 1 else ""
        if i < 5 and gap:
            bits.append(gap)
        won = [count(stats[key][n], label) for key, label in
               (("wins", f"{event} win"), ("podiums", f"{event} podium"), ("sprintWins", f"{sprint} win"), ("poles", pole)) if stats[key].get(n)]
        bits.append(", ".join(won) if won else f"no wins, podiums or {pole}s")
        if i < 6:
            top6.append("; ".join([f"{bits[0]} with {fmt(pts)} points"] + bits[1:]))
        a, b = spr_rank[n], race_rank[n]
        # Many riders share the last place of the ranking with no points at all: that is not a strength
        if stats["sprintWins"] and r.get("sprint_pts" if a < b else "long_pts") and abs(a - b) >= 2 and min(a, b) <= 15:
            strong, weak = (f"{sprint}s", f"{long}s") if a < b else (f"{long}s", f"{sprint}s")
            bits.append(f"stronger in {strong} (number {min(a, b)} of all {wording(cat, 'riders')} on points) than in {weak} (number {max(a, b)})")
        zero = sum(stats["zeros"].get(n, []))
        if zero:
            bits.append(f"left {count(zero, race)} without points")
        elif pts and gained.get(n, (0, 0))[1] >= done * 0.6:
            bits.append("never left a main event without points" if race == "main event" else f"never left a {long} started without points")
        first, second, half = split_points(h)
        if done >= 6 and first and second and max(first, second) >= 10:
            if 0.87 <= second / first <= 1.15:
                bits.append("scored at the same pace all season")
            else:
                bits.append(f"{'much ' if not 0.6 < second / first < 1.6 else ''}{'better' if second > first else 'worse'} in the second part "
                            f"of the season ({fmt(second)} points) than in the first ({fmt(first)} points)")
        top = max(range(len(h)), key=lambda k: h[k])
        if h[top]:
            bits.append(f"best weekend: {names[top]}, {fmt(h[top])} points")
        if done >= 8 and pts and abs(form[n] - i - 1) >= 3 and i < 15:
            bits.append(f"number {form[n]} on points over the last {last} rounds, {'better' if form[n] < i + 1 else 'worse'} than the championship position")
        g, races = gained.get(n, (0, 0))
        if races >= 3 and abs(g) >= 1:
            bits.append(f"{'gains' if g > 0 else 'loses'} {abs(g):g} positions per {race} on average between {start} and finish")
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
            leaders.append((top, f"{names[k]} (round {k + 1})"))
    general = [status, wording(cat, "Best riders:")] + top6
    if len(leaders) > 1:
        led = "; ".join(f"{n} from {g}" for n, g in leaders)
        general.append(f"The championship lead changed hands {count(len(leaders) - 1, 'time')}, in this order: {led} until {'the end' if done == total else 'now'}")
    else:
        general.append(f"{leaders[0][0]} led the championship after every round")
    if cons and not cat.startswith("sx"):  # Supercross has no official points of the makes in each class
        cons = sorted(cons, key=lambda c: -(c["pts"] or 0))
        table = ", ".join(f"{c['name'].title() if len(c['name']) > 3 and cat != 'f1' else c['name']} {fmt(c['pts'])} points" for c in cons)
        general.append(f"Constructors' championship, {'won by' if done == total else 'led by'} the first in this list: {table}")
    general.append(f"{count(len(stats['wins']), wording(cat, 'different rider'))} won {event}s over the season (all {wording(cat, 'riders')}, not only those above)")
    return done, status, "\n".join(general), lines


def digest(text):
    return hashlib.sha1(f"{VERSION}\n{text}".encode()).hexdigest()[:12]


def numbers(text):
    return {n.replace(",", ".") for n in re.findall(r"\d+(?:[.,]\d+)?", text)}


OUTSIDE = r"home (?:race|round|soil|crowd|grand prix|gp|\w+ round)|compatriot|rookie|veteran|injur\w*|spaniard|italian rider|countryman"
AHEAD = r"held (?:\w+ )?own|matched|beat|beating|beats|out-?\w+ed|out-?\w+ing|ahead of|edged|edging|better of"
BEHIND = r"behind|beaten by|lost to|losing to|trailed|trailing|second to|out-?\w+ed by"


MISSED = r"sat out|sitting out|absen\w+|miss(?:ed|ing) (?:\w+ ){0,2}(?:races?|rounds?|events?|weekends?)"  # those races were ridden
# The best weekend in the facts is the best one of that rider, not of everybody
RECORD = (r"\b(?:season|year)['\u2019]s (?:top|best|highest|biggest|largest|strongest)\b(?! personal)|"
          r"\b(?:highest|biggest|largest|top|best) (?:[\w-]+ ){0,3}(?:of|in|across) the (?:season|year|championship)\b")
INVENTED = r"last lap|final lap|last corner|final corner|fans|crowds?"


def problems(text, source):
    """What the code itself can find wrong in a text."""
    out = []
    if not 60 <= len(text) <= 1500 or re.search(r"[<>*#]", text):
        out.append("wrong length or format")
    extra = numbers(text) - numbers(source)
    if extra:
        out.append("figures not in the facts: " + ", ".join(sorted(extra)))
    found = re.search(rf"\b(?:{OUTSIDE})\b", text, re.I)
    if found:
        out.append(f"outside knowledge: {found.group(0)}")
    for pattern, why in ((MISSED, "a race without points was ridden, not missed"), (INVENTED, "not in the facts")):
        found = re.search(rf"\b(?:{pattern})\b", text, re.I)
        if found and found.group(0).lower() not in source.lower():
            out.append(f"{why}: {found.group(0)}")
    if "best weekend:" in source and (found := re.search(RECORD, text, re.I)):
        out.append(f"the best weekend is only the best of that rider, not of the championship: {found.group(0)}")
    if re.search(r"\w-point-\w", text):
        out.append("figures with decimals must be written as digits")
    if re.search(r"\b([A-Z][^\W\d_]{2,})\b[^.;]*\b\1['\u2019]s\b", text):
        out.append("the same surname twice in a sentence")
    # Direction of the team-mate comparison, when the facts give only one
    won, lost = (re.search(rf"{w} team-mate ([^;]+?) (?:in|on) ", source) for w in ("beat", "beaten by"))
    if bool(won) != bool(lost) and "level with team-mate" not in source:
        mate = re.escape((won or lost).group(1).split()[-1])
        for m in re.finditer(rf"([^.;]*?)\b(?:team-?mate|{mate})\b", text, re.I):
            near = m.group(1)[-45:]
            below = re.search(rf"\b(?:{BEHIND})\b", near, re.I)
            above = not below and re.search(rf"\b(?:{AHEAD})\b", near, re.I)
            if (won and below) or (lost and above):
                out.append("wrong direction: the facts say " + (won or lost).group(0).strip())
                break
    return out


WHOLE_LEAD = (r"\b(?:led|leading|ahead|in front|in the lead)\b(?: \w+){0,3}? (?:from (?:the )?start|from lights|throughout|every (?:lap|circuit)|"
              r"all (?:the )?(?:\w+ )?laps|the whole|the entire)(?! until)|\b(?:from )?(?:start|lights|pole) to (?:finish|flag|the flag|the line)\b")


def gp_problems(text, source, riders):
    """What the code finds wrong in the report of a race; riders = names of everybody in it."""
    out = []
    found = re.search(WHOLE_LEAD, text, re.I)
    if found and "Leader at the end of the lap" in source:
        out.append(f"the lead changed during the race, see the leaders in the facts: {found.group(0)}")
    found = re.search(r"\b(?:all|every|the other) (?:the )?riders?\b", text, re.I)
    if found:
        out.append(f"the facts say nothing on all the riders: {found.group(0)}")
    surnames = [n.split()[-1] for n in riders]
    for name in sorted({n for n in surnames if surnames.count(n) > 1}):
        if re.search(rf"\b{re.escape(name)}\b", text) and not any(n in text for n in riders if n.split()[-1] == name):
            out.append(f"two riders are called {name}: write the first name")
    words = {w for n in riders for w in n.split()[1:]}
    for first in sorted({n.split()[0] for n in riders} - words):
        if re.search(rf"\b{re.escape(first)}\b(?! [^\W\d_a-z]| (?:van|de|di|del|vd)\b)", text):
            out.append(f"first name alone, use the surname: {first}")
    return out


calls = 0
ready_at = 0.0

# Refused requests count for the daily quota too: asking again at every run (every few minutes)
# would keep it full for ever. After a refusal nothing is asked for PAUSE_HOURS.
PAUSE_HOURS = 6
PAUSE = os.path.join(DATA, "commentary", "pause.json")


def pause():
    with open(PAUSE, "w", encoding="utf-8") as f:
        json.dump({"until": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + PAUSE_HOURS * 3600))}, f)
        f.write("\n")


def paused():
    until = (read(PAUSE) or {}).get("until") or ""
    return until if until > time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()) else None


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
            usage = doc.get("usage") or {}
            wait = (usage.get("total_tokens") or 4000) * 60 / TOKENS_PER_MINUTE
            if OUTPUT_PER_MINUTE:
                wait = max(wait, (usage.get("completion_tokens") or OUTPUT_PER_MINUTE) * 60 / OUTPUT_PER_MINUTE)
            ready_at = time.time() + wait + 1
            return json.loads(doc["choices"][0]["message"]["content"])
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")
            invalid, detail = "json_validate_failed" in detail, detail[:300]
            if invalid and not attempt:  # the answer was cut or not in the right shape: ask once more
                ready_at = time.time() + 45
                continue
            if invalid:
                raise Unusable(detail) from e
            if "Request too large" in detail:
                raise TooLarge(detail) from e
            wait = float(e.headers.get("retry-after") or 60)
            if e.code == 429 and "per day" in detail:
                pause()
            if e.code != 429 or attempt or wait > 45:
                raise Stop(f"HTTP {e.code}: {detail}") from e
            time.sleep(wait + 1)
        except (OSError, ValueError, KeyError, IndexError, TypeError) as e:
            raise Stop(f"no usable answer: {e!r}") from e


def due(entry, h):
    return not entry or entry.get("hash") != h and (entry.get("failed") != h or entry.get("tries", 0) < MAX_TRIES)


def clean(text):
    text = re.sub("[\u2010\u2011]", "-", str(text or ""))
    return re.sub(r"\s+", " ", text).strip()


def check(source, texts, cat):
    """name -> errors found by the model in its own texts, read again next to the facts."""
    item = {"type": "object", "properties": {"name": {"type": "string", "enum": list(texts)},
                                             "errors": {"type": "array", "items": {"type": "string"}}},
            "required": ["name", "errors"], "additionalProperties": False}
    listed = "\n".join(f"[{n}] {t}" for n, t in texts.items())
    out = ask(f"Facts:\n{source}\n\nTexts to check:\n{listed}",
              {"type": "object", "properties": {"texts": {"type": "array", "items": item}}, "required": ["texts"], "additionalProperties": False},
              system=wording(cat, CHECKER))
    found = {x["name"]: x["errors"] for x in out["texts"]}
    return {n: found.get(n, []) for n in texts}


def approve(source, facts_of, texts, cat, more=lambda n, text: []):
    """(name -> text that passed every check, name -> why it was thrown away)."""
    texts = {n: clean(t) for n, t in texts.items()}
    bad = {n: found for n, t in texts.items() if (found := problems(t, facts_of[n]) + more(n, t))}
    good = {n: t for n, t in texts.items() if n not in bad}
    if good:
        bad.update({n: errors for n, errors in check(source, good, cat).items() if errors})
    for n, errors in bad.items():
        print(f"  rejected {n}: {texts[n]} {errors}")
    return {n: t for n, t in good.items() if n not in bad}, {n: "; ".join(e)[:300] for n, e in bad.items()}


def again(name, old):
    """Tells the model why its previous text was thrown away."""
    return f"\nThe previous text on {name} was wrong, do not repeat the error: {old['error']}" if old and old.get("error") else ""


def entry(old, text, h, rnd, error=""):
    """New entry; a text written from other facts stays only if it is of this VERSION."""
    if text:
        return {"round": rnd, "version": VERSION, "hash": h, "text": text}
    keep = dict(old) if old and old.get("version") == VERSION else {"version": VERSION, "round": rnd, "text": ""}
    keep["tries"] = keep.get("tries", 0) + 1 if keep.get("failed") == h else 1
    keep["failed"], keep["error"] = h, error
    return keep


def update(cat, year, live):
    data = facts(cat, year, live)
    if not data:
        return
    rnd, status, general, riders = data
    path = os.path.join(DATA, "commentary", str(year), f"{cat}.json")
    doc = read(path) or {"season": year, "category": cat, "general": None, "riders": {}}
    title = f"{(LABELS | OFFROAD)[cat]} {year}"
    text_schema = {"type": "string"}
    # Texts of an older version are dropped at once
    if (doc["general"] or {}).get("version") != VERSION:
        doc["general"] = None
    kept = {n: e for n, e in doc["riders"].items() if e.get("version") == VERSION and n in riders}
    gone, doc["riders"] = len(kept) < len(doc["riders"]), kept

    def save():
        doc["model"] = MODEL.split("/")[-1]
        doc["updated"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")

    if gone:
        save()

    # Texts written before a check was added: the old one stays on the page until the new one is ready
    for e, source in [(doc["general"], f"{title}\n{general}")] + [(doc["riders"].get(n), f"{title}\n{status}\n{f}") for n, f in riders.items()]:
        if e and e.get("text") and e.get("hash") and problems(e["text"], source):
            e["hash"] = None

    h = digest(general)
    while due(doc["general"], h):
        out = ask(f"{title} championship. Facts:\n{general}\n\nWrite 90 to 130 words on the championship as a whole: how the title "
                  "was decided, then the most telling stories behind it." + again("the championship", doc["general"]),
                  {"type": "object", "properties": {"text": text_schema}, "required": ["text"], "additionalProperties": False},
                  system=wording(cat, SYSTEM))
        source = f"{title}\n{general}"
        ok, bad = approve(source, {"championship": source}, {"championship": out.get("text")}, cat)
        doc["general"] = entry(doc["general"], ok.get("championship"), h, rnd, bad.get("championship", ""))
        save()

    while True:
        names = [n for n, f in riders.items() if due(doc["riders"].get(n), digest(f))][:BATCH]
        if not names:
            break
        listed = "\n".join(riders[n] for n in names)
        item = {"type": "object", "properties": {"name": {"type": "string", "enum": names}, "text": text_schema},
                "required": ["name", "text"], "additionalProperties": False}
        out = ask(f"{title} championship. {status} Facts, one {wording(cat, 'rider')} per line:\n{listed}\n\n" +
                  wording(cat, "For each rider write 35 to 55 words on that rider's season, using only that rider's line. Vary the "
                               "opening and the angle from rider to rider.") + "".join(again(n, doc["riders"].get(n)) for n in names),
                  {"type": "object", "properties": {"riders": {"type": "array", "items": item}}, "required": ["riders"],
                   "additionalProperties": False}, system=wording(cat, SYSTEM))
        texts = {x.get("name"): x.get("text") for x in out.get("riders") or [] if x.get("name") in names}
        ok, bad = approve(f"{title}. {status}\n{listed}", {n: f"{title}\n{status}\n{riders[n]}" for n in names}, texts, cat)
        for n in names:
            doc["riders"][n] = entry(doc["riders"].get(n), ok.get(n), digest(riders[n]), rnd, bad.get(n, ""))
        save()
    print(f"✓ commentary {year} {cat}: up to date")


def lap_text(sec):
    return f"{sec:.3f} seconds" if sec < 60 else f"{int(sec // 60)}'{sec % 60:06.3f}"


def gp_facts(doc, sess):
    """Facts of a Sprint or race, or None until its lap times are in the GP file."""
    g, gp = doc.get("globals") or {}, doc.get("short")
    st = ((g.get("EVENT_STATS_DATA") or {}).get(gp) or {}).get(sess)
    if not st:
        return None
    riders, k = st["riders"], st["kpi"]
    home = sorted((r for r in riders if isinstance(r.get("pos"), int)), key=lambda r: r["pos"])
    if len(home) < 3 or not home[0].get("avgPace"):
        return None
    name = GP_SESSIONS[sess]
    win, second, third = home[:3]

    def start(r):
        return "from pole position" if r.get("grid") == 1 else f"from {r['grid']} on the grid" if r.get("grid") else ""

    out = [f"{win['rider']} won {name if name[-1].isdigit() else 'the ' + name} {start(win)}".strip() + (f", {k['margin']:.3f} seconds ahead of {second['rider']}" if k.get("margin") is not None else ""),
           f"Second: {second['rider']} {start(second)}".strip(), f"Third: {third['rider']} {start(third)}".strip(), f"Distance: {k['laps']} laps"]
    if doc.get("cls") == "sbk":
        chart = ((g.get("EVENT_RACE_CHART_DATA") or {}).get(gp) or {}).get(sess) or {}
    else:
        chart = ((g.get("EVENT_LAP_CHARTS_DATA") or {}).get("SPR" if sess == "sprint" else "RAC") or {}).get(gp) or {}
    chart = chart.get("riders") or {}
    led = []
    for i in range(k["laps"] or 0):
        first = next((n for n, pos in chart.items() if i < len(pos) and pos[i] == 1), None)
        if first and (not led or led[-1][0] != first):
            led.append([first, i + 1])
    if len(led) == 1 and led[0][0] == win["rider"]:
        out.append(f"{win['rider']} led every lap")
    elif 1 < len(led) <= 6:
        out.append("Leader at the end of the lap, in this order: " + ", then ".join(f"{n} from lap {lap}" for n, lap in led))
    elif led:
        out.append(f"The lead changed hands {len(led) - 1} times between laps")
    pole = next((r for r in riders if r.get("grid") == 1), None)
    if pole and pole is not win:
        out.append(f"{pole['rider']} started from pole position and " + (f"finished number {pole['pos']}" if pole in home else "did not finish"))
    if k.get("fastestLap"):
        out.append(f"Fastest lap: {k['fastestLap']['rider']}, {lap_text(k['fastestLap']['sec'])} on lap {k['fastestLap']['lap']}")
    if (k.get("mostGained") or {}).get("gained", 0) >= 3:
        m = k["mostGained"]
        out.append(f"Best recovery: {m['rider']}, from {m['grid']} on the grid to number {m['pos']} ({m['gained']} places gained)")
    lost = min((r for r in home if r.get("gained") is not None), key=lambda r: r["gained"], default=None)
    if lost and lost["gained"] <= -4:
        out.append(f"Biggest drop among the finishers: {lost['rider']}, from {lost['grid']} on the grid to number {lost['pos']}")
    pace = min((r for r in home if r.get("avgPace") and (r.get("cleanLaps") or 0) >= (k["laps"] or 0) * 0.6), key=lambda r: r["avgPace"], default=None)
    if pace:
        out.append(f"Best average race pace: {pace['rider']}" + ("" if pace is win else f", better than the winner {win['rider']}"))
    out_of = [r["rider"] for r in riders if r.get("status") == "OUTSTND" and r not in home and (r.get("grid") or 99) <= 12]
    if out_of:
        out.append("Did not finish, among those who started in the first 12: " + ", ".join(out_of))
    track = str(k.get("weather") or "").split("|")[0].strip()
    if track:
        out.append(f"Track condition: {track.lower()}")
    return "\n".join(out)


def offroad_facts(doc, sess):
    """Facts of a motocross race or Supercross main event, or None until its lap times are in the round file."""
    gp = doc.get("short")
    stats = ((doc.get("globals") or {}).get("EVENT_STATS_DATA") or {}).get(gp) or {}
    st = stats.get(sess)
    if not st or (sess == "race" and "main1" in stats):  # Triple Crown: one text for each of the three races
        return None
    riders, k = st["riders"], st["kpi"]
    home = sorted((r for r in riders if isinstance(r.get("pos"), int)), key=lambda r: r["pos"])
    if len(home) < 3 or not home[0].get("avgPace"):
        return None
    name = {"race": "the main event"}.get(sess) or GP_SESSIONS[sess]
    both = doc.get("format") == "East/West Showdown"  # one race for both coasts, this page shows one of them
    win = home[0]

    def gate(r):
        return f" with gate pick number {r['grid']}" if r.get("grid") else ""

    out = ["Riders of the East and West championships raced together: these facts are about one of the two only"] if both else []
    if win["pos"] == 1:
        lead = k.get("margin") is not None and home[1]["pos"] == 2
        out.append(f"{win['rider']} won {name}{gate(win)}" + (f", {k['margin']:.3f} seconds ahead of {home[1]['rider']}" if lead else ""))
    out += [f"Number {r['pos']}: {r['rider']}{gate(r)}" for r in home[win["pos"] == 1:3]]
    out.append(f"Distance: {k['laps']} laps")
    if k.get("holeshot"):
        out.append(f"{'Holeshot (first out of the first turn)' if k.get('officialHoleshot') else 'First across the line after the start'}: {k['holeshot']}")
    led = k.get("mostLed")
    if led:
        out.append(f"{led['rider']} led every lap" if led["laps"] == k["laps"] else f"Most laps in the lead: {led['rider']}, {led['laps']} of {k['laps']}")
    if k.get("fastestLap"):
        out.append(f"Fastest lap: {k['fastestLap']['rider']}, {lap_text(k['fastestLap']['sec'])} on lap {k['fastestLap']['lap']}")
    back = k.get("comeback") or {}
    if back.get("places", 0) >= 3:
        out.append(f"Best comeback: {back['rider']}, number {back['from']} after the start and number {back['pos']} at the finish ({back['places']} places)")
    pace = min((r for r in home if r.get("avgPace") and (r.get("cleanLaps") or 0) >= (k["laps"] or 0) * 0.6), key=lambda r: r["avgPace"], default=None)
    if pace:
        out.append(f"Best average race pace: {pace['rider']}" + ("" if pace is win else f", better than {win['rider']}"))
    lost = [r["rider"] for r in riders if r.get("status") == "OUTSTND" and r not in home and (r.get("start") or 99) <= 10]
    if lost:
        out.append("Did not finish, among the first 10 after the start: " + ", ".join(lost))
    return "\n".join(out)


def f1_facts(doc, sess):
    """Facts of a Formula 1 Sprint or race, from data/f1/stats (build_f1_event_stats.py)."""
    st = doc["sessions"].get({"sprint": "S", "race": "R"}.get(sess)) or {}
    k, drivers = st.get("kpi"), st.get("drivers") or []
    home = [d for d in drivers if d["pos"]]
    if len(home) < 3 or not home[0].get("pace"):
        return None
    name = {d["code"]: d["name"] for d in drivers}

    def start(d):
        return " from pole position" if d["grid"] == 1 else f" from {d['grid']} on the grid" if d["grid"] else ""

    win, second, third = home[:3]
    out = [f"{win['name']} ({win['team']}) won the {GP_SESSIONS[sess]}{start(win)}" + (f", {k['margin']:.3f} seconds ahead of {second['name']}" if k["margin"] else ""),
           f"Second: {second['name']} ({second['team']}){start(second)}", f"Third: {third['name']} ({third['team']}){start(third)}", f"Distance: {k['laps']} laps"]
    led = st.get("leaders") or []
    if len(led) == 1 and led[0][0] == win["code"]:
        out.append(f"{win['name']} led every lap")
    elif 1 < len(led) <= 6:
        out.append("Leader at the end of the lap, in this order: " + ", then ".join(f"{name.get(c, c)} from lap {lap}" for c, lap in led))
    elif led:
        out.append(f"The lead changed hands {len(led) - 1} times between laps, pit stops included")
    pole = next((d for d in drivers if d["grid"] == 1), None)
    if pole and pole is not win:
        out.append(f"{pole['name']} started from pole position and " + (f"finished number {pole['pos']}" if pole["pos"] else "did not finish"))
    if st.get("fastest"):
        f = st["fastest"]
        out.append(f"Fastest lap: {name.get(f['code'], f['code'])}, {lap_text(f['time'])}" + (f" on lap {f['lap']}" if f["lap"] else ""))
    moved = [d for d in home if d["gained"] is not None and d["status"] != "Retired"]
    if moved:
        up, down = max(moved, key=lambda d: d["gained"]), min(moved, key=lambda d: d["gained"])
        if up["gained"] >= 3:
            out.append(f"Best recovery: {up['name']}, from {up['grid']} on the grid to number {up['pos']} ({up['gained']} places gained)")
        if down["gained"] <= -4:
            out.append(f"Biggest drop among the finishers: {down['name']}, from {down['grid']} on the grid to number {down['pos']}")
    pace = min((d for d in home if d.get("pace") and d["cleanLaps"] >= k["laps"] * 0.6), key=lambda d: d["pace"], default=None)
    if pace:
        out.append(f"Best average race pace: {pace['name']}" + ("" if pace is win else f", better than the winner {win['name']}"))
    for kind, label in (("SC", "Safety car"), ("VSC", "Virtual safety car"), ("RED", "Race stopped by a red flag")):
        laps = [f"lap {a}" if a == b else f"laps {a} to {b}" for t, a, b in st.get("neutral") or [] if t == kind]
        if laps:
            out.append(f"{label} on {' and on '.join(laps)}")
    for d in home:
        if d.get("added") and d.get("road") and d["road"] <= 10 and d["road"] != d["pos"]:
            out.append(f"{d['name']} crossed the line number {d['road']} and was classified number {d['pos']} after {d['added']} seconds of penalty")
    retired = [d["name"] for d in drivers if not d["pos"] and d["status"] == "Retired" and (d["grid"] or 99) <= 12]
    if retired:
        out.append("Did not finish, among those who started in the first 12: " + ", ".join(retired))
    if k.get("rain"):
        out.append(f"Rain was recorded during the {GP_SESSIONS[sess]}")
    return "\n".join(out)


def update_gp(cat, year, path):
    """The texts of one Grand Prix that are missing or out of date."""
    src = read(path) or {}
    gp = src.get("short")
    facts_for = f1_facts if cat == "f1" else offroad_facts if cat in GP_OFFROAD else gp_facts
    facts_of = {s: f for s in GP_SESSIONS if (f := facts_for(src, s))}
    folder = os.path.join(DATA, "commentary", "gp", str(year), cat)
    target = os.path.join(folder, f"{gp}.json")
    doc = read(target) or {"season": year, "category": cat, "gp": gp, "sessions": {}}
    doc["sessions"] = {s: e for s, e in doc["sessions"].items() if e.get("version") == VERSION}

    def wrong(s, text):
        stats = (((src.get("globals") or {}).get("EVENT_STATS_DATA") or {}).get(gp) or {}).get(s)
        return gp_problems(text, facts_of[s], [r["rider"] for r in stats["riders"]]) if stats and facts_for is gp_facts else []

    # Texts written before a check was added: the old one stays on the page until the new one is ready
    for s, e in doc["sessions"].items():
        if s in facts_of and e.get("text") and e.get("hash") and (found := wrong(s, e["text"])):
            e["hash"], e["error"] = None, "; ".join(found)[:300]
    while True:
        todo = [s for s, f in facts_of.items() if due(doc["sessions"].get(s), digest(f))]
        if not todo:
            return
        name = src["race"] if cat == "f1" else ((src["globals"].get("EVENT_SBK_INFO") or {}).get(gp) or {}).get("name") or next(
            (r.get("name") for r in calendar_io.load_calendar(year).get("motogp_rounds", []) if r.get("short") == gp), gp)
        if cat in GP_OFFROAD:
            name = next((r["name"] for r in (calendar_io.load_calendar(year).get("series") or {}).get(cat, []) if r.get("code") == gp), gp)
        title = f"{(LABELS | OFFROAD)[cat]} {name} {year}"
        listed = "\n\n".join(f"[{s}]\n{facts_of[s]}" for s in todo)
        out = ask(f"{title}. Facts of each session:\n{listed}\n\nFor each session write 45 to 70 words on how it went."
                  + "".join(again(s, doc["sessions"].get(s)) for s in todo),
                  {"type": "object", "properties": {s: {"type": "string"} for s in todo}, "required": todo, "additionalProperties": False},
                  system=wording(cat, GP_SYSTEM))
        ok, bad = approve(f"{title}\n{listed}", {s: f"{title}\n{facts_of[s]}" for s in todo}, {s: out.get(s) for s in todo}, cat, wrong)
        for s in todo:
            doc["sessions"][s] = entry(doc["sessions"].get(s), ok.get(s), digest(facts_of[s]), gp, bad.get(s, ""))
        doc["model"] = MODEL.split("/")[-1]
        doc["updated"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        os.makedirs(folder, exist_ok=True)
        with open(target, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")


def gp_jobs(year, classes=GP_CLASSES):
    """(class, year, GP file) of a season, latest round first and the MotoGP classes together."""
    cal = calendar_io.load_calendar(year)
    gps = [(r["short"], c) for r in reversed(cal.get("motogp_rounds", [])) for c in classes if c in ("motogp", "moto2", "moto3")]
    if "sbk" in classes:
        gps += [(r["code"], "sbk") for r in reversed((cal.get("series") or {}).get("sbk", [])) if r.get("code")]
    gps += [(r["code"], c) for c in classes if c in GP_OFFROAD for r in reversed((cal.get("series") or {}).get(c, [])) if r.get("code")]
    jobs = [(c, year, p) for short, c in gps if os.path.exists(p := os.path.join(DATA, "rounds", str(year), c, f"{short}.json"))]
    folder = os.path.join(DATA, "f1", "stats", str(year))
    if "f1" in classes and os.path.isdir(folder):
        jobs += [("f1", year, os.path.join(folder, f)) for f in sorted(os.listdir(folder), reverse=True)]
    return jobs


def write_gp_indexes(years):
    """index.json = GPs with a text: the event page asks only for files that exist."""
    for year in years:
        for cat in GP_CLASSES + GP_OFFROAD:
            folder = os.path.join(DATA, "commentary", "gp", str(year), cat)
            os.makedirs(folder, exist_ok=True)
            done = sorted(f[:-5] for f in os.listdir(folder) if f != "index.json" and
                          any(e.get("text") for e in (read(os.path.join(folder, f)) or {}).get("sessions", {}).values()))
            if read(os.path.join(folder, "index.json")) != done:
                with open(os.path.join(folder, "index.json"), "w", encoding="utf-8") as f:
                    json.dump(done, f)
                    f.write("\n")


def main():
    if not KEY:
        print("No GROQ_API_KEY: AI commentary skipped")
        return
    if until := paused():
        print(f"AI commentary: daily quota used up, next request after {until}")
        return
    season = calendar_io.load_season()
    root = os.path.join(DATA, "season_stats")
    years = sorted((int(y) for y in os.listdir(root) if y.isdigit()), reverse=True)
    live = {c: calendar_io.series_season(c, season) for c in (*LABELS, *OFFROAD)}
    past = [(c, y) for y in years for c in LABELS if y != live[c]] + [(c, live[c]) for c in OFFROAD]
    gp_years = [y for y in years if os.path.isdir(os.path.join(DATA, "rounds", str(y), "motogp"))]
    jobs = [(c, live[c]) for c in LABELS] + gp_jobs(live["motogp"]) + past + [j for y in gp_years if y != live["motogp"] for j in gp_jobs(y)]
    jobs += [j for y in sorted({*gp_years, *(live[c] for c in GP_OFFROAD)}, reverse=True) for j in gp_jobs(y, GP_OFFROAD)]
    if len(sys.argv) > 1:
        jobs = [j for j in jobs if j[0] == sys.argv[1]]
    try:
        for cat, year, *gp_file in jobs:
            if gp_file:
                update_gp(cat, year, gp_file[0])
            else:
                update(cat, year, live[cat])
    except Stop as e:
        print(f"AI commentary: {e} (continues at the next run)")
    finally:
        write_gp_indexes(sorted({*gp_years, live["motogp"], *(live[c] for c in GP_OFFROAD)}))


if __name__ == "__main__":
    main()
