#!/usr/bin/env python3
"""
Overrevving - Snapshot statistiche visite (CountAPI) nel database del sito.

Legge i contatori pubblici di countapi.mileshilliard.com (gli stessi che
index.html incrementa) e li salva nel repo, cosi restano anche se l'API
sparisce e si possono usare in Grafana:

  - data/analytics/site_visits.json          (letto da admin.html)
  - exports/csv/site_visits_daily.csv         (data, visite, unici)
  - exports/csv/site_analytics_snapshots.csv  (storico contatori cumulativi:
      unici totali, mobile, desktop, ore 00-23; una riga per esecuzione
      solo se qualcosa e cambiato -> le differenze danno le visite per ora)

Se l'API non risponde lo script esce senza toccare nulla.
"""

import csv
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

API = "https://countapi.mileshilliard.com/api/v1/get/"
PREFIX = "overrevving_"
BACKFILL_DAYS = 180     # al primo avvio recupera fino a 6 mesi
REFRESH_DAYS = 3        # gli ultimi giorni vengono sempre riletti
ROME = ZoneInfo("Europe/Rome")

BASE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
JSON_PATH = os.path.join(BASE, "data", "analytics", "site_visits.json")
DAILY_CSV = os.path.join(BASE, "exports", "csv", "site_visits_daily.csv")
SNAP_CSV = os.path.join(BASE, "exports", "csv", "site_analytics_snapshots.csv")
HOURS = [f"{h:02d}" for h in range(24)]


class ApiDown(Exception):
    pass


def get_count(key):
    """Valore del contatore; 0 se la chiave non esiste; ApiDown se l'API non risponde."""
    req = urllib.request.Request(API + PREFIX + key, headers={"User-Agent": "overrevving-stats"})
    for _ in range(3):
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
        hours = {h: get_count("hour_" + h) for h in HOURS}

        for i in range(BACKFILL_DAYS):
            d = (today - timedelta(days=i)).isoformat()
            if i >= REFRESH_DAYS and d in daily:
                continue
            visits = get_count("daily_" + d)
            unique = get_count("daily_unique_" + d)
            daily[d] = {"visits": visits, "unique": unique}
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
        "daily": daily,
    }
    os.makedirs(os.path.dirname(JSON_PATH), exist_ok=True)
    with open(JSON_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

    os.makedirs(os.path.dirname(DAILY_CSV), exist_ok=True)
    with open(DAILY_CSV, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["date", "visits", "unique_visitors"])
        for d, v in daily.items():
            w.writerow([d, v["visits"], v["unique"]])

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

    print(f"Statistiche salvate: {len(daily)} giorni, unici totali {totals['unique_total']}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
