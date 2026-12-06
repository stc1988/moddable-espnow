"""Regenerate charts: uv run --with matplotlib python plot.py"""
from pathlib import Path
import json
import os

os.environ.setdefault("MPLCONFIGDIR", "/tmp/espnow-cdr-matplotlib")
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

root = Path(__file__).resolve().parent
summaries = [e for e in json.loads((root / "results.json").read_text())["events"] if e["event"] == "summary"]
cases = ["integer6", "float6", "integer48"]
labels = ["6 integers\n16 B", "1 integer + 5 float32\n28 B", "48 integers\n100 B"]
x = np.arange(3)
width = 0.34
colors = ["#94a3b8", "#0f766e"]
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 11, "axes.titleweight": "bold", "svg.fonttype": "none"})

def rows(direction):
    return [next(e for e in summaries if e["case"] == case and e["direction"] == direction) for case in cases]

def style(ax):
    ax.set_axisbelow(True)
    ax.grid(axis="y", color="#e2e8f0")
    for side in ["top", "right", "left"]:
        ax.spines[side].set_visible(False)
    ax.spines["bottom"].set_color("#cbd5e1")
    ax.tick_params(axis="both", length=0, pad=8)
    ax.set_xticks(x, labels)

fig, axes = plt.subplots(1, 2, figsize=(12, 5.3))
for ax, direction in zip(axes, ["encode", "decode"]):
    data = rows(direction)
    js = [e["js_us"] / 1000 for e in data]
    native = [e["microcdr_us"] / 1000 for e in data]
    for positions, values, color, label in [(x - width / 2, js, colors[0], "JavaScript"), (x + width / 2, native, colors[1], "Micro CDR native")]:
        bars = ax.bar(positions, values, width, color=color, label=label)
        ax.bar_label(bars, labels=[f"{v:.2f}" for v in values], padding=5, fontsize=10)
    ax.set_title(direction.capitalize(), pad=15)
    ax.set_ylabel("Time per whole payload (ms) — lower is better")
    ax.set_ylim(0, max(js + native) * 1.22)
    style(ax)
fig.suptitle("CDR on CoreS3: JavaScript vs native", fontsize=18, fontweight="bold", y=0.98)
fig.text(0.5, 0.895, "ESP32-S3, 240 MHz · debug + debugger · median of 5 rounds · 2026-12-06", ha="center", color="#475569", fontsize=10)
handles, legend_labels = axes[0].get_legend_handles_labels()
fig.legend(handles, legend_labels, loc="lower center", ncol=2, frameon=False, bbox_to_anchor=(0.5, 0.005))
fig.subplots_adjust(left=0.075, right=0.98, bottom=0.22, top=0.80, wspace=0.30)
for extension in ["svg", "png"]:
    fig.savefig(root / f"processing-time.{extension}", dpi=180, facecolor="white")
plt.close(fig)

fig, ax = plt.subplots(figsize=(9, 5.1))
for direction, offset, color in [("encode", -width / 2, "#0f766e"), ("decode", width / 2, "#2563eb")]:
    values = [e["speedup"] for e in rows(direction)]
    bars = ax.bar(x + offset, values, width, color=color, label=direction.capitalize())
    ax.bar_label(bars, labels=[f"{v:.2f}×" for v in values], padding=5)
style(ax)
ax.axhline(1, linestyle="--", color="#64748b", linewidth=1)
ax.set_ylim(0, 8)
ax.set_ylabel("JavaScript time / native time — higher is better")
ax.set_title("Native CDR speedup on CoreS3", fontsize=18, pad=38)
fig.text(0.5, 0.865, "Same payload bytes · debug + debugger · median of 5 rounds", ha="center", fontsize=10, color="#475569")
ax.legend(frameon=False, loc="upper left")
fig.subplots_adjust(left=0.10, right=0.97, bottom=0.18, top=0.80)
for extension in ["svg", "png"]:
    fig.savefig(root / f"speedup.{extension}", dpi=180, facecolor="white")
plt.close(fig)
print("Generated processing-time.svg/png and speedup.svg/png")

# Keep generated SVGs free of trailing whitespace for git diff checks.
for svg in [root / "processing-time.svg", root / "speedup.svg"]:
    svg.write_text("\n".join(line.rstrip() for line in svg.read_text().splitlines()) + "\n")
