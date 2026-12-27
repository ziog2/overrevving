#!/usr/bin/env python3
"""
Keeps the texts of data/**/*.json plain.

Names of riders, teams and circuits come from outside sites and the pages write them into the HTML.
None of them needs "<" or a double quote: if one ever arrives it is replaced with a look-alike,
so it can only be read as text. Runs just before the commit, on the files changed by the run.
The news files are left as they are: the pages escape every field of theirs.

Usage: clean_data_texts.py [--all]
"""
import json
import subprocess
import sys

SKIP = {"data/news.json", "data/news_home.json", "data/analytics/site_visits.json"}
SWAP = str.maketrans({"<": "‹", '"': "”"})


def clean(value):
    if isinstance(value, str):
        return value.translate(SWAP)
    if isinstance(value, list):
        return [clean(v) for v in value]
    if isinstance(value, dict):
        return {clean(k): clean(v) for k, v in value.items()}
    return value


def main():
    which = ["-c", "-o"] if "--all" in sys.argv else ["-m", "-o"]
    out = subprocess.run(["git", "ls-files", "-z", *which, "--exclude-standard", "--", "data"],
                         check=True, capture_output=True, text=True).stdout
    changed = 0
    for path in sorted(set(out.split("\0"))):
        if not path.endswith(".json") or path in SKIP:
            continue
        try:
            with open(path, encoding="utf-8", newline="") as f:
                raw = f.read()
        except FileNotFoundError:
            continue  # deleted by this run
        # Quick look first: in JSON these characters are "<", \" or a \u escape
        if "<" not in raw and '\\"' not in raw and "\\u003" not in raw.lower() and "\\u0022" not in raw:
            continue
        doc = json.loads(raw)
        plain = clean(doc)
        if plain == doc:
            continue
        # Same layout as before (compact or indented)
        first = raw[1:].split("\n", 2)
        indent = len(first[1]) - len(first[1].lstrip()) if len(first) > 1 and not first[0].strip() else None
        with open(path, "w", encoding="utf-8", newline="") as f:
            json.dump(plain, f, ensure_ascii=False, indent=indent or None, separators=None if indent else (",", ":"))
            f.write("\n" if raw.endswith("\n") else "")
        changed += 1
        print(f"::warning::Cleaned texts in {path}")
    print(f"Data texts checked, {changed} files changed.")


if __name__ == "__main__":
    main()
