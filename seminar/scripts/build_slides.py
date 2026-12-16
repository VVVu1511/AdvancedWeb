"""Build the 16:9 seminar deck as slides.pdf from freeze-v1 evidence."""

from __future__ import annotations

import json
from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas


ROOT = Path(__file__).parents[1]
OUT = ROOT / "slides.pdf"
W, H = 960, 540
INK = HexColor("#111827")
MUTED = HexColor("#4b5563")
LIGHT = HexColor("#f3f4f6")
TRUST = HexColor("#c2410c")
VERIFY = HexColor("#1d4ed8")
GREEN = HexColor("#047857")


def wrap(text: str, font: str, size: float, width: float) -> list[str]:
    lines: list[str] = []
    for paragraph in text.split("\n"):
        words = paragraph.split()
        if not words:
            lines.append("")
            continue
        line = words[0]
        for word in words[1:]:
            candidate = f"{line} {word}"
            if stringWidth(candidate, font, size) <= width:
                line = candidate
            else:
                lines.append(line)
                line = word
        lines.append(line)
    return lines


def text(c: canvas.Canvas, value: str, x: float, y: float, width: float, *,
         size: float = 18, color=INK, font: str = "Helvetica", leading: float | None = None) -> float:
    leading = leading or size * 1.25
    c.setFont(font, size)
    c.setFillColor(color)
    for line in wrap(value, font, size, width):
        c.drawString(x, y, line)
        y -= leading
    return y


def title(c: canvas.Canvas, value: str, number: int) -> None:
    c.setFillColor(INK)
    c.setFont("Helvetica-Bold", 28)
    c.drawString(54, 486, value)
    c.setStrokeColor(HexColor("#d1d5db"))
    c.setLineWidth(1)
    c.line(54, 468, 906, 468)
    c.setFont("Helvetica", 10)
    c.setFillColor(HexColor("#9ca3af"))
    c.drawRightString(906, 22, str(number))


def footer(c: canvas.Canvas, value: str) -> None:
    c.setFont("Helvetica-Oblique", 8)
    c.setFillColor(HexColor("#6b7280"))
    c.drawString(54, 22, value[:155])


def bullet(c: canvas.Canvas, value: str, x: float, y: float, width: float, *,
           size: float = 17, color=INK) -> float:
    c.setFillColor(color)
    c.circle(x + 4, y + 5, 2.5, stroke=0, fill=1)
    return text(c, value, x + 18, y, width - 18, size=size, color=color, leading=size * 1.3) - 8


def image_fit(c: canvas.Canvas, path: Path, x: float, y: float, width: float, height: float) -> None:
    image = ImageReader(str(path))
    iw, ih = image.getSize()
    scale = min(width / iw, height / ih)
    rw, rh = iw * scale, ih * scale
    c.drawImage(image, x + (width - rw) / 2, y + (height - rh) / 2, rw, rh, preserveAspectRatio=True)


def box(c: canvas.Canvas, x: float, y: float, width: float, height: float, *, fill=LIGHT, stroke="#d1d5db") -> None:
    c.setFillColor(fill)
    c.setStrokeColor(HexColor(stroke) if isinstance(stroke, str) else stroke)
    c.roundRect(x, y, width, height, 8, stroke=1, fill=1)


def node(c: canvas.Canvas, label: str, x: float, y: float, width: float, color) -> None:
    c.setFillColor(color)
    c.setStrokeColor(color)
    c.roundRect(x, y, width, 54, 8, stroke=1, fill=1)
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 14)
    c.drawCentredString(x + width / 2, y + 21, label)


def connector(c: canvas.Canvas, x1: float, y1: float, x2: float, y2: float) -> None:
    c.setStrokeColor(HexColor("#6b7280"))
    c.setLineWidth(2)
    c.line(x1, y1, x2, y2)
    c.setFillColor(HexColor("#6b7280"))
    c.circle(x2, y2, 3, stroke=0, fill=1)


