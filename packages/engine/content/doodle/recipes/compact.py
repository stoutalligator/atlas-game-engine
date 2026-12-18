"""Keeps Doodle sources small without losing accuracy: whole-number canvas
coordinates (the canvas is 1000 units wide and scoring tolerates 20 units, so
decimals buy nothing), no repeated points, minified JSON. Run last, after any
recipe build and families.py:

    python3 content/doodle/recipes/compact.py content/doodle/sources
"""
import json, os, sys

DIR = sys.argv[1]
before = after = 0


def tidy(path):
    out = []
    for x, y in path:
        p = [int(round(x)), int(round(y))]
        if not out or out[-1] != p:
            out.append(p)
    return out if len(out) > 1 else [list(map(int, map(round, path[0]))), list(map(int, map(round, path[-1])))]


for f in sorted(os.listdir(DIR)):
    if not f.endswith(".json"):
        continue
    path = os.path.join(DIR, f)
    raw = open(path).read()
    before += len(raw)
    d = json.loads(raw)
    d["paths"] = [tidy(p) for p in d["paths"]]
    if d.get("guides"):
        d["guides"] = [tidy(p) for p in d["guides"]]
    for l in d.get("labels", []):
        l["x"], l["y"] = int(round(l["x"])), int(round(l["y"]))
    txt = json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n"
    after += len(txt)
    if txt != raw:
        open(path, "w").write(txt)
print(f"{before/1e3:.0f} KB -> {after/1e3:.0f} KB")
