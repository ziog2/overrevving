#!/usr/bin/env python3
"""
Watchdog of the automatic updates: tells the owner when the data stop.

Opens a GitHub issue (label "avviso-dati") that mentions the owner of the repository: GitHub
sends it by email and to its phone app, so no address or extra account is needed here.
One issue for each problem, closed by itself when the problem is over: two emails in all.
A problem is reported only if it is still there at a second look, RECHECK seconds later.

Problems
  avvii              cron-job.org no longer starts the workflows (token expired, job disabled)
  errori:<file>      the last runs of a workflow failed
  fermo:<file>       no successful run for too long, although nothing failed (runs stuck in the queue)
  parti              the results workflow ends well but one of its optional steps keeps failing
  sito               overrevving.it does not answer, or GitHub Pages stopped publishing the commits
  risultati:<id>     a race finished hours ago and its results are not in data/rounds/

An issue closed by hand is not opened again: never for a race (e.g. cancelled), for a day otherwise.
A check that cannot be done (GitHub API down) neither opens nor closes anything.

Usage: check_updates.py            needs GITHUB_REPOSITORY and GH_TOKEN
       check_updates.py --dry-run  only prints
       check_updates.py --test     also opens and closes a test issue, to try the notification
"""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
REPO = os.environ.get("GITHUB_REPOSITORY", "ziog2/overrevving")
OWNER = REPO.split("/")[0]
API = f"https://api.github.com/repos/{REPO}"
SITE = "https://overrevving.it"
NOW = datetime.now(timezone.utc)
ROME = ZoneInfo("Europe/Rome")
LABEL = "avviso-dati"
SOLVED = "<!-- risolto -->"

NEWS, RESULTS = "update-news.yaml", "update-f1-v3.yaml"
NAMES = {NEWS: "notizie", RESULTS: "risultati e classifiche"}
START_LIMIT = timedelta(minutes=90)      # cron-job.org starts the workflows every 5 minutes
FAIL_LIMIT = timedelta(hours=1)          # one failure is usually a hiccup: the next run fixes it
SUCCESS_LIMIT = {NEWS: timedelta(hours=3), RESULTS: timedelta(hours=36)}  # results: once a day Mon-Thu
DEPLOY_LIMIT = timedelta(minutes=90)
MUTE = timedelta(hours=24)
RECHECK = 600

# Session that must be in data/rounds/<year>/<series>/<code>.json when the weekend is over
LAST_RACE = {"motogp": ("race",), "moto2": ("race",), "moto3": ("race",), "sbk": ("race2",),
             "mxgp": ("race2",), "mx2": ("race2",), "sx450": ("race", "main3"),
             "sx250e": ("race", "main3"), "sx250w": ("race", "main3"), "f1": ("R",)}
RACE_DELAY = timedelta(hours=6)          # after the end of an event with session times
DAY_DELAY = timedelta(hours=14)          # after midnight UTC when only the day is known (US night races)
RACE_WINDOW = timedelta(days=8)


def http(url, data=None, method=None, headers=None):
    """(body, headers); 3 tries when reading. HTTPError 4xx is raised at once."""
    tries = 1 if data is not None else 3
    for i in range(tries):
        try:
            req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read(), r.headers
        except OSError as e:
            if i == tries - 1 or (isinstance(e, urllib.error.HTTPError) and e.code < 500):
                raise
            time.sleep(5 * (i + 1))


def api(path, body=None, method=None, raw=False):
    headers = {"Accept": f"application/vnd.github{'.raw' if raw else ''}+json", "User-Agent": "overrevving-watchdog"}
    if os.environ.get("GH_TOKEN"):
        headers["Authorization"] = f"Bearer {os.environ['GH_TOKEN']}"
    data = json.dumps(body).encode() if body is not None else None
    return json.loads(http(API + path, data, method, headers)[0] or b"null")


