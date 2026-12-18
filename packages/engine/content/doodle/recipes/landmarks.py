"""Builds the landmark, sport and everyday-object Doodle sources: simplified,
recognizable outer contours (no fine detail, no logos or characters).

    python3 content/doodle/recipes/landmarks.py content/doodle/sources

Mirror-symmetric things are drawn as their right half and mirrored; the engine
spots the symmetry and only keeps cuts that leave some of both sides visible.
Asymmetric ones name the cuts that keep them objective. Ids match content/doodle/ideas.json.
"""
import json, math, sys

OUT = sys.argv[1]
MIRROR = None  # any cut; the engine rejects cuts that hide a symmetric shape's middle
PROV = {
    "method": "ai-assisted",
    "source": "Simplified outline drawn for ATLAS Doodle from the subject's well-known shape",
    "license": "Original (ATLAS)",
    "checkedBy": "awaiting first review",
    "notes": "Drafted with Claude Code; approve only if it reads as the subject at a glance.",
}
S = []


def r1(p):
    return [round(p[0], 1), round(p[1], 1)]


def closed(pts):
    pts = [r1(p) for p in pts]
    pts.append(pts[0])
    return pts


def mirror(right, cx=500):
    """right: from the top centre, down the right side, to the bottom centre."""
    left = [[2 * cx - x, y] for x, y in reversed(right[1:-1])]
    return closed(right + left)


def mirror_open(right, cx=500):
    """An open line drawn from the left end to the right end through the centre (right half given from the centre)."""
    left = [[2 * cx - x, y] for x, y in reversed(right[1:])]
    return [r1(p) for p in left + right]


def bez(p0, p1, p2, p3, n=14):
    out = []
    for i in range(n + 1):
        t = i / n
        u = 1 - t
        out.append([u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0],
                    u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]])
    return out


def arc(cx, cy, r, a0, a1, n=24, ry=None):
    ry = ry or r
    return [[cx + r * math.cos(a0 + (a1 - a0) * i / n), cy + ry * math.sin(a0 + (a1 - a0) * i / n)] for i in range(n + 1)]


def chain(*parts):
    pts = []
    for p in parts:
        pts += p if not pts else p[1:]
    return pts


def add(id, cat, title, height, paths, prompt=None, ptype="shape", cuts=None, family=None):
    d = {"id": id, "type": ptype, "category": cat, "title": title, "height": height, "paths": paths, "provenance": PROV}
    d["prompt"] = prompt or f"Complete the outline of {title}."
    if cuts:
        d["cuts"] = cuts
    if family:
        d["family"] = family
    S.append(d)


# ── landmarks ─────────────────────────────────────────────────────────────
add("landmark-eiffel-tower", "landmarks", "the Eiffel Tower", 1000, [mirror(chain(
    [[500, 30], [507, 30], [509, 110], [527, 122], [527, 138]],
    bez([527, 138], [540, 230], [552, 300], [560, 330]),
    [[560, 330], [585, 340], [585, 356], [570, 360]],
    bez([570, 360], [590, 450], [612, 510], [630, 540]),
    [[630, 540], [665, 548], [665, 568], [640, 572]],
    bez([640, 572], [690, 700], [740, 820], [800, 960]),
    [[800, 960], [665, 960]],
    bez([665, 960], [640, 860], [580, 800], [500, 795]),
))], cuts=MIRROR)

add("landmark-space-needle", "landmarks", "the Space Needle", 1000, [mirror(chain(
    [[500, 30], [505, 30], [507, 160]],
    [[507, 160], [540, 168], [650, 215], [668, 236], [650, 248], [560, 262], [530, 280]],
    bez([530, 280], [520, 420], [512, 520], [512, 600]),
    bez([512, 600], [512, 760], [560, 880], [610, 960]),
    [[610, 960], [500, 960]],
))], cuts=MIRROR)

steps = [[500, 30], [503, 30], [504, 120], [512, 125], [513, 190], [525, 195], [527, 260], [545, 265], [547, 300],
         [575, 305], [577, 420], [610, 425], [612, 560], [660, 565], [662, 700], [720, 705], [720, 960], [500, 960]]
add("landmark-empire-state-building", "landmarks", "the Empire State Building", 1000, [mirror(steps)], cuts=MIRROR)

