#!/usr/bin/env python3
"""Validate a native-comparison collector transcript and summarize sampled resources."""
import argparse
import json
import math
from pathlib import Path
import re
import statistics


def analyze(path, marker):
    events, snapshots = [], []
    current, previous_count = {}, None
    last_exit = None
    ansi = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
    for raw in path.read_text().splitlines():
        row = json.loads(raw)
        if row["type"] == "exit":
            last_exit = json.loads(row["text"])
        if row["type"] != "stdout":
            continue
        line = ansi.sub("", row["text"]).replace("(xsdb) ", "")
        if "XS abort:" in line or "# Break:" in line:
            raise ValueError("Abort or debugger break in benchmark transcript")
        if marker + " " in line:
            payload = line.split(marker + " ", 1)[1]
            event, _ = json.JSONDecoder().raw_decode(payload)
            events.append({**event, "host_ms": row["ms"]})
        match = re.fullmatch(r"  (.*?)\s{2,}([\d,]+)(?: / ([\d,]+))? (.*)", line)
        if match:
            name, used, capacity, unit = match.groups()
            current[name] = {"value": int(used.replace(",", "")), "unit": unit}
            if capacity:
                current[name]["capacity"] = int(capacity.replace(",", ""))
        match = re.search(r"\(Captured (\d+) snapshots\)", line)
        if match:
            count = int(match[1])
            if current and count != previous_count:
                snapshots.append({"host_ms": row["ms"], "history_count": count,
                                  "instruments": current})
            current, previous_count = {}, count
    if not last_exit or not last_exit.get("done") or last_exit.get("failure"):
        raise ValueError("Missing successful collector completion")
    code = last_exit.get("code")
    if code != 0:
        # Exit 2 is accepted only with the known post-quit diagnostic and done.
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        quit_index = next((i for i, r in enumerate(rows)
                           if r["type"] == "input" and r["text"] == "quit"), None)
        if code != 2 or quit_index is None or not any(
            r["type"] == "stderr" and "Error opening network: -1" in r["text"]
            for r in rows[quit_index + 1:]
        ):
            raise ValueError("Collector exited unsuccessfully")
    start = next(e for e in events if e["event"] == "start")
    done = next(e for e in events if e["event"] == "done")
    rounds = start["rounds"]
    cases = [e["case"] for e in events if e["event"] == "validated"]
    if not cases or len(cases) != len(set(cases)):
        raise ValueError("Missing or duplicate validated cases")
    summaries = [e for e in events if e["event"] == "summary"]
    measurements = [e for e in events if e["event"] == "result"]
    expected = {(case, direction) for case in cases for direction in ["encode", "decode"]}
    if len(summaries) != len(expected) or {(e["case"], e["direction"]) for e in summaries} != expected:
        raise ValueError("Missing or duplicate summaries")
    for summary in summaries:
        native_key = next(k for k in summary if k.endswith("_us") and k != "js_us")
        native = native_key[:-3]
        for codec in ["js", native]:
            samples = [e for e in measurements if (e["case"], e["direction"], e["codec"])
                       == (summary["case"], summary["direction"], codec)]
            if len(samples) != rounds or {e["round"] for e in samples} != set(range(rounds)):
                raise ValueError("Missing or duplicate rounds")
            for sample in samples:
                if sample["ops"] <= 0 or sample["active_us"] < start["active_us"]:
                    raise ValueError("Invalid measured operation count or active duration")
                if not math.isclose(sample["active_us"] / sample["ops"],
                                    sample["us_per_payload"], rel_tol=1e-9):
                    raise ValueError("Inconsistent per-payload timing")
            median = statistics.median(e["us_per_payload"] for e in samples)
            if not math.isclose(median, summary[codec + "_us"], rel_tol=1e-9):
                raise ValueError("Summary does not match round medians")
        if not math.isclose(summary["js_us"] / summary[native_key],
                            summary["speedup"], rel_tol=1e-9):
            raise ValueError("Incorrect speedup")
    if len(measurements) != len(expected) * 2 * rounds:
        raise ValueError("Unexpected measurements")
    phases = {
        "baseline": [s for s in snapshots if start["host_ms"] + 1000 < s["host_ms"] < start["host_ms"] + 4900],
        "workload": [s for s in snapshots if start["host_ms"] + 6000 < s["host_ms"] < done["host_ms"]],
        "recovery": [s for s in snapshots if s["host_ms"] > done["host_ms"] + 1000],
    }
    resources = {}
    for phase, readings in phases.items():
        metrics = {}
        names = set().union(*(r["instruments"] for r in readings))
        for name in sorted(names):
            values = [r["instruments"][name] for r in readings if name in r["instruments"]]
            metrics[name] = {"min": min(v["value"] for v in values),
                             "max": max(v["value"] for v in values), "unit": values[0]["unit"]}
        resources[phase] = {"samples": len(readings), "metrics": metrics}
    warnings = []
    if any(s["history_count"] >= 300 for s in snapshots):
        warnings.append("History limit reached; resource sampling after saturation is incomplete")
    if any(not readings for readings in phases.values()):
        warnings.append("Some resource phases have no retained observations")
    return {"summaries": summaries, "validated_cases": cases, "rounds": rounds,
            "resources": resources, "warnings": warnings,
            "resource_scope": "Observed samples in a shared VM; not native malloc peaks or leak proof"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("transcript", type=Path)
    parser.add_argument("--marker", required=True, choices=["CDR_BENCH", "MPACK_BENCH"])
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    try:
        result = analyze(args.transcript, args.marker)
    except (ValueError, KeyError, StopIteration) as error:
        parser.exit(1, f"Invalid/incomplete benchmark: {error}\n")
    text = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        args.output.write_text(text)
    else:
        print(text, end="")


if __name__ == "__main__":
    main()