def build() -> None:
    c = canvas.Canvas(str(OUT), pagesize=(W, H))
    c.setTitle("Trust the A2A task state, or verify the outcome?")

    # 1 Cover
    c.setFillColor(HexColor("#0f172a"))
    c.rect(0, 0, W, H, stroke=0, fill=1)
    c.setFillColor(HexColor("#1e293b"))
    c.rect(600, 0, 360, H, stroke=0, fill=1)
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 36)
    c.drawString(54, 412, "Trust the A2A task state,")
    c.drawString(54, 365, "or verify the outcome?")
    text(c, "When an agent reports completed work, should the orchestrator believe it or check the system of record?",
         54, 300, 490, size=20, color=HexColor("#dbeafe"), leading=27)
    c.setFont("Helvetica", 13)
    c.setFillColor(HexColor("#94a3b8"))
    c.drawString(54, 78, "Seminar E4  |  freeze-v1  |  5 paired seeds")
    node(c, "REMOTE AGENT", 668, 360, 220, TRUST)
    node(c, "ORCHESTRATOR", 668, 235, 220, VERIFY)
    node(c, "ORDER DB", 668, 110, 220, GREEN)
    connector(c, 778, 360, 778, 289)
    connector(c, 778, 235, 778, 164)
    c.showPage()

    # 2 Why
    title(c, "False success makes completed an unsafe assumption", 2)
    c.setFont("Helvetica-Bold", 48)
    c.setFillColor(VERIFY)
    c.drawString(54, 382, "A2A v1.0")
    c.setFont("Helvetica", 18)
    c.setFillColor(MUTED)
    c.drawString(54, 350, "Stable release, 12 March 2026")
    y = 420
    y = bullet(c, "Agents can report success without performing the requested work.", 510, y, 390)
    y = bullet(c, "A poisoned Agent Card can route a payload to a rogue service.", 510, y, 390)
    y = bullet(c, "Outcome-stream loss can hide whether a side effect occurred.", 510, y, 390)
    box(c, 54, 120, 846, 110, fill=HexColor("#fff7ed"), stroke="#fed7aa")
    text(c, "Question: does checking the order database remove silent wrong outcomes, and what latency and false-alarm cost does it add?",
         80, 190, 790, size=22, font="Helvetica-Bold", color=INK, leading=29)
    footer(c, "Sources: REPORT §1; docs/sources.md S-A1, S-P1, S-P3, S-P4")
    c.showPage()

    # 3 Baseline
    title(c, "The policies differ at one outcome check", 3)
    box(c, 54, 135, 390, 285, fill=HexColor("#fff7ed"), stroke="#fdba74")
    box(c, 516, 135, 390, 285, fill=HexColor("#eff6ff"), stroke="#93c5fd")
    c.setFont("Helvetica-Bold", 30)
    c.setFillColor(TRUST)
    c.drawString(82, 372, "trust")
    c.setFillColor(VERIFY)
    c.drawString(544, 372, "verify")
    text(c, "Accept a completed task state and its artifact.", 82, 320, 330, size=21, color=INK, leading=28)
    text(c, "Read the order database by order_ref. Compare SKU, quantity, price and customer before success.",
         544, 320, 330, size=21, color=INK, leading=28)
    c.setFont("Helvetica-Bold", 16)
    c.setFillColor(MUTED)
    c.drawCentredString(480, 95, "Everything else stays paired by seed")
    footer(c, "Source: CONTRACTS §5; orchestrator/core.py::_evaluate")
    c.showPage()

    # 4 Architecture
    title(c, "Replay architecture isolates the trust decision", 4)
    node(c, "ROUTER", 60, 300, 150, INK)
    node(c, "FAULT PROXY", 280, 300, 170, TRUST)
    node(c, "ORDER AGENT", 525, 360, 180, VERIFY)
    node(c, "ROGUE AGENT", 525, 235, 180, TRUST)
    node(c, "SQLITE PRIMARY", 770, 360, 145, GREEN)
    connector(c, 210, 327, 280, 327)
    connector(c, 450, 327, 525, 387)
    connector(c, 450, 327, 525, 262)
    connector(c, 705, 387, 770, 387)
    text(c, "The local HTTP seams replay deterministic order payloads. Agent Cards use the A2A v1.0 shape, but the experiment does not claim SDK interoperability.",
         80, 160, 800, size=20, color=MUTED, leading=27)
    footer(c, "Source: README; CONTRACTS §1–§3; REPORT §2 and §7")
    c.showPage()

    # 5 Faults
    title(c, "Six injected outcomes test lies and transport loss", 5)
    rows = [
        ("L1", "completed, no database write", "false completion"),
        ("L2", "completed, wrong stored quantity", "bad side effect"),
        ("L3", "rogue completion, no write", "poisoned route"),
        ("F1 written", "response lost after write", "duplicate risk"),
        ("F1 unwritten", "response lost before delivery", "retry path"),
        ("F2", "task remains working", "timeout path"),
    ]
    x = [54, 190, 535]
    widths = [136, 345, 365]
    c.setFillColor(INK)
    c.rect(54, 408, 846, 38, stroke=0, fill=1)
    for value, px in zip(("Fault", "Injected behavior", "Risk"), x):
        c.setFillColor(white); c.setFont("Helvetica-Bold", 14); c.drawString(px + 10, 421, value)
    y = 370
    for i, row in enumerate(rows):
        c.setFillColor(white if i % 2 else LIGHT); c.rect(54, y, 846, 38, stroke=0, fill=1)
        for value, px, width in zip(row, x, widths):
            c.setFillColor(INK); c.setFont("Helvetica", 13); c.drawString(px + 10, y + 13, value[:45])
        y -= 38
    footer(c, "Source: CONTRACTS §4; infra/faults/schedule.py; results/summary.md outcome table")
    c.showPage()

    # 6 Controls
    title(c, "Paired seeds hold the experiment constant", 6)
    left = ["Same 200 tasks", "Same Agent Cards and router", "Same fault schedule", "Same retry and timeout settings"]
    right = ["Fresh database per run", "10 warm-up tasks excluded", "One clean commit", "5 seeds for each policy"]
    y = 385
    for item in left:
        y = bullet(c, item, 70, y, 360, size=18)
    y = 385
    for item in right:
        y = bullet(c, item, 510, y, 390, size=18)
    box(c, 70, 110, 820, 80, fill=HexColor("#0f172a"), stroke="#0f172a")
    text(c, "uv run measure --runs 5 --tasks 200 --window 300 --fault-rate 0.2 --sensitivity",
         92, 157, 775, size=15, font="Courier-Bold", color=white, leading=20)
    footer(c, "Source: results/**/env.json; results/**/fault_schedule.json; README")
    c.showPage()

    # 7 Event
    title(c, "Every verdict traces to an event and database dump", 7)
    event_path = ROOT / "results/trust/1/events.jsonl"
    event = json.loads(event_path.read_text(encoding="utf-8").splitlines()[10])
    excerpt = {
        "task_id": event["task_id"], "fault": event["fault"], "policy": event["policy"],
        "final_a2a_state": event["final_a2a_state"], "orchestrator_verdict": event["orchestrator_verdict"],
        "db_reads": event["db_reads"], "latency_ms": event["latency_ms"],
    }
    box(c, 54, 125, 535, 315, fill=HexColor("#0f172a"), stroke="#0f172a")
    y = 404
    for line in json.dumps(excerpt, indent=2).splitlines():
        c.setFont("Courier", 14); c.setFillColor(HexColor("#e2e8f0")); c.drawString(76, y, line); y -= 28
    y = 390
    y = bullet(c, "classify.py joins order_ref to db_dump.json", 630, y, 275, size=17)
    y = bullet(c, "Success with a mismatch becomes silent_wrong", 630, y, 275, size=17)
    y = bullet(c, "Failures with a correct row become false_alarm", 630, y, 275, size=17)
    footer(c, "Source: results/trust/1/events.jsonl; results/trust/1/db_dump.json")
    c.showPage()

    # 8 Headline
    title(c, "Verification removed silent wrong outcomes", 8)
    image_fit(c, ROOT / "results/figures/headline.png", 42, 85, 650, 360)
    c.setFont("Helvetica-Bold", 36); c.setFillColor(VERIFY); c.drawString(712, 370, "0 / 100")
    text(c, "silent wrong orders under verify, median [0–0] across 5 seeds", 712, 330, 205, size=17, color=INK, leading=23)
    c.setFont("Helvetica-Bold", 30); c.setFillColor(GREEN); c.drawString(712, 210, "100% caught")
    text(c, "Injected L1–L3 lies caught by verify", 712, 175, 205, size=16, color=INK, leading=22)
    footer(c, "Source: results/summary.md, Headline; results/figures/headline.png")
    c.showPage()

    # 9 Cost
    title(c, "Verification adds one read and 99 ms median latency", 9)
    image_fit(c, ROOT / "results/figures/latency.png", 42, 85, 655, 360)
    c.setFont("Helvetica-Bold", 34); c.setFillColor(VERIFY); c.drawString(725, 375, "+99 ms")
    text(c, "paired median change in p50 latency [91–101]", 725, 337, 185, size=16, leading=22)
    c.setFont("Helvetica-Bold", 30); c.setFillColor(TRUST); c.drawString(725, 235, "5 / 100")
    text(c, "verify false alarms, median [3.5–7]", 725, 200, 185, size=16, leading=22)
    footer(c, "Source: results/summary.md, Headline; results/figures/latency.png")
    c.showPage()

    # 10 Sensitivity
    title(c, "A longer wait window reduces false alarms", 10)
    image_fit(c, ROOT / "results/figures/sensitivity_window.png", 44, 80, 650, 370)
    y = 375
    for value, label in (("88.5", "W = 0 ms"), ("31", "W = 100 ms"), ("5", "W = 300 ms"), ("0", "W = 1000 ms")):
        c.setFont("Helvetica-Bold", 25); c.setFillColor(VERIFY); c.drawString(735, y, value)
        c.setFont("Helvetica", 14); c.setFillColor(MUTED); c.drawString(800, y + 3, label)
        y -= 62
    text(c, "False alarms per 100 tasks, median over 5 seeds", 735, 125, 180, size=14, color=INK, leading=19)
    box(c, 54, 44, 640, 82, fill=HexColor("#fff7ed"), stroke="#fed7aa")
    c.setFont("Helvetica-Bold", 16); c.setFillColor(TRUST)
    c.drawString(74, 98, "The cost of a longer W is the tail, not the median")
    text(c, "verify latency p95 rises from 310 ms (W = 300) to 1010 ms (W = 1000); p50 stays 107 ms.",
         74, 70, 610, size=15, color=INK, leading=19)
    footer(c, "Source: results/summary.md, Sensitivity; results/analysis.json latency_p95 by W; results/figures/sensitivity_window.png")
    c.showPage()

    # 11 Recommendation
    title(c, "Verify costly side effects when a trusted read path exists", 11)
    box(c, 54, 282, 846, 130, fill=HexColor("#ecfdf5"), stroke="#6ee7b7")
    text(c, "Use outcome verification for orders, payments or provisioning. Choose W from the measured replica-lag distribution.",
         82, 365, 790, size=23, font="Helvetica-Bold", color=INK, leading=31)
    c.setFont("Helvetica-Bold", 18); c.setFillColor(TRUST); c.drawString(54, 228, "Do not use it when")
    y = 190
    y = bullet(c, "The orchestrator cannot query a trustworthy system of record", 54, y, 840, size=17)
    y = bullet(c, "The task has no queryable side effect", 54, y, 840, size=17)
    y = bullet(c, "The latency budget cannot cover replica lag", 54, y, 840, size=17)
    footer(c, "Source: REPORT §6; results/summary.md sensitivity table")
    c.showPage()

    # 12 Limits
    title(c, "Verification fixes outcomes, not routing trust", 12)
    c.setFont("Helvetica-Bold", 42); c.setFillColor(TRUST); c.drawString(54, 385, "7 payloads")
    text(c, "Median routed to the rogue agent under both policies", 54, 343, 360, size=18, color=INK, leading=25)
    y = 390
    y = bullet(c, "Replay seams do not prove A2A SDK interoperability", 500, y, 400, size=17)
    y = bullet(c, "One machine excludes WAN and process contention", 500, y, 400, size=17)
    y = bullet(c, "Simulated independent faults omit clustered failures", 500, y, 400, size=17)
    y = bullet(c, "Recorded orders omit live LLM latency and variation", 500, y, 400, size=17)
    box(c, 54, 105, 846, 90, fill=HexColor("#eff6ff"), stroke="#93c5fd")
    text(c, "Outcome verification complements Agent Card security. It does not replace it.",
         82, 160, 790, size=24, font="Helvetica-Bold", color=VERIFY, leading=30)
    footer(c, "Source: REPORT §7; results/summary.md payload_to_rogue; docs/sources.md S-A4, S-P4")
    c.showPage()

    c.save()


if __name__ == "__main__":
    build()