add("landmark-us-capitol", "landmarks", "the U.S. Capitol", 760, [mirror(chain(
    [[500, 60], [508, 62], [510, 110], [524, 118], [526, 150]],
    bez([526, 150], [580, 160], [625, 210], [640, 290]),
    [[640, 290], [655, 295], [655, 410], [690, 415], [690, 470], [920, 470], [920, 700], [500, 700]],
))], cuts=MIRROR)

add("landmark-taj-mahal", "landmarks", "the Taj Mahal", 820, [mirror(chain(
    [[500, 50], [506, 52], [508, 100]],
    bez([508, 100], [600, 150], [640, 260], [575, 330]),
    [[575, 330], [575, 360], [690, 360], [690, 450], [740, 450], [740, 720], [830, 720], [830, 230], [845, 205], [860, 230], [860, 780], [500, 780]],
))], cuts=MIRROR)

add("landmark-big-ben", "landmarks", "Big Ben (the Elizabeth Tower)", 1000, [mirror(chain(
    [[500, 30], [508, 50], [532, 165], [560, 185], [560, 245], [585, 255], [585, 425], [565, 440], [565, 960], [500, 960]],
))], cuts=MIRROR)

lean = math.radians(5)
def tilt(p, cx=500, cy=960):
    x, y = p[0] - cx, p[1] - cy
    return [cx + x * math.cos(lean) - y * math.sin(lean), cy + x * math.sin(lean) + y * math.cos(lean)]
pisa = []
for k, y in enumerate(range(960, 180, -100)):
    w = 120 if k < 7 else 100
    pisa += [[500 + w, y], [500 + w + 8, y - 6], [500 + w + 8, y - 14], [500 + w, y - 20]]
pisa_right = [[500, 960]] + pisa + [[600, 160], [500, 160]]
pisa_outline = closed([tilt(p) for p in pisa_right[:-1]] + [tilt([1000 - x, y]) for x, y in reversed(pisa_right[1:])])
add("landmark-leaning-tower-of-pisa", "landmarks", "the Leaning Tower of Pisa", 1000, [pisa_outline],
    prompt="Complete the outline of the Leaning Tower of Pisa (mind the lean).", cuts=["side-top", "side-right", "corner-tr"])

add("landmark-sydney-opera-house", "landmarks", "the Sydney Opera House", 760, [closed(chain(
    [[80, 640]],
    bez([80, 640], [140, 540], [220, 420], [300, 360]),
    bez([300, 360], [300, 460], [330, 560], [360, 620]),
    bez([360, 620], [420, 470], [500, 330], [580, 260]),
    bez([580, 260], [570, 380], [590, 520], [630, 610]),
    bez([630, 610], [690, 490], [760, 400], [830, 370]),
    bez([830, 370], [830, 470], [850, 560], [900, 640]),
    [[900, 640], [940, 700], [60, 700]],
))], cuts=["side-left", "side-right", "middle-v", "side-top"])


add("landmark-cn-tower", "landmarks", "the CN Tower", 1000, [mirror(chain(
    [[500, 20], [503, 20], [506, 230], [520, 240], [522, 330], [560, 345], [585, 380], [560, 410], [530, 420]],
    bez([530, 420], [535, 620], [560, 820], [620, 960]),
    [[620, 960], [500, 960]],
))], cuts=MIRROR)

add("landmark-burj-khalifa", "landmarks", "the Burj Khalifa", 1000, [mirror([
    [500, 20], [502, 20], [504, 140], [510, 150], [512, 250], [522, 260], [524, 360], [536, 370], [538, 470], [552, 480],
    [554, 580], [570, 590], [572, 690], [590, 700], [592, 800], [615, 810], [617, 960], [500, 960]])], cuts=MIRROR)

# ── sports ────────────────────────────────────────────────────────────────
add("sport-american-football", "sports", "an American football", 620,
    [closed(arc(500, 1010, 860, math.radians(-120), math.radians(-60), 40) + arc(500, -390, 860, math.radians(60), math.radians(120), 40)[1:-1])])

add("sport-baseball-diamond", "sports", "a baseball field (foul lines and outfield fence)", 900, [mirror(chain(
    [[500, 120]], arc(500, 820, 700, -math.pi / 2, -math.pi / 4, 24), [[500 + 700 * math.cos(-math.pi / 4), 820 + 700 * math.sin(-math.pi / 4)], [500, 820]],
))], prompt="Complete the outline of a baseball field: the foul lines and the outfield fence.", cuts=MIRROR)

