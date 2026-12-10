# TEMPORARY (removed before the PR): download sample WorldSBK data for parser development.
import json, os, urllib.request
OUT = "sbk-dev"
os.makedirs(OUT, exist_ok=True)
UA = {"User-Agent": "Mozilla/5.0 overrevving"}
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()
API = "https://api.wsbk.pulselive.com"
for year, code in [(2026, "JER"), (2024, "ARA")]:
    s = json.loads(get(f"{API}/wsbk-events/v1/seasons/{year}/rounds/{code}/sessions"))
    open(f"{OUT}/sessions_{year}_{code}.json", "w").write(json.dumps(s, indent=1))
    for it in s.get("data", []):
        a = it["attributes"]
        cat = ((it.get("relationships", {}).get("category") or {}).get("data") or {}).get("id")
        if cat != "SBK":
            continue
        sid = a.get("source_id")
        try:
            r = get(f"{API}/wsbk-results/v1/seasons/{year}/categories/SBK/rounds/{code}/sessions/{sid}/results")
            open(f"{OUT}/results_{year}_{code}_{sid}.json", "wb").write(r)
        except Exception as e:
            print("results", year, code, sid, e)
        try:
            p = get(f"https://resources.worldsbk.com/files/results/{year}/{code}/SBK/{sid}/LAP/ChronologicalAnalysis.pdf")
            open(f"{OUT}/chrono_{year}_{code}_{sid}.pdf", "wb").write(p)
        except Exception as e:
            print("pdf", year, code, sid, e)
for name, url in [("rounds_2026", f"{API}/wsbk-events/v1/seasons/2026/rounds")]:
    open(f"{OUT}/{name}.json", "wb").write(get(url))
print(sorted(os.listdir(OUT)))
