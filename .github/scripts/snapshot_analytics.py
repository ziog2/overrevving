#!/usr/bin/env python3
"""
Overrevving - Snapshot statistiche visite (CountAPI) nel database del sito.

Legge i contatori pubblici di countapi.mileshilliard.com (gli stessi che
index.html incrementa) e li salva nel repo, cosi restano anche se l'API
sparisce e si possono usare in Grafana:

  - data/analytics/site_visits.json          (letto da admin.html)
  - exports/csv/site_visits_daily.csv         (data, visite, unici, nuovi, ritorno, clic Etsy, clic news)
  - exports/csv/site_breakdowns.csv           (pagine, provenienza, lingua, area, browser, sistema)
  - exports/csv/site_news_clicks.csv          (notizie più cliccate)
  - exports/csv/site_analytics_snapshots.csv  (storico contatori cumulativi:
      unici totali, mobile, desktop, ore 00-23; una riga per esecuzione
      solo se qualcosa e cambiato -> le differenze danno le visite per ora)

Se l'API non risponde lo script esce senza toccare nulla.
"""

import csv
import json
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

API = "https://countapi.mileshilliard.com/api/v1/get/"
PREFIX = "overrevving_"
BACKFILL_DAYS = 180     # recupera fino a 6 mesi, a blocchi
MAX_BACKFILL = 300      # richieste massime per esecuzione sui giorni vecchi
REFRESH_DAYS = 3        # gli ultimi giorni vengono sempre riletti
ROME = ZoneInfo("Europe/Rome")

BASE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
JSON_PATH = os.path.join(BASE, "data", "analytics", "site_visits.json")
DAILY_CSV = os.path.join(BASE, "exports", "csv", "site_visits_daily.csv")
SNAP_CSV = os.path.join(BASE, "exports", "csv", "site_analytics_snapshots.csv")
HOURS = [f"{h:02d}" for h in range(24)]
NEWS_PATH = os.path.join(BASE, "data", "news.json")
BREAKDOWN_CSV = os.path.join(BASE, "exports", "csv", "site_breakdowns.csv")
NEWS_CSV = os.path.join(BASE, "exports", "csv", "site_news_clicks.csv")

# Contatori cumulativi scritti da js/stats.js (stesse chiavi lette da admin.html)
BREAKDOWNS = {
    "page": ["index", "category", "motogp", "event", "event_moto2", "event_moto3", "test_event", "other"],
    "src": ["direct", "google", "search", "social", "etsy", "other", "internal"],
    "lang": ["it", "en", "es", "fr", "de", "pt", "nl", "other"],
    "geo": ["IT", "ES", "FR", "DE", "GB", "NL", "PT", "CH", "AT", "BE", "US", "BR", "AR", "AU", "JP", "ID", "TH", "MY",
            "EU", "AM", "AS", "AF", "OT"],
    "br": ["chrome", "safari", "edge", "firefox", "samsung", "opera", "other"],
    "os": ["windows", "android", "ios", "macos", "linux", "other"],
}
# Contatori giornalieri: campo nel json -> prefisso chiave
DAILY_FIELDS = {"visits": "daily_", "unique": "daily_unique_", "new": "new_", "ret": "ret_",
                "etsy": "etsy_click_", "news": "news_click_"}
NEWS_DAYS = 4           # clic contati per le notizie pubblicate negli ultimi giorni


class ApiDown(Exception):
    pass


def get_count(key):
    """Valore del contatore; 0 se la chiave non esiste; ApiDown se l'API non risponde."""
    req = urllib.request.Request(API + PREFIX + key, headers={"User-Agent": "overrevving-stats"})
    for attempt in range(4):
        if attempt:
            time.sleep(2 ** attempt)   # 2, 4, 8 s: rispetta i limiti dell'API
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return int(float(json.load(r).get("value", 0)))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return 0
        except Exception:
            pass
    raise ApiDown(key)