add("sport-stanley-cup", "sports", "the Stanley Cup", 1000, [mirror(chain(
    [[500, 60], [640, 60]],
    bez([640, 60], [640, 170], [580, 220], [530, 230]),
    [[530, 230], [530, 300], [580, 310], [580, 420], [610, 430], [610, 560], [640, 570], [640, 700], [670, 710], [670, 960], [500, 960]],
))], cuts=MIRROR)

add("sport-baseball-bat", "sports", "a baseball bat", 420, [closed(chain(
    [[60, 210]], arc(80, 210, 30, math.pi, 1.5 * math.pi, 8),
    [[80, 180], [110, 196], [400, 196]],
    bez([400, 196], [600, 190], [800, 150], [900, 150]),
    arc(900, 210, 60, -math.pi / 2, math.pi / 2, 16),
    bez([900, 270], [800, 270], [600, 230], [400, 224]),
    [[400, 224], [110, 224], [80, 240]], arc(80, 210, 30, math.pi / 2, math.pi, 8),
))], cuts=["side-top", "side-bottom", "side-right"])

add("sport-hockey-rink", "sports", "a hockey rink", 560, [closed(chain(
    arc(250, 230, 170, math.pi, 1.5 * math.pi, 12), arc(750, 230, 170, -math.pi / 2, 0, 12),
    arc(750, 330, 170, 0, math.pi / 2, 12), arc(250, 330, 170, math.pi / 2, math.pi, 12),
))])

# ── everyday objects ──────────────────────────────────────────────────────
add("object-christmas-tree", "seasonal", "a Christmas tree", 1000, [mirror([
    [500, 60], [630, 300], [570, 300], [720, 520], [640, 520], [810, 780], [550, 780], [550, 900], [500, 900]])], cuts=MIRROR)

lobes = chain(
    [[500, 230]], bez([500, 230], [560, 200], [650, 205], [690, 260]),
    bez([690, 260], [800, 240], [880, 360], [870, 500]),
    bez([870, 500], [860, 680], [760, 760], [640, 760]),
    bez([640, 760], [590, 790], [540, 790], [500, 770]))
add("object-jack-o-lantern", "seasonal", "a pumpkin", 860, [mirror(lobes)], cuts=MIRROR)


def snowman_right():
    circles = [(500, 220, 110), (500, 470, 160), (500, 790, 210)]
    def cross(c1, c2):
        (x1, y1, ra), (x2, y2, rb) = c1, c2
        d = y2 - y1
        a = (ra * ra - rb * rb + d * d) / (2 * d)
        h = math.sqrt(ra * ra - a * a)
        return [x1 + h, y1 + a]
    p1 = cross(circles[0], circles[1])
    p2 = cross(circles[1], circles[2])
    ang = lambda c, p: math.atan2(p[1] - c[1], p[0] - c[0])
    c0, c1, c2 = circles
    return chain(arc(c0[0], c0[1], c0[2], -math.pi / 2, ang(c0, p1), 16),
                 arc(c1[0], c1[1], c1[2], ang(c1, p1), ang(c1, p2), 16),
                 arc(c2[0], c2[1], c2[2], ang(c2, p2), math.pi / 2, 20))
add("object-snowman", "seasonal", "a snowman", 1000, [mirror(snowman_right())], cuts=MIRROR)

add("object-cowboy-hat", "everyday objects", "a cowboy hat", 620, [mirror(chain(
    [[500, 170]], bez([500, 170], [540, 130], [610, 120], [650, 160]),
    bez([650, 160], [670, 250], [680, 330], [690, 380]),
    bez([690, 380], [800, 380], [880, 330], [930, 250]),
    bez([930, 250], [940, 380], [800, 470], [500, 470]),
))], cuts=MIRROR)

add("object-coffee-cup", "everyday objects", "a takeaway coffee cup with a lid", 1000, [mirror([
    [500, 120], [600, 120], [640, 160], [660, 165], [660, 215], [640, 220], [600, 880], [500, 880]])], cuts=MIRROR)

