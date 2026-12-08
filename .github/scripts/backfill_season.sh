#!/usr/bin/env bash
# Loads a past MotoGP / Moto2 / Moto3 season into the site, with the same
# scripts that update the season in progress.
#
#   .github/scripts/backfill_season.sh 2025
#
# The scripts work on "the season in progress", so they run in a temporary
# copy of the repository switched to <year> (season_rollover.js with
# ROLLOVER_TARGET_YEAR). Only the files of that season are copied back:
#   data/calendars/<year>.json            calendar and GP list
#   data/<class>/<year>.json              final standings
#   data/rounds/<year>/<class>/*.json     one file per GP (sessions, laps,
#                                         sectors, speeds, stints, race stats)
#   data/grid/<year>/<class>.json         "Season at a glance"
# and data/season.json lists the season in "archive" (season selector).
# The season in progress and its working files are not touched.
set -euo pipefail

YEAR="${1:?usage: backfill_season.sh <year>}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CURRENT="$(python3 -c "import json;print(json.load(open('$ROOT/data/season.json'))['year'])")"
if [ "$YEAR" -ge "$CURRENT" ]; then
  echo "Season $YEAR is not a past season (season in progress: $CURRENT)." >&2
  exit 1
fi

WORK="$(mktemp -d)/repo"
mkdir -p "$WORK"
tar -C "$ROOT" --exclude=./.git --exclude=./node_modules --exclude=./exports -cf - . | tar -C "$WORK" -xf -
cd "$WORK"
mkdir -p exports/csv

echo "=== $YEAR: calendar and empty working files ==="
ROLLOVER_TARGET_YEAR="$YEAR" node .github/scripts/season_rollover.js
python3 -c "import json,sys;sys.exit(0 if json.load(open('data/season.json'))['year']==$YEAR else 1)" \
  || { echo "Season $YEAR not found in the MotoGP API." >&2; exit 1; }

echo "=== $YEAR: final standings ==="
python3 .github/scripts/backfill_standings.py

echo "=== $YEAR: sessions, laps, sectors, speeds and stints ==="
# Re-reading of rounds without speeds is not needed: everything is new.
ANALYSIS_REPARSE_BUDGET=0 python3 .github/scripts/update_motogp_sessions.py

echo "=== $YEAR: one file per GP and season grid ==="
node .github/scripts/build_round_files.js
python3 .github/scripts/build_results_grid.py

echo "=== $YEAR: copy back ==="
cp "data/calendars/$YEAR.json" "$ROOT/data/calendars/$YEAR.json"
for cls in motogp moto2 moto3; do
  [ -f "data/$cls/$YEAR.json" ] && cp "data/$cls/$YEAR.json" "$ROOT/data/$cls/$YEAR.json"
  if [ -d "data/rounds/$YEAR/$cls" ]; then
    rm -rf "$ROOT/data/rounds/$YEAR/$cls"
    mkdir -p "$ROOT/data/rounds/$YEAR"
    cp -r "data/rounds/$YEAR/$cls" "$ROOT/data/rounds/$YEAR/$cls"
  fi
  if [ -f "data/grid/$YEAR/$cls.json" ]; then
    mkdir -p "$ROOT/data/grid/$YEAR"
    cp "data/grid/$YEAR/$cls.json" "$ROOT/data/grid/$YEAR/$cls.json"
  fi
done
python3 - "$ROOT/data/season.json" "$YEAR" <<'PY'
import json, sys
path, year = sys.argv[1], sys.argv[2]
with open(path, encoding="utf-8") as f:
    season = json.load(f)
season.setdefault("archive", {})[year] = ["motogp", "moto2", "moto3"]
season["archive"] = dict(sorted(season["archive"].items()))
with open(path, "w", encoding="utf-8") as f:
    f.write(json.dumps(season, indent=2) + "\n")
PY
echo "✓ Season $YEAR loaded:"
for cls in motogp moto2 moto3; do
  echo "  $cls: $(ls "$ROOT/data/rounds/$YEAR/$cls" 2>/dev/null | grep -vc index.json) GP files"
done
rm -rf "$(dirname "$WORK")"
