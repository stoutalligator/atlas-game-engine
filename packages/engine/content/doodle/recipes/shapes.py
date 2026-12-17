"""Builds the simple-outline and math-curve Doodle sources (original geometry, no data).

    python3 content/doodle/recipes/shapes.py content/doodle/sources

Everything is parametric or mirrored, so outlines are exact. Mirror-symmetric
objects can take any cut: the engine spots the symmetry and rejects cuts that
hide the middle (the player must see both sides to know where to mirror).
"""
import json, math, sys
OUT = sys.argv[1]
MIRROR = None  # any cut; the engine rejects cuts that hide a symmetric shape's middle
PROV = {"method": "ai-assisted", "source": "Original simple geometry drawn for ATLAS Doodle (parametric curves and mirrored outlines)",
        "license": "Original (ATLAS)", "checkedBy": "awaiting first review",
        "notes": "Drafted with Claude Code; approve in the review queue only if the outline is the recognizable standard form."}
def r1(p): return [round(p[0], 1), round(p[1], 1)]
def closed(pts): pts = [r1(p) for p in pts]; pts.append(pts[0]); return pts
def mirror(right, cx):
    """right: points from top centre down the right side to bottom centre. Returns a closed outline."""
    left = [[2 * cx - x, y] for x, y in reversed(right[1:-1])]
    return closed(right + left)
def bez(p0, p1, p2, p3, n=16):
    out = []
    for i in range(n + 1):
        t = i / n; u = 1 - t
        out.append([u**3*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t**3*p3[0], u**3*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t**3*p3[1]])
    return out
def chain(*curves):
    pts = []
    for c in curves: pts += c if not pts else c[1:]
    return pts
def arc(cx, cy, r, a0, a1, n=24, ry=None):
    ry = ry or r
    return [[cx + r*math.cos(a0+(a1-a0)*i/n), cy + ry*math.sin(a0+(a1-a0)*i/n)] for i in range(n+1)]
S = []
def add_m(*a, **k):
    add(*a, **k, cuts=MIRROR)
def add(id, cat, title, height, paths, prompt=None, ptype="shape", cuts=None):
    d = {"id": id, "type": ptype, "category": cat, "title": title, "height": height, "paths": paths, "provenance": PROV}
    if prompt: d["prompt"] = prompt
    if cuts: d["cuts"] = cuts
    S.append(d)

# heart: classic parametric heart
pts = []
for i in range(80):
    t = 2*math.pi*i/80
    x = 16*math.sin(t)**3; y = 13*math.cos(t)-5*math.cos(2*t)-2*math.cos(3*t)-math.cos(4*t)
    pts.append([500 + 24*x, 400 - 24*y])
add("icon-heart", "symbols", "a heart ♥", 860, [closed(pts)], "Complete the heart shape.")
# star
pts = []
for i in range(10):
    a = -math.pi/2 + i*math.pi/5; r = 360 if i % 2 == 0 else 145
    pts.append([500 + r*math.cos(a), 430 + r*math.sin(a)])
add("icon-star", "symbols", "a five-pointed star", 860, [closed(pts)], "Complete the five-pointed star.")
# crescent moon: outer circle arc + inner arc
outer = arc(500, 400, 300, math.radians(-60), math.radians(240), 40)
p_end, p_start = outer[-1], outer[0]
# inner circle offset to the upper right passing through both tips
inner = arc(640, 330, 250, 0, 0, 1)  # placeholder
# compute inner circle through the two tips with centre on line
cx2, cy2 = 680, 250
r2 = math.hypot(p_start[0]-cx2, p_start[1]-cy2)
a_s = math.atan2(p_end[1]-cy2, p_end[0]-cx2); a_e = math.atan2(p_start[1]-cy2, p_start[0]-cx2)
if a_e < a_s: a_e += 2*math.pi
inner = arc(cx2, cy2, r2, a_s, a_e, 30)
inner = list(reversed(inner)) if math.hypot(inner[0][0]-p_end[0], inner[0][1]-p_end[1]) > 5 else inner
add("icon-crescent-moon", "nature", "a crescent moon", 800, [closed(chain(outer, inner[1:-1]))], "Complete the crescent moon.")
# apple: right half then mirror, plus stem and leaf? stem only
right = chain(bez([500, 250], [560, 190], [700, 190], [760, 280]), bez([760, 280], [830, 400], [800, 600], [700, 700]),
              bez([700, 700], [640, 760], [570, 760], [500, 720]))