def main():
    try:
        with open(JSON_PATH, encoding="utf-8") as f:
            db = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        db = {}
    daily = db.get("daily", {})

    today = datetime.now(ROME).date()
    try:
        # controllo rapido: se l'API e giu non scriviamo niente
        totals = {
            "unique_total": get_count("unique_visitors"),
            "mobile": get_count("device_mobile"),
            "desktop": get_count("device_desktop"),
        }
        totals["etsy_total"] = get_count("etsy_click")
        hours = {h: get_count("hour_" + h) for h in HOURS}
        breakdowns = {g: {k: get_count(f"{g}_{k}") for k in keys} for g, keys in BREAKDOWNS.items()}

        todo, old = [], 0
        for i in range(BACKFILL_DAYS):
            d = (today - timedelta(days=i)).isoformat()
            if i < REFRESH_DAYS or not all(f in daily.get(d, {}) for f in DAILY_FIELDS):
                if i >= REFRESH_DAYS:
                    old += len(DAILY_FIELDS)
                    if old > MAX_BACKFILL:
                        break   # il resto alla prossima esecuzione
                todo += [(d, f, prefix + d) for f, prefix in DAILY_FIELDS.items()]

        def safe(key):
            try:
                return get_count(key)
            except ApiDown:
                return None

        with ThreadPoolExecutor(max_workers=4) as pool:
            values = list(pool.map(lambda t: safe(t[2]), todo))
        failed = 0
        by_day = {}
        for (d, f, _), v in zip(todo, values):
            by_day.setdefault(d, {})[f] = v
        for d, vals in by_day.items():
            if any(v is None for v in vals.values()):
                failed += 1     # giorno incompleto: riprovato alla prossima esecuzione
                continue
            daily[d] = vals

        # Clic sulle notizie recenti (id stabile da data/news.json)
        news = db.get("news", {})
        try:
            with open(NEWS_PATH, encoding="utf-8") as f:
                items = json.load(f).get("items", [])
        except Exception:
            items = []
        limit = (datetime.now(timezone.utc) - timedelta(days=NEWS_DAYS)).isoformat()
        for it in items:
            nid = "".join(c for c in str(it.get("id", "")) if c.isalnum() or c in "_-")[:24]
            if not nid or (it.get("pubDateISO") or "") < limit:
                continue
            clicks = safe("news_" + nid)
            if clicks:
                news[nid] = {"clicks": clicks, "title": it.get("title", ""), "category": it.get("category", ""),
                             "source": it.get("source", ""), "date": (it.get("pubDateISO") or "")[:10],
                             "link": it.get("link", "")}
        # tiene le 200 notizie più cliccate
        news = dict(sorted(news.items(), key=lambda kv: -kv[1]["clicks"])[:200])
    except ApiDown as e:
        print(f"CountAPI non raggiungibile ({e}): nessuna modifica.")
        return 0

    now_iso = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    daily = dict(sorted(daily.items()))
    out = {
        "updated": now_iso,
        "source": "countapi.mileshilliard.com",
        "totals": totals,
        "hours": hours,
        "breakdowns": breakdowns,
        "news": news,
        "daily": daily,
    }
    # Nothing changed since the last snapshot: leave every file as it is, so
    # the workflow has nothing to commit and the site is not redeployed.
    try:
        with open(JSON_PATH, encoding="utf-8") as f:
            previous = json.load(f)
        if {k: v for k, v in previous.items() if k != "updated"} == {k: v for k, v in out.items() if k != "updated"}:
            print("Statistiche invariate: nessun file modificato.")
            return 0
    except (OSError, ValueError):
        pass

    os.makedirs(os.path.dirname(JSON_PATH), exist_ok=True)
    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

    os.makedirs(os.path.dirname(DAILY_CSV), exist_ok=True)
    with open(DAILY_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["date", "visits", "unique_visitors", "new_visitors", "returning_visitors", "etsy_clicks", "news_clicks"])
        for d, v in daily.items():
            w.writerow([d] + [v.get(f, 0) for f in DAILY_FIELDS])

    # Ripartizioni (valori cumulativi attuali, formato lungo comodo per Grafana)
    with open(BREAKDOWN_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["timestamp_utc", "dimension", "value", "count"])
        for g, vals in breakdowns.items():
            for k, c in vals.items():
                w.writerow([now_iso, g, k, c])

    with open(NEWS_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["news_id", "clicks", "published", "category", "source", "title", "link"])
        for nid, n in news.items():
            w.writerow([nid, n["clicks"], n["date"], n["category"], n["source"], n["title"], n["link"]])

    # Storico cumulativo: aggiunge una riga solo se i valori sono cambiati
    row_vals = [totals["unique_total"], totals["mobile"], totals["desktop"]] + [hours[h] for h in HOURS]
    last = None
    if os.path.exists(SNAP_CSV):
        with open(SNAP_CSV, encoding="utf-8") as f:
            rows = list(csv.reader(f))
            if len(rows) > 1:
                last = rows[-1][1:]
    if last != [str(v) for v in row_vals]:
        new_file = not os.path.exists(SNAP_CSV)
        with open(SNAP_CSV, "a", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            if new_file:
                w.writerow(["timestamp_utc", "unique_total", "mobile", "desktop"] + [f"hour_{h}" for h in HOURS])
            w.writerow([now_iso] + row_vals)

    print(f"Statistiche salvate: {len(daily)} giorni ({failed} da riprovare), unici totali {totals['unique_total']}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
