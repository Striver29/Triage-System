"""Build the DOTA team presentation (6 slides, 16:9) for the MOET
Consumer Protection Triage System. Brand palette mirrors the dashboard."""

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE
from pptx.oxml.ns import qn

NAVY = RGBColor(0x1B, 0x2A, 0x4A)
CREAM = RGBColor(0xF7, 0xF6, 0xF3)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
GREY = RGBColor(0x5B, 0x64, 0x70)
RED = RGBColor(0xB3, 0x26, 0x1E)
AMBER = RGBColor(0xB4, 0x53, 0x09)
GOLD = RGBColor(0xCA, 0x8A, 0x04)
GREEN = RGBColor(0x15, 0x80, 0x3D)
BLUE = RGBColor(0x1B, 0x5E, 0x8C)
PURPLE = RGBColor(0x6B, 0x3F, 0xA0)

W, H = Inches(13.333), Inches(7.5)
prs = Presentation()
prs.slide_width, prs.slide_height = W, H
BLANK = prs.slide_layouts[6]

HEAD, BODY = "Georgia", "Calibri"


def rect(slide, x, y, w, h, fill, line=None, radius=False):
    shp = slide.shapes.add_shape(
        MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE,
        Inches(x), Inches(y), Inches(w), Inches(h))
    shp.fill.solid()
    shp.fill.fore_color.rgb = fill
    if line:
        shp.line.color.rgb = line
        shp.line.width = Pt(1)
    else:
        shp.line.fill.background()
    shp.shadow.inherit = False
    return shp


def text(slide, x, y, w, h, runs, size=18, color=NAVY, bold=False, font=BODY,
         align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, spacing=1.0):
    """runs: str, or list of paragraphs; each paragraph: str or list of (txt, overrides)"""
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    if isinstance(runs, str):
        runs = [runs]
    for i, para in enumerate(runs):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        p.line_spacing = spacing
        if isinstance(para, str):
            para = [(para, {})]
        for txt, ov in para:
            r = p.add_run()
            r.text = txt
            r.font.name = ov.get("font", font)
            r.font.size = Pt(ov.get("size", size))
            r.font.bold = ov.get("bold", bold)
            r.font.color.rgb = ov.get("color", color)
            if ov.get("italic"):
                r.font.italic = True
    return tb


def cedar(slide, x, y, scale, color):
    """The dashboard's cedar-seal mark (same path as the UI logo)."""
    pts = [(12, 2), (18, 12), (14, 12), (18, 20), (6, 20), (10, 12), (6, 12)]
    e = lambda v: Emu(int(Inches(scale) * v / 24))
    fb = slide.shapes.build_freeform(Emu(Inches(x)) + e(pts[0][0]), Emu(Inches(y)) + e(pts[0][1]), scale=1)
    fb.add_line_segments(
        [(Emu(Inches(x)) + e(px), Emu(Inches(y)) + e(py)) for px, py in pts[1:]],
        close=True)
    shp = fb.convert_to_shape()
    shp.fill.solid()
    shp.fill.fore_color.rgb = color
    shp.line.fill.background()
    shp.shadow.inherit = False
    return shp


def chip(slide, x, y, w, h, label, bg, fg, size=13, bold=True):
    rect(slide, x, y, w, h, bg, radius=True)
    text(slide, x + 0.08, y, w - 0.16, h, label, size=size, color=fg, bold=bold,
         align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)


def header(slide, kicker, title, sub=None):
    rect(slide, 0, 0, 13.333, 7.5, CREAM)
    rect(slide, 0, 0, 0.22, 7.5, NAVY)
    text(slide, 0.65, 0.32, 11.8, 0.4, kicker.upper(), size=12, color=RED, bold=True)
    text(slide, 0.62, 0.62, 12.2, 0.9, title, size=31, bold=True, font=HEAD)
    if sub:
        text(slide, 0.65, 1.38, 12.0, 0.45, sub, size=14, color=GREY)


# ----------------------------------------------------------------- slide 1
s = prs.slides.add_slide(BLANK)
rect(s, 0, 0, 13.333, 7.5, NAVY)
rect(s, 0, 7.02, 13.333, 0.48, RED)
cedar(s, 0.85, 0.7, 0.95, CREAM)
text(s, 1.95, 0.78, 6, 0.5, "TEAM  D O T A", size=16, color=RGBColor(0xE8, 0xA7, 0x00), bold=True)
text(s, 1.95, 1.1, 8, 0.4, "Data Over Tedious Admin", size=12, color=CREAM)
text(s, 0.85, 2.35, 11.7, 1.9,
     ["From Complaint to Action", "in Seconds."],
     size=52, color=WHITE, bold=True, font=HEAD, spacing=1.02)
text(s, 0.88, 4.55, 11.5, 0.5,
     "An AI triage desk for Lebanon's consumer complaints — Ministry of Economy & Trade, Consumer Protection Directorate",
     size=16, color=RGBColor(0xC9, 0xD2, 0xE3))