add("icon-apple", "food", "an apple", 900, [mirror(right, 500), [[500, 252], [508, 190], [530, 140]]], "Complete the outline of an apple (with its stem).")
# pear
right = chain(bez([500, 150], [560, 150], [580, 230], [585, 330]), bez([585, 330], [590, 420], [720, 480], [720, 640]),
              bez([720, 640], [720, 760], [600, 820], [500, 820]))
add("icon-pear", "food", "a pear", 900, [mirror(right, 500), [[500, 152], [505, 100], [525, 70]]], "Complete the outline of a pear (with its stem).")
# light bulb
right = chain(arc(500, 380, 250, -math.pi/2, math.radians(50), 24), bez([660.7, 571.5], [620, 620], [600, 650], [600, 700]),
              [[600, 700], [600, 800], [560, 840], [500, 840]])
add_m("icon-light-bulb", "objects", "a light bulb", 920, [mirror(right, 500)], "Complete the outline of a light bulb.")
# wine glass
right = chain([[500, 120], [700, 120]], bez([700, 120], [720, 300], [680, 420], [520, 470]), [[520, 470], [520, 760], [660, 790], [660, 810], [500, 810]])
add_m("icon-wine-glass", "objects", "a wine glass", 900, [mirror(right, 500)], "Complete the outline of a wine glass.")
# bell
right = chain([[500, 120], [530, 125]], bez([530, 125], [540, 160], [560, 170], [600, 190]), bez([600, 190], [690, 230], [690, 380], [700, 520]),
              bez([700, 520], [710, 620], [760, 650], [780, 690]), [[780, 690], [500, 690]])
add_m("icon-bell", "objects", "a bell", 820, [mirror(right, 500)], "Complete the outline of a bell.")
# water drop
right = chain(bez([500, 120], [560, 220], [720, 420], [720, 560]), arc(500, 560, 220, 0, math.pi/2, 20))
add("icon-water-drop", "nature", "a water drop", 860, [mirror(right, 500)], "Complete the water drop.")
add("icon-house", "objects", "a simple house (square walls, triangle roof)", 860,
    [closed([[500, 120], [840, 420], [760, 420], [760, 760], [240, 760], [240, 420], [160, 420]])],
    "Complete the simple house: square walls under a triangle roof.")
# arrow
add("icon-arrow", "symbols", "a right-pointing arrow", 700,
    [closed([[120, 270], [560, 270], [560, 120], [880, 350], [560, 580], [560, 430], [120, 430]])], "Complete the arrow pointing right.")
add("icon-hexagon", "symbols", "a regular hexagon", 860,
    [closed([[500 + 340*math.cos(math.pi/6 + k*math.pi/3), 430 + 340*math.sin(math.pi/6 + k*math.pi/3)] for k in range(6)])], "Complete the regular hexagon.")
# infinity (lemniscate of Bernoulli)
pts = []
for i in range(80):
    t = 2*math.pi*i/80; d = 1 + math.sin(t)**2
    pts.append([500 + 400*math.cos(t)/d, 330 + 400*math.sin(t)*math.cos(t)/d])
add("icon-infinity", "symbols", "the infinity symbol ∞", 660, [closed(pts)], "Complete the infinity symbol ∞.")
# egg
pts = []
for i in range(64):
    t = 2*math.pi*i/64
    x = 250*math.cos(t); y = 330*math.sin(t)
    x *= 1 + 0.18*math.sin(t)  # wider at the bottom
    pts.append([500 + x, 450 + y])
add("icon-egg", "food", "an egg", 900, [closed(pts)], "Complete the outline of an egg.")
# guitar
right = chain([[500, 60], [530, 60], [530, 380]], bez([530, 380], [640, 380], [660, 470], [610, 540]),
              bez([610, 540], [590, 570], [600, 600], [640, 630]), bez([640, 630], [760, 700], [740, 900], [500, 920]))
add_m("icon-guitar", "objects", "an acoustic guitar", 980, [mirror(right, 500)], "Complete the outline of an acoustic guitar.")
add("line-sine-wave", "symbols", "a sine wave", 600,
    [[[r1([100 + 800*i/120, 300 - 180*math.sin(4*math.pi*i/120)]) for i in range(121)]][0]],
    "Draw the missing part of the sine wave (two full cycles).", ptype="line")
