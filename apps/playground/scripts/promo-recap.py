"""The round as a drawn chart, for the arcade cut: manim render promo-recap.py Recap.

FLIGHTS is the shots' real paths from the side (edit.flights in the editor), LABELS their distances.
"""
import json
import os

import numpy as np
from manim import *

config.pixel_width, config.pixel_height, config.frame_rate = 1080, 1920, 30
config.frame_width, config.frame_height = 9, 16
config.background_color = "#0a3a26"
BEAT = 60 / 122
COLORS = ["#ffe14d", "#ff8a3d", "#ff5fa8"]
FONT = "Inter Display"


class Recap(Scene):
    def construct(self):
        flights = json.load(open(os.environ["FLIGHTS"]))
        labels = os.environ["LABELS"].split(",")
        total = sum(f[-1][0] for f in flights)
        wide, base, high = 7.4, 0.55, 0.27
        x = lambda m: -wide / 2 + wide * m / total
        grid = VGroup(*[Line([x(m), base, 0], [x(m), base + 4.3, 0], stroke_width=2, color="#ffffff", stroke_opacity=0.12) for m in range(0, int(total) + 1, 50)])
        ground = Line([-4.5, base, 0], [4.5, base, 0], stroke_width=10, color="#4ec46f")
        pin = VGroup(Line([x(total), base, 0], [x(total), base + 1.5, 0], stroke_width=8, color=WHITE),
                     Polygon([x(total), base + 1.5, 0], [x(total) + 0.68, base + 1.22, 0], [x(total), base + 0.94, 0], color=COLORS[0], fill_opacity=1, stroke_width=0))
        title = Text(os.environ.get("TITLE", "3 SHOTS · PAR 4"), font=FONT, weight="HEAVY", color=COLORS[0]).scale_to_fit_width(6.6).move_to([0, 6.35, 0])
        self.add(grid, ground)
        self.play(FadeIn(title, scale=1.4), GrowFromEdge(pin, DOWN), run_time=BEAT * 0.8)
        self.wait(BEAT * 0.2)
        gone = 0
        for f, label, color in zip(flights, labels, COLORS):
            a, b = f[0][1], f[-1][1]
            end = f[-1][0]
            pts = [np.array([x(gone + d), base + 0.06 + high * max(0, z - (a + (b - a) * d / max(end, 1))), 0]) for d, z in f]
            path = VMobject(color=color, stroke_width=16).set_points_as_corners(pts)
            glow = path.copy().set_stroke(width=38, opacity=0.22)
            dot = Dot(pts[0], radius=0.17, color=WHITE)
            top = max(p[1] for p in pts)
            text = Text(label, font=FONT, weight="HEAVY", color=WHITE).scale(0.95)
            text.move_to([x(gone + end / 2) if end > 30 else 3.72, top + 0.55 if end > 30 else base + 2.15, 0])
            long = end > 30
            self.play(Create(path), Create(glow), MoveAlongPath(dot, path), FadeIn(text, shift=UP * 0.3),
                      run_time=BEAT * (0.92 if long else 0.6), rate_func=smooth)
            self.wait(BEAT * (0.08 if long else 0.4))
            self.remove(dot)
            gone += end
        self.play(Flash([x(total), base + 0.1, 0], color=COLORS[0], line_length=0.6, num_lines=14, flash_radius=0.4, line_stroke_width=9), run_time=BEAT)
        self.wait(BEAT * 2)
