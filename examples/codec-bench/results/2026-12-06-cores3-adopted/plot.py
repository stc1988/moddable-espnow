"""Regenerate the adopted-codec figure from results.json.
Run: uv run --with matplotlib python plot.py
"""
from pathlib import Path
import json
import re
import os

os.environ.setdefault("MPLCONFIGDIR", "/tmp/espnow-cdr-matplotlib")
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

root = Path(__file__).resolve().parent
rows = json.loads((root / "results.json").read_text())["summary"]
codecs = ["json", "cbor", "cdr", "messagepack"]
labels = ["JSON", "CBOR", "CDR\n(Micro CDR)", "MessagePack\n(MPack)"]
colors = ["#94a3b8", "#d97706", "#0f766e", "#2563eb"]
cases = [("integer6", "6 integers", 4000), ("float6", "1 integer + 5 float32", 3000), ("integer48", "48 integers (8 records)", 10000)]
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 11, "svg.fonttype": "none"})
fig, axes = plt.subplots(3, 2, figsize=(12, 13))
for i, (case, title, maximum) in enumerate(cases):
    for j, direction in enumerate(["encode", "decode"]):
        ax = axes[i, j]
        values = [next(r for r in rows if r["codec"] == c and r["case"] == case)[direction + "_records_per_s"] for c in codecs]
        bars = ax.bar(np.arange(4), values, color=colors, width=0.62)
        ax.bar_label(bars, labels=[f"{v:,.0f}" for v in values], padding=5, fontsize=11)
        ax.set_xticks(np.arange(4), labels)
        ax.set_ylim(0, maximum)
        ax.set_title(f"{title} — {direction}", fontsize=13, fontweight="bold", pad=16)
        ax.set_ylabel("6-value records / second")
        ax.set_axisbelow(True)
        ax.grid(axis="y", color="#e2e8f0")
        for side in ["top", "right", "left"]:
            ax.spines[side].set_visible(False)
        ax.spines["bottom"].set_color("#cbd5e1")
        ax.tick_params(axis="both", length=0, pad=7)
fig.suptitle("Adopted codecs on CoreS3", fontsize=22, fontweight="bold", y=0.98)
fig.text(0.5, 0.945, "ESP32-S3, 240 MHz · debug + xsdb · higher throughput is better", ha="center", color="#475569", fontsize=11)
fig.text(0.5, 0.925, "CDR: Micro CDR v2.0.2 · MessagePack: MPack v1.1.1 · measurements: Dec 5–6, 2026", ha="center", color="#475569", fontsize=10)
fig.text(0.5, 0.018, "32 inputs/case · 8 records/callback · encode/decode >= 10 s · active time includes GC and adapters; excludes timer waits", ha="center", fontsize=9, color="#475569")
fig.subplots_adjust(left=0.08, right=0.98, top=0.875, bottom=0.07, hspace=0.58, wspace=0.27)
for ext in ["png", "svg"]:
    fig.savefig(root / f"codec-comparison.{ext}", dpi=170, facecolor="white")
plt.close(fig)
svg = root / "codec-comparison.svg"
svg_text = svg.read_text().replace("font-family: 'DejaVu Sans'", "font-family: 'DejaVu Sans', sans-serif")
svg_text = re.sub(r"(<svg\b[^>]*>)", r"\1\n <title>Adopted codec throughput on CoreS3: JSON, CBOR, Micro CDR and MPack</title>", svg_text, count=1)
svg.write_text("\n".join(line.rstrip() for line in svg_text.splitlines()) + "\n")
print("Generated codec-comparison.png/svg")