add("object-pizza-slice", "food", "a slice of pizza", 900, [closed(chain(
    [[500, 860]], [[180, 230]], bez([180, 230], [280, 140], [720, 140], [820, 230]), [[820, 230], [500, 860]],
))], cuts=["side-top", "corner-tl", "corner-tr"])


add("object-cupcake", "food", "a cupcake", 900, [mirror(chain(
    [[500, 140]], bez([500, 140], [560, 140], [580, 200], [560, 240]),
    bez([560, 240], [650, 240], [680, 320], [640, 360]),
    bez([640, 360], [740, 370], [760, 460], [700, 490]),
    [[700, 490], [650, 840], [500, 840]],
))], cuts=MIRROR)

hook = chain([[510, 440], [510, 820]], arc(465, 820, 45, 0, math.pi, 12))
add("object-umbrella", "everyday objects", "an umbrella", 1000, [closed(chain(
    [[500, 80]], bez([500, 80], [720, 80], [880, 240], [900, 440]),
    bez([900, 440], [860, 410], [800, 410], [767, 440]),
    bez([767, 440], [730, 410], [670, 410], [633, 440]),
    bez([633, 440], [600, 410], [540, 410], [510, 440]),
    hook, hook[::-1],  # the handle, drawn down and back up
    bez([510, 440], [460, 410], [400, 410], [367, 440]),
    bez([367, 440], [330, 410], [270, 410], [233, 440]),
    bez([233, 440], [200, 410], [140, 410], [100, 440]),
    bez([100, 440], [120, 240], [280, 80], [500, 80]),
)[:-1])], cuts=["side-left", "side-right", "side-top"])

add("object-lightning-bolt", "everyday objects", "a lightning bolt", 1000, [closed([
    [560, 40], [300, 540], [480, 540], [380, 960], [720, 400], [530, 400], [700, 40]])], cuts=["side-top", "side-bottom", "middle-h"])

add("object-anchor", "everyday objects", "an anchor", 1000, [mirror(chain(
    arc(500, 140, 70, -math.pi / 2, math.pi * 0.36, 12),
    [[500 + 70 * math.cos(math.pi * 0.36), 140 + 70 * math.sin(math.pi * 0.36)], [525, 230], [650, 230], [650, 270], [525, 270], [525, 820]],
    bez([525, 820], [640, 800], [740, 720], [780, 600]),
    [[780, 600], [740, 610], [800, 540], [830, 650], [800, 630]],
    bez([800, 630], [760, 780], [640, 900], [500, 910]),
))], cuts=MIRROR)

add("object-key", "everyday objects", "an old-fashioned key", 520, [closed(chain(
    arc(200, 260, 130, 0.25, 2 * math.pi - 0.25, 40),
    [[200 + 130 * math.cos(-0.25), 260 + 130 * math.sin(-0.25)], [880, 228], [880, 260], [850, 260], [850, 340], [810, 340], [810, 290], [770, 290], [770, 330], [730, 330], [730, 292], [326, 292]],
))], cuts=["side-left", "corner-tl", "corner-bl"])

add("object-hot-air-balloon", "everyday objects", "a hot-air balloon", 1000, [mirror(chain(
    [[500, 50]], bez([500, 50], [720, 50], [800, 260], [760, 420]),
    bez([760, 420], [720, 560], [600, 640], [560, 700]),
    [[560, 700], [570, 790], [590, 790], [590, 900], [500, 900]],
))], cuts=MIRROR)

add("object-cactus", "everyday objects", "a saguaro cactus", 1000, [mirror(chain(
    arc(500, 140, 70, -math.pi / 2, 0, 8), [[570, 140], [570, 520], [700, 520], [700, 330]],
    arc(745, 330, 45, math.pi, 2 * math.pi, 8), [[790, 330], [790, 610], [570, 610], [570, 940], [500, 940]],
))], cuts=MIRROR)

add("object-mitten", "everyday objects", "a mitten", 1000, [closed(chain(
    [[330, 900], [330, 360]], bez([330, 360], [330, 120], [670, 120], [670, 360]),
    [[670, 360], [670, 470]], bez([670, 470], [760, 380], [860, 430], [800, 520]),
    [[800, 520], [690, 680], [690, 900]],
))], cuts=["side-top", "side-right", "corner-tr"])

for s in S:
    with open(f"{OUT}/{s['id']}.json", "w") as f:
        json.dump(s, f)
print(len(S))