text(s, 0.88, 6.0, 11.5, 0.4,
     "Abdulaziz Al-Shujaa   ·   Omar Wadhah   ·   Team DOTA",
     size=14, color=CREAM, bold=True)

# ----------------------------------------------------------------- slide 2
s = prs.slides.add_slide(BLANK)
header(s, "The problem", "1,002 complaints. One inbox. No order.",
       "Every complaint — a rotten meal, a rigged scale, an unlicensed shop — lands in the same pile and waits its turn.")
import json as _json
import urllib.request as _rq
try:
    _summary = _json.load(_rq.urlopen("http://localhost:8077/api/summary", timeout=5))
    _crit = str(_summary["priority_counts"]["CRITICAL"])
except Exception:
    _crit = "135"

stats = [
    (_crit, "CRITICAL complaints buried\nin the pile right now", RED),
    ("Weeks", "for a dangerous case to reach\nan inspector by manual sorting", AMBER),
    ("5", "provinces, one overwhelmed\nreview team", NAVY),
]
for i, (big, capt, col) in enumerate(stats):
    x = 0.65
    y = 2.1 + i * 1.55
    rect(s, x, y, 5.7, 1.35, WHITE, radius=True)
    text(s, x + 0.25, y + 0.12, 2.35, 1.1, big, size=30 if len(big) > 4 else 37,
         color=col, bold=True, font=HEAD, anchor=MSO_ANCHOR.MIDDLE)
    text(s, x + 2.5, y + 0.12, 3.1, 1.1, capt, size=13.5, color=GREY, anchor=MSO_ANCHOR.MIDDLE)
s.shapes.add_picture("presentation/chart_priority_donut.png", Inches(6.9), Inches(2.0), width=Inches(5.9))
text(s, 6.9, 6.55, 5.9, 0.5, "Real distribution from the live system — severity is invisible until you triage.",
     size=12, color=GREY, align=PP_ALIGN.CENTER)

# ----------------------------------------------------------------- slide 3
s = prs.slides.add_slide(BLANK)
header(s, "The product", "One desk, end to end — and the citizen is part of it",
       "Submitted complaints are triaged by AI in under a second, queued by urgency, and tracked to the finish line.")
flow = [("1. Citizen submits", "with their OWN urgency rating"),
        ("2. AI triages instantly", "category, score, deadline"),
        ("3. Inspector queue", "Critical first, map in hand"),
        ("4. Tracked to closure", "every step timestamped")]
for i, (t, sub) in enumerate(flow):
    x = 0.65 + i * 3.25
    rect(s, x, 1.95, 2.85, 1.05, NAVY, radius=True)
    text(s, x + 0.12, 2.03, 2.6, 0.45, t, size=14.5, color=WHITE, bold=True)
    text(s, x + 0.12, 2.45, 2.6, 0.42, sub, size=11.5, color=RGBColor(0xC9, 0xD2, 0xE3))
    if i < 3:
        text(s, x + 2.84, 2.12, 0.45, 0.6, "→", size=24, color=RED, bold=True)
feats = [
    ("AI priority + 0–100 score", "every complaint ranked the moment it arrives", RED),
    ("MoH violation report", "AI-drafted, citing Law 35/2015 article by article", BLUE),
    ("Live Lebanon heatmap", "category heat colors on a real map", GREEN),
    ("Deadline per complaint", "Critical 1 day → Low 14 days, overdue flags", AMBER),
    ("Instant search", "any ID, name, shop or phrase across 1,000+ cases", PURPLE),
    ("Audit trail", "who moved it, when — stored, not remembered", NAVY),
]
for i, (t, sub, col) in enumerate(feats):
    x = 0.65 + (i % 3) * 4.25
    y = 3.5 + (i // 3) * 1.7
    rect(s, x, y, 3.95, 1.5, WHITE, radius=True)
    rect(s, x, y, 0.12, 1.5, col)
    text(s, x + 0.3, y + 0.14, 3.5, 0.5, t, size=15, bold=True, font=HEAD)
    text(s, x + 0.3, y + 0.68, 3.5, 0.75, sub, size=12, color=GREY)

# ----------------------------------------------------------------- slide 4
s = prs.slides.add_slide(BLANK)
header(s, "Why DOTA is different", "Five angles you won't see at the next table")
novel = [
    ("Three opinions on every priority", RED,
     "The citizen rates urgency, the model scores it, the AI auditor re-reads it — disagreements are flagged, not averaged. Nobody's voice is silently dropped."),
    ("Knows when it's the wrong ministry", BLUE,
     "A hospital complaint doesn't belong to MOET. The system detects out-of-mandate cases and recommends the right ministry — wrong-door complaints stop dying in the wrong queue."),
    ("One main category — but the full story", PURPLE,
     "Spoiled food sold at a fake discount is one case, two problems. We keep a single owning category and surface the rest as subcategories instead of forcing a coin flip."),
    ("Accountability is built in, not promised", AMBER,
     "Severity sets a deadline (1–14 days), the clock starts at submission, and every status change is timestamped. 'We'll get to it' becomes a date."),
    ("Runs on a budget of $0", GREEN,
     "A featherweight classifier plus a free-tier LLM. No GPU bill, no per-seat license — deployable by a ministry, not just a demo."),
]
for i, (t, col, sub) in enumerate(novel):
    y = 1.62 + i * 1.13
    rect(s, 0.65, y, 12.05, 0.99, WHITE, radius=True)
    shp = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(0.85), Inches(y + 0.25), Inches(0.5), Inches(0.5))
    shp.fill.solid(); shp.fill.fore_color.rgb = col; shp.line.fill.background(); shp.shadow.inherit = False
    text(s, 0.85, y + 0.25, 0.5, 0.5, str(i + 1), size=16, color=WHITE, bold=True,
         align=PP_ALIGN.CENTER, anchor=MSO_ANCHOR.MIDDLE)
    text(s, 1.55, y + 0.08, 4.05, 0.85, t, size=15.5, bold=True, font=HEAD, anchor=MSO_ANCHOR.MIDDLE)
    text(s, 5.7, y + 0.06, 6.85, 0.9, sub, size=11.5, color=GREY, anchor=MSO_ANCHOR.MIDDLE)

