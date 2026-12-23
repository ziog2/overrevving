#!/usr/bin/env python3
"""
Overrevving - one small standings file per championship.

data/standings_latest.json holds every championship (about 190 KB): the season pages read
data/standings/<category>.json instead, with the same keys for one championship only
({category}, {category}_constructors, {category}_teams, _updated). Run after the scripts that
update the standings. A file is written only when more than its update time changes.
"""

import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import calendar_io  # noqa: E402

DATA = os.path.join(calendar_io.BASE_DIR, "data")
CATS = ("motogp", "moto2", "moto3", "sbk", "mxgp", "mx2", "sx450", "sx250e", "sx250w")


def main():
    with open(os.path.join(DATA, "standings_latest.json"), encoding="utf-8") as f:
        latest = json.load(f)
    os.makedirs(os.path.join(DATA, "standings"), exist_ok=True)
    for cat in CATS:
        keys = [k for k in (cat, f"{cat}_constructors", f"{cat}_teams") if k in latest]
        # "_updated" on its own line, as the workflow ignores changes of that line alone
        lines = [f'"_updated": {json.dumps(latest.get("_updated", ""), ensure_ascii=False)}']
        lines += [f'"{k}": {json.dumps(latest[k], ensure_ascii=False, separators=(",", ":"))}' for k in keys]
        text = "{\n" + ",\n".join(lines) + "\n}\n"
        path = os.path.join(DATA, "standings", f"{cat}.json")
        try:
            with open(path, encoding="utf-8") as f:
                old = f.read()
        except OSError:
            old = ""
        if re.sub(r'"_updated": .*', "", old) != re.sub(r'"_updated": .*', "", text):
            with open(path, "w", encoding="utf-8") as f:
                f.write(text)
            print(f"✓ data/standings/{cat}.json ({len(text) // 1024} KB)")


if __name__ == "__main__":
    main()