def utc(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def rome(d):
    return d.astimezone(ROME).strftime("%d/%m/%Y alle %H:%M")


def runs(workflow):
    """Latest runs of a workflow, newest first.

    GitHub sometimes answers with a list that is hours or days old (30 December 2026: eight false
    alarms). An old list only lacks runs, so several lists are joined, with the run that started this check."""
    found = []
    for query in ("per_page=100", "event=workflow_dispatch&per_page=30", "status=success&per_page=30"):
        found += api(f"/actions/workflows/{workflow}/runs?{query}")["workflow_runs"]
    found += [r for r in api("/actions/runs?per_page=100")["workflow_runs"] + trigger_run()
              if (r.get("path") or "").split("@")[0].endswith("/" + workflow)]
    by_id = {}
    for r in sorted(found, key=lambda r: r["updated_at"]):
        by_id[r["id"]] = r
    return sorted(by_id.values(), key=lambda r: r["created_at"], reverse=True)


def trigger_run():
    try:
        with open(os.environ["GITHUB_EVENT_PATH"], encoding="utf-8") as f:
            return [json.load(f)["workflow_run"]]
    except (KeyError, OSError, ValueError):
        return []


# ------------------------------------------------------------------- checks --
# Each one returns {key: (title, text)} with the problems found.

def check_starts():
    late = {}
    for wf in (NEWS, RESULTS):
        # cron-job.org starts the results only from Friday to Sunday (Italian time)
        if wf == RESULTS and ((NOW - START_LIMIT).astimezone(ROME).weekday() < 4 or NOW.astimezone(ROME).weekday() < 4):
            continue
        last = [r for r in runs(wf) if r["event"] == "workflow_dispatch"]
        if not last or NOW - utc(last[0]["created_at"]) > START_LIMIT:
            late[wf] = rome(utc(last[0]["created_at"])) if last else "mai"
    if not late:
        return {}
    lines = "\n".join(f"- {NAMES[wf]}: ultimo avvio {when}" for wf, when in late.items())
    return {"avvii": ("Gli aggiornamenti non partono più", f"""cron-job.org non avvia più gli aggiornamenti ogni 5 minuti:

{lines}

Nel frattempo il sito si aggiorna solo con gli avvii di riserva di GitHub, poche volte al giorno.

**Cosa fare**
1. Controlla se il token `overrevving-cronjob` è scaduto: [token su GitHub](https://github.com/settings/personal-access-tokens). Se lo è, aprilo e rigeneralo con "Regenerate token".
2. Su [cron-job.org](https://console.cron-job.org/jobs) incolla il nuovo token nell'intestazione `Authorization` dei job, dopo `Bearer `. Non scriverlo qui: questa pagina è pubblica.
3. Controlla che i job siano attivi: dopo molti errori potrebbero essere stati disattivati.""")}


def check_runs():
    out = {}
    for wf in (NEWS, RESULTS):
        done = [r for r in runs(wf) if r["status"] == "completed" and r["conclusion"] not in ("cancelled", "skipped")]
        failed = []
        for r in done:
            if r["conclusion"] == "success":
                break
            failed.append(r)
        if failed and (len(failed) >= 3 or NOW - utc(failed[-1]["created_at"]) > FAIL_LIMIT):
            out[f"errori:{wf}"] = (f"Aggiornamento in errore: {NAMES[wf]}", f"""L'aggiornamento di {NAMES[wf]} fallisce dal {rome(utc(failed[-1]['created_at']))} ({len(failed)} volte di fila).

[Ultimo errore]({failed[0]['html_url']})""")
            continue
        good = [r for r in done if r["conclusion"] == "success"]
        if not good or NOW - utc(good[0]["updated_at"]) > SUCCESS_LIMIT[wf]:
            when = rome(utc(good[0]["updated_at"])) if good else "mai"
            out[f"fermo:{wf}"] = (f"Aggiornamento fermo: {NAMES[wf]}", f"""L'ultimo aggiornamento riuscito di {NAMES[wf]} è: {when}.

[Elenco degli aggiornamenti](https://github.com/{REPO}/actions/workflows/{wf}) · [Stato di GitHub](https://www.githubstatus.com)""")
    return out


def check_steps():
    """Steps with continue-on-error leave the run green: their errors are only in its annotations."""
    last = [r for r in runs(RESULTS) if r["conclusion"] == "success"][:3]
    for r in last:
        job = api(f"/actions/runs/{r['id']}/jobs")["jobs"][0]["id"]
        if not any(a["annotation_level"] == "failure" for a in api(f"/check-runs/{job}/annotations")):
            return {}
    if len(last) < 3:
        return {}
    return {"parti": ("Una parte dell'aggiornamento risultati fallisce", f"""Gli ultimi 3 aggiornamenti dei risultati sono finiti, ma con almeno un passaggio in errore: una parte dei dati può essere vecchia.

[Ultimo aggiornamento]({last[0]['html_url']}): il passaggio in errore è indicato nella pagina.""")}


def check_site():
    try:
        headers = http(f"{SITE}/data/news_home.json", headers={"User-Agent": "overrevving-watchdog"})[1]
    except OSError as e:
        return {"sito": ("Il sito non risponde", f"{SITE} non risponde: `{e}`\n\n[Stato di GitHub](https://www.githubstatus.com)")}
    published = parsedate_to_datetime(headers["Last-Modified"])  # time of the last GitHub Pages deploy
    since = published.strftime("%Y-%m-%dT%H:%M:%SZ")
    # Commits made just before the deploy finished may not be in it: they count only when late
    waiting = [c for c in api(f"/commits?sha=main&since={since}&per_page=100") if utc(c["commit"]["committer"]["date"]) > published]
    if not waiting or NOW - utc(waiting[-1]["commit"]["committer"]["date"]) <= DEPLOY_LIMIT:
        return {}
    return {"sito": ("Il sito non pubblica i dati nuovi", f"""I dati nuovi arrivano nel repository, ma il sito è fermo alla versione del {rome(published)}.

[Pubblicazioni di GitHub Pages](https://github.com/{REPO}/actions/workflows/pages/pages-build-deployment) · [Stato di GitHub](https://www.githubstatus.com)""")}


def due_races(events):
    """[(key, event, path)] of the race weekends whose results should be on the site."""
    out = []
    for e in events:
        if e.get("kind") != "race" or e["series"] not in LAST_RACE or not e.get("end"):
            continue
        only_day = e.get("allDay") or e["end"].endswith("T23:59:00Z")
        due = utc(e["end"]) + (DAY_DELAY if only_day else RACE_DELAY)
        if not due <= NOW <= due + RACE_WINDOW:
            continue
        code = str(e["short"])
        if e["series"] == "f1":
            code = code.zfill(2)
        elif "round=" in (e.get("url") or "") and e["series"] not in ("motogp", "moto2", "moto3"):
            code = urllib.parse.parse_qs(urllib.parse.urlsplit(e["url"]).query)["round"][0]
        year = e["end"][:4]
        out.append((f"risultati:{year}-{e['series']}-{code}", e, f"data/rounds/{year}/{e['series']}/{code}.json"))
    return out


def has_results(doc, series, code):
    if series == "f1":
        return any(s.get("code") in LAST_RACE[series] and s.get("result") for s in doc.get("sessions", []))
    sessions = doc.get("globals", {}).get("STATIC_EVENT_DATA", {}).get(code) or {}
    return any(sessions.get(k) for k in LAST_RACE[series])


def check_results(seen):
    """seen: filled with the keys of the races really checked."""
    with open(os.path.join(BASE_DIR, "data", "schedule.json"), encoding="utf-8") as f:
        schedule = json.load(f)
    out = {}
    for key, e, path in due_races(schedule["events"]):
        try:
            doc = api(f"/contents/{path}?ref=main", raw=True)
        except urllib.error.HTTPError as err:
            if err.code != 404:
                raise
            doc = {}
        seen.add(key)
        if not has_results(doc, e["series"], path.split("/")[-1][:-5]):
            name = f"{schedule['series'].get(e['series'], e['series'])}, {e['name']}"
            out[key] = (f"Mancano i risultati: {name}", f"""La gara è finita ma i risultati non sono ancora sul sito.

- Gara: {name} (fine prevista {rome(utc(e['end']))})
- File atteso: `{path}`

Se la gara è stata cancellata o rinviata, chiudi questa segnalazione: non verrà riaperta.

[Elenco degli aggiornamenti](https://github.com/{REPO}/actions/workflows/{RESULTS})""")
    return out


# ------------------------------------------------------------------- issues --

def marker(key):
    return f"<!-- avviso:{key} -->"


def open_issue(key, title, text):
    issue = api("/issues", {"title": f"⚠️ {title}", "labels": [LABEL],
                            "body": f"@{OWNER} {text}\n\n_Controllo automatico: si chiude da sola quando il problema è risolto._\n{marker(key)}"})
    print("  aperta", issue["html_url"])
    return issue


def close_issue(issue, note):
    # The note goes in the text: a comment would be one more email besides the one of the closing
    api(f"/issues/{issue['number']}", {"state": "closed", "body": f"{note}\n\n{issue['body']}\n{SOLVED}"}, "PATCH")
    print("  chiusa", issue["html_url"])


def sync(problems, checked):
    """checked(key) tells if the problem was really looked for in this run."""
    # The repository is public: only the issues of the watchdog itself count
    issues = [i for i in api(f"/issues?labels={LABEL}&state=all&per_page=100") if i["user"]["login"] == "github-actions[bot]"]
    for key, (title, text) in problems.items():
        same = [i for i in issues if marker(key) in (i["body"] or "")]
        by_hand = [i for i in same if i["state"] == "closed" and SOLVED not in i["body"]
                   and (key.startswith("risultati:") or NOW - utc(i["closed_at"]) < MUTE)]
        if not by_hand and not any(i["state"] == "open" for i in same):
            open_issue(key, title, text)
    for i in issues:
        key = (i["body"] or "").partition("<!-- avviso:")[2].partition(" -->")[0]
        if i["state"] == "open" and key and key not in problems and checked(key):
            close_issue(i, "✅ Risolto: il controllo non trova più il problema.")


def look():
    """(problems, kinds of check done, races checked)"""
    problems, done, races = {}, set(), set()
    checks = [({"avvii"}, check_starts), ({"errori", "fermo"}, check_runs), ({"parti"}, check_steps),
              ({"sito"}, check_site), ({"risultati"}, lambda: check_results(races))]
    for kinds, fn in checks:
        try:
            problems.update(fn())
            done |= kinds
        except (OSError, KeyError, IndexError, ValueError, TypeError) as e:
            print(f"::warning::Controllo {'/'.join(sorted(kinds))} non riuscito: {e!r}")
    if "avvii" in problems:  # nothing starts, so nothing ends either: one report is enough
        problems = {k: v for k, v in problems.items() if not k.startswith("fermo:")}
        done.discard("fermo")
    return problems, done, races


def main():
    global NOW
    problems, done, races = look()
    if problems and "--dry-run" not in sys.argv:
        print("Da confermare:", ", ".join(problems), flush=True)
        time.sleep(RECHECK)
        NOW = datetime.now(timezone.utc)
        first = problems
        problems, done, races = look()
        # New at the second look: neither reported nor closed, the next run decides
        unsure = set(problems) - set(first)
        problems = {k: v for k, v in problems.items() if k in first}
    else:
        unsure = set()
    for key, (title, _) in problems.items():
        print("PROBLEMA", key, "-", title)
    if not problems:
        print("Nessun problema nei controlli riusciti:", ", ".join(sorted(done)) or "nessuno")
    if "--dry-run" in sys.argv:
        return
    sync(problems, lambda key: key not in unsure and (key in races if key.startswith("risultati:") else key.partition(":")[0] in done))
    if "--test" in sys.argv:
        issue = open_issue("prova", "Prova dell'avviso", "Questa è solo una prova: gli aggiornamenti funzionano. Se ti è arrivata un'email, l'avviso è a posto.")
        close_issue(issue, "✅ Prova finita.")
    if not done:
        sys.exit("Nessun controllo riuscito")


if __name__ == "__main__":
    main()