# spiral
pts = [[500 + (20 + 18*t)*math.cos(t), 430 + (20 + 18*t)*math.sin(t)] for t in [k*0.25 for k in range(0, 76)]]
add("line-spiral", "symbols", "an Archimedean spiral", 860, [[r1(p) for p in pts]], "Draw the missing part of the spiral (it widens at a steady rate).", ptype="line")

# ── mirror-symmetric objects (only side cuts) ────────────────────────────
def obj(id, title, right, cat="objects", height=900, extra=None):
    paths = [mirror(right, 500)] + (extra or [])
    add(id, cat, title, height, paths, f"Complete the outline of {title}: it's mirror-symmetric.", cuts=MIRROR)
obj("obj-spade", "a spade ♠", chain(bez([500,90],[560,190],[780,330],[760,500]), bez([760,500],[740,640],[580,640],[530,580]), [[530,580],[570,760],[500,760]]), "symbols")
obj("obj-shield", "a shield", chain([[500,100],[780,150]], bez([780,150],[790,450],[700,680],[500,800])), "objects")
obj("obj-bowling-pin", "a bowling pin", chain(bez([500,60],[580,60],[600,150],[570,250]), bez([570,250],[545,320],[560,360],[640,470]), bez([640,470],[720,580],[690,780],[600,840]), [[600,840],[500,840]]), height=900)
obj("obj-vase", "a vase", chain([[500,100],[600,100],[590,140]], bez([590,140],[560,220],[760,380],[740,560]), bez([740,560],[720,720],[640,800],[600,820]), [[600,820],[500,820]]))
obj("obj-bottle", "a bottle", chain([[500,60],[560,60],[560,260]], bez([560,260],[560,330],[680,360],[680,450]), [[680,450],[680,820],[500,820]]))
obj("obj-hourglass", "an hourglass", chain([[500,100],[720,100],[720,140]], bez([720,140],[720,330],[540,400],[540,450]), bez([540,450],[540,500],[720,570],[720,760]), [[720,760],[720,800],[500,800]]))
obj("obj-trophy", "a trophy cup", chain([[500,110],[690,110]], bez([690,110],[690,330],[620,420],[540,440]), [[540,440],[540,640],[640,700],[640,780],[500,780]]))
obj("obj-chess-pawn", "a chess pawn", chain(arc(500,230,95,-math.pi/2,math.radians(60),20), [[547.5,312.3],[600,330],[600,360],[560,370]], bez([560,370],[600,520],[640,620],[690,700]), [[690,700],[720,780],[500,780]]))
obj("obj-rocket", "a rocket", chain(bez([500,80],[600,160],[640,300],[630,560]), [[630,560],[740,700],[740,780],[620,720],[600,780],[500,780]]))
obj("obj-keyhole", "a keyhole", chain(arc(500,330,150,-math.pi/2,math.radians(55),24), [[586,453],[640,760],[500,760]]), "symbols")
obj("obj-padlock", "a padlock", chain([[500,110]], bez([500,110],[640,110],[660,200],[660,380]), [[660,380],[740,380],[740,800],[500,800]]))
obj("obj-ice-cream", "an ice cream cone", chain(bez([500,110],[640,110],[730,220],[700,350]), [[700,350],[500,840]]), "food")
obj("obj-flask", "a laboratory flask", chain([[500,80],[570,80],[570,330],[780,760],[780,800],[500,800]]))
obj("obj-mushroom", "a mushroom", chain(bez([500,140],[700,140],[820,280],[800,420]), [[800,420],[580,420],[580,740],[500,740]]), "nature")
obj("obj-acorn", "an acorn", chain([[500,80],[520,80],[530,160]], bez([530,160],[700,170],[720,280],[700,330]), [[700,330],[640,340]], bez([640,340],[650,560],[580,700],[500,800])), "nature")
obj("obj-table-lamp", "a table lamp", chain([[500,140],[620,140],[720,420],[530,420],[530,720],[640,760],[640,800],[500,800]]))
# Pruned (Nov 2026): plain polygons, the house, and math curves read as too
# obvious or too abstract for a daily puzzle.
PRUNED = {"icon-hexagon", "icon-house", "line-sine-wave", "line-spiral"}
S = [s for s in S if s["id"] not in PRUNED]
for s in S:
    json.dump(s, open(f"{OUT}/{s['id']}.json", "w"))
print(len(S))