# ----------------------------------------------------------------- slide 5
s = prs.slides.add_slide(BLANK)
header(s, "Does the AI hold up?", "97.4% accuracy — measured the honest way")
chips5 = [
    ("97.4% ± 1.0", "5-fold cross-validated accuracy", GREEN),
    ("0 leakage", "every score is out-of-fold:\nthe model never grades its own homework", BLUE),
    ("34 flagged", "low-confidence cases routed\nto a human, by design", AMBER),
]
for i, (big, sub, col) in enumerate(chips5):
    x = 0.65 + i * 4.25
    rect(s, x, 1.7, 3.95, 1.05, WHITE, radius=True)
    text(s, x + 0.2, 1.78, 1.95, 0.9, big, size=21, color=col, bold=True, font=HEAD, anchor=MSO_ANCHOR.MIDDLE)
    text(s, x + 2.05, 1.74, 1.85, 1.0, sub, size=10.5, color=GREY, anchor=MSO_ANCHOR.MIDDLE)
s.shapes.add_picture("presentation/../reports/1_performance.png", Inches(0.65), Inches(3.0), width=Inches(8.1))
s.shapes.add_picture("presentation/../reports/6_model_comparison.png", Inches(8.95), Inches(3.18), width=Inches(3.95))
text(s, 0.65, 5.75, 12.05, 1.2, [
    [("Why this model? ", {"bold": True, "size": 14}),
     ("Four algorithms tied near 97% — we kept the only one that is both probability-calibrated (so the “needs human review” flag is trustworthy) and explainable word-by-word (so an inspector sees WHY a complaint was classified).", {"size": 13, "color": GREY})],
], size=13)

# ----------------------------------------------------------------- slide 6
s = prs.slides.add_slide(BLANK)
header(s, "Impact & road ahead", "From a pile of PDFs to a national early-warning system")
impact = [
    ("Seconds, not weeks", "a Critical complaint is at the top of the queue before the citizen closes the tab"),
    ("Every case has a date", "deadlines + audit trail turn goodwill into measurable SLA compliance"),
    ("Inspect where the map glows", "send teams to provinces and categories that are heating up — not by gut feel"),
    ("Citizens become partners", "their urgency is recorded, cross-checked and visibly acted on"),
]
for i, (t, sub) in enumerate(impact):
    y = 1.85 + i * 1.08
    rect(s, 0.65, y, 6.35, 0.94, WHITE, radius=True)
    text(s, 0.9, y + 0.07, 6.0, 0.4, t, size=14.5, bold=True, font=HEAD)
    text(s, 0.9, y + 0.46, 5.95, 0.45, sub, size=11, color=GREY)
s.shapes.add_picture("presentation/chart_province_bar.png", Inches(7.35), Inches(1.8), width=Inches(5.5))
text(s, 7.35, 5.0, 5.5, 0.35, "Where the pressure is today (live data)", size=11, color=GREY, align=PP_ALIGN.CENTER)
text(s, 0.65, 6.18, 3.0, 0.4, "NEXT:", size=13, color=RED, bold=True)
steps = ["Arabic + WhatsApp intake", "Inspector mobile app", "Cross-ministry routing API", "National rollout"]
for i, st in enumerate(steps):
    chip(s, 1.35 + i * 2.95, 6.12, 2.75, 0.5, st, NAVY, WHITE, size=12)
text(s, 1.35, 6.85, 11.0, 0.45,
     [[("Team DOTA — ", {"bold": True, "size": 14}), ("Data Over Tedious Admin. Thank you.", {"size": 14, "color": GREY})]])

prs.save("presentation/DOTA_Triage_Presentation.pptx")
print("saved presentation/DOTA_Triage_Presentation.pptx with", len(prs.slides.__iter__.__self__._sldIdLst), "slides")
