"""Tags every Doodle source with its families, so the scheduler keeps related
puzzles apart (DOODLE_FAMILY_GAP days): one country's map, islands and charts;
the Great Lakes; every star; every wave. Run after rebuilding sources:

    python3 content/doodle/recipes/families.py content/doodle/sources

A source with no family is only spaced by its own 120-day cooldown.
"""
import json, os, re, sys

DIR = sys.argv[1]

# Ids whose country isn't just the rest of the id.
COUNTRY_OF = {
    "geo-honshu": "japan", "geo-island-hokkaido": "japan", "geo-island-kyushu": "japan", "geo-island-shikoku": "japan",
    "geo-island-tasmania": "australia", "geo-au-tasmania": "australia",
    "geo-new-zealand-south-island": "new-zealand", "geo-island-new-zealand-north-island": "new-zealand",
    "geo-island-sicily": "italy", "geo-island-sardinia": "italy", "geo-island-crete": "greece",
    "geo-island-corsica": "france", "geo-island-luzon": "philippines", "geo-island-mindanao": "philippines",
    "geo-island-zealand": "denmark", "geo-jutland-denmark": "denmark",
    "geo-contiguous-united-states": "united-states", "geo-republic-of-ireland": "ireland",
    "geo-south-korea-mainland": "south-korea", "geo-democratic-republic-of-congo": "dr-congo",
    "geo-cote-d-ivoire": "cote-d-ivoire",
}
# Chart names that differ from map names.
GREAT_LAKES = {"lake-superior", "lake-michigan", "lake-huron", "lake-erie", "lake-ontario"}
US_RIVERS = {"mississippi", "missouri", "ohio", "arkansas", "colorado", "columbia", "snake", "tennessee",
             "hudson", "potomac", "rio-grande"}

# Wikipedia charts that are one spike a year: alike enough to keep apart.
YEARLY_SPIKE = {
    "wiki-thanksgiving", "wiki-halloween", "wiki-christmas", "wiki-eggnog", "wiki-all-i-want-for-christmas",
    "wiki-valentines-day", "wiki-saint-patricks-day", "wiki-mothers-day", "wiki-memorial-day",
    "wiki-independence-day-us", "wiki-new-years-eve", "wiki-hanukkah", "wiki-chinese-new-year",
    "wiki-groundhog-day", "wiki-black-friday", "wiki-tax-day", "wiki-super-bowl", "wiki-march-madness",
    "wiki-kentucky-derby", "wiki-masters-tournament", "wiki-tour-de-france", "wiki-shark-week",
    "wiki-summer-solstice", "wiki-easter", "wiki-fantasy-football",
}
# One big spike that fades: a great shape, but alike enough to keep apart.
BOOM_FADE = {
    "wiki-among-us", "wiki-animal-crossing", "wiki-clubhouse-app", "wiki-fidget-spinner", "wiki-pokemon-go",
    "wiki-squid-game", "wiki-gamestop-squeeze", "wiki-fortnite", "wiki-threads", "wiki-tiger-king",
    "wiki-barbie-film", "wiki-oppenheimer-film", "wiki-wednesday-tv",
}
# The few cyclical charts kept (each with a twist): never two close together.
CYCLICAL = {
    "wiki-all-i-want-for-christmas", "wiki-daylight-saving-time", "wiki-ramadan", "wiki-easter",
    "wiki-leap-year", "wiki-summer-olympics", "wiki-world-cup", "wiki-fantasy-football",
}
# December charts, kept even further apart from each other (a family of their own too).
DECEMBER = {"wiki-christmas", "wiki-eggnog", "wiki-all-i-want-for-christmas", "wiki-hanukkah", "wiki-new-years-eve"}


def families(sid):
    if sid.startswith("wiki-"):
        fam = []
        if sid in YEARLY_SPIKE:
            fam.append("yearly-spike")
        if sid in CYCLICAL:
            fam.append("cyclical")
        if sid in ("wiki-eclipse-2024", "wiki-eclipse-2017"):
            fam.append("eclipses")
        if sid in BOOM_FADE:
            fam.append("boom-fade")
        if sid in ("wiki-dogecoin", "wiki-bitcoin", "wiki-nft"):
            fam.append("crypto")
        if sid in DECEMBER:
            fam.append("december")
        if sid in ("wiki-barbie-film", "wiki-oppenheimer-film"):
            fam.append("barbenheimer")
        return fam
    if sid in COUNTRY_OF:
        return [COUNTRY_OF[sid]]
    if sid.startswith("geo-au-"):
        return ["australia"]
    if sid.startswith("geo-ca-"):
        return ["canada"]
    if sid.startswith("geo-us-"):
        return []
    if sid.startswith("geo-"):
        return [sid[4:]]
    if sid in GREAT_LAKES:
        return ["great-lakes"]
    if sid.startswith("river-"):
        name = sid[6:]
        return ["us-rivers"] if name in US_RIVERS else []
    if sid.startswith("shape-star-") or sid == "icon-star":
        return ["stars"]
    if sid.startswith("shape-polygon-") or sid == "icon-hexagon":
        return ["polygons"]
    if sid.startswith("curve-rose-"):
        return ["rose-curves"]
    if sid.startswith("wave-") or sid == "line-sine-wave":
        return ["waves"]
    if sid in ("line-spiral", "line-log-spiral"):
        return ["spirals"]
    if sid in ("icon-heart", "curve-cardioid"):
        return ["hearts"]
    if sid in ("icon-apple", "icon-pear"):
        return ["fruit"]
    return []

changed = 0
for f in sorted(os.listdir(DIR)):
    if not f.endswith(".json"):
        continue
    path = os.path.join(DIR, f)
    data = json.load(open(path))
    fam = families(data["id"])
    if fam:
        if data.get("family") != fam:
            data["family"] = fam
            changed += 1
    elif "family" in data:
        del data["family"]
        changed += 1
    else:
        continue
    with open(path, "w") as out:
        json.dump(data, out, ensure_ascii=False, separators=(",", ":") if f.startswith(("geo-", "river-", "lake-")) else None)
print(f"{changed} source file(s) updated")
