"""
Preprocess the specimen time series TSV into JSON files for the dashboard.
Outputs:
  data/stage_stats.json   - aggregated stage durations by group dimensions
  data/tat_raw.json       - sampled per-accession TAT for box plots
  data/defects.json       - cancellation/defect counts by type and location
  data/meta.json          - filter options (locations, test codes, date range)
"""

import pandas as pd
import numpy as np
import json
import os
from pathlib import Path

# ── Paths ──────────────────────────────────────────────────────────────────
BASE = Path(__file__).parent
DATA_IN  = BASE.parent / "2025_specimen_time_series_events_no_phi.tsv"
DATA_OUT = BASE / "data"
DATA_OUT.mkdir(exist_ok=True)

print("Loading TSV …")
df = pd.read_csv(DATA_IN, sep="\t", low_memory=False,
                 parse_dates=["event_dt"])

print(f"  Rows: {len(df):,}")
print(f"  Columns: {list(df.columns)}")

# ── Step 1: Split order events vs tube_tracker ─────────────────────────────
order_events = [
    "test_ordered_dt", "test_collected_dt", "test_receipt_dt",
    "test_min_resulted_dt", "test_max_resulted_dt",
    "test_min_verified_dt", "test_max_verified_dt",
    "cancellation_dt"
]

orders = df[df["event_source"] == "order"].copy()
tubes  = df[df["event_source"] == "tube_tracker"].copy()

print(f"  Order rows: {len(orders):,}  |  Tube-tracker rows: {len(tubes):,}")

# ── Step 2: Pivot order events → one row per (accession, test_code) ─────────
print("Pivoting order events …")

# Keep the earliest timestamp for each event_type per (accession, test_code)
orders_sorted = orders.sort_values("event_dt")
pivot = orders_sorted.pivot_table(
    index=["accession_id", "test_code", "test_performing_dept",
           "test_performing_location", "event_street"],
    columns="event_type",
    values="event_dt",
    aggfunc="first"
).reset_index()
pivot.columns.name = None

# Ensure all stage columns exist
for col in order_events:
    if col not in pivot.columns:
        pivot[col] = pd.NaT

print(f"  Pivot shape: {pivot.shape}")

# ── Step 3: Compute stage durations (minutes) ──────────────────────────────
def minutes_between(a, b):
    delta = b - a
    mins = delta.dt.total_seconds() / 60
    # Clip negative / unrealistic values (> 14 days = 20160 min)
    return mins.where((mins >= 0) & (mins <= 20160), other=np.nan)

pivot["dur_order_collect"]   = minutes_between(pivot["test_ordered_dt"],  pivot["test_collected_dt"])
pivot["dur_collect_receipt"] = minutes_between(pivot["test_collected_dt"], pivot["test_receipt_dt"])
pivot["dur_receipt_result"]  = minutes_between(pivot["test_receipt_dt"],   pivot["test_max_resulted_dt"])
pivot["dur_result_verify"]   = minutes_between(pivot["test_max_resulted_dt"], pivot["test_max_verified_dt"])
pivot["dur_total_tat"]       = minutes_between(pivot["test_ordered_dt"],   pivot["test_max_verified_dt"])

pivot["is_cancelled"] = pivot["cancellation_dt"].notna()

# Day-of-week and hour from ordered_dt
pivot["dow"] = pivot["test_ordered_dt"].dt.day_name()        # Monday … Sunday
pivot["is_weekend"] = pivot["test_ordered_dt"].dt.dayofweek >= 5
pivot["month"] = pivot["test_ordered_dt"].dt.strftime("%Y-%m")
pivot["hour"]  = pivot["test_ordered_dt"].dt.hour

STAGE_COLS = [
    "dur_order_collect", "dur_collect_receipt",
    "dur_receipt_result", "dur_result_verify", "dur_total_tat"
]

STAGE_LABELS = {
    "dur_order_collect":   "Order → Collect",
    "dur_collect_receipt": "Collect → Receipt",
    "dur_receipt_result":  "Receipt → Result",
    "dur_result_verify":   "Result → Verify",
    "dur_total_tat":       "Total TAT"
}

# ── Step 4: Helper – aggregate stats ──────────────────────────────────────
def agg_stats(sub, label):
    if len(sub) == 0:
        return None
    out = {"label": label, "n": len(sub), "cancelled": int(sub["is_cancelled"].sum())}
    for col in STAGE_COLS:
        vals = sub[col].dropna()
        if len(vals) == 0:
            out[col] = None
            continue
        q1  = float(vals.quantile(0.25))
        q3  = float(vals.quantile(0.75))
        iqr = q3 - q1
        out[col] = {
            "mean":   round(float(vals.mean()), 1),
            "median": round(float(vals.median()), 1),
            "q1":     round(q1, 1),
            "q3":     round(q3, 1),
            "p10":    round(float(vals.quantile(0.10)), 1),
            "p90":    round(float(vals.quantile(0.90)), 1),
            "wLo":    round(float(vals[vals >= q1 - 1.5 * iqr].min()), 1),
            "wHi":    round(float(vals[vals <= q3 + 1.5 * iqr].max()), 1),
            "min":    round(float(vals.min()), 1),
            "max":    round(float(vals.max()), 1),
        }
    return out

# ── Step 5: stage_stats.json ───────────────────────────────────────────────
print("Computing stage_stats.json …")

results = {}

# 5a. By location (event_street)
loc_groups = pivot.groupby("event_street", dropna=True)
results["by_location"] = {}
for loc, grp in loc_groups:
    s = agg_stats(grp, loc)
    if s:
        results["by_location"][loc] = s

# 5b. By test_code (top 20 by count)
top_tests = pivot["test_code"].value_counts().head(20).index.tolist()
results["by_test"] = {}
for tc in top_tests:
    grp = pivot[pivot["test_code"] == tc]
    s = agg_stats(grp, tc)
    if s:
        results["by_test"][tc] = s

# 5c. Weekday vs Weekend
results["by_weekday"] = {
    "Weekday": agg_stats(pivot[~pivot["is_weekend"]], "Weekday"),
    "Weekend": agg_stats(pivot[pivot["is_weekend"]], "Weekend"),
}

# 5d. By month
results["by_month"] = {}
for m, grp in pivot.groupby("month"):
    s = agg_stats(grp, m)
    if s:
        results["by_month"][m] = s

# 5e. Overall
results["overall"] = agg_stats(pivot, "Overall")

# 5f. By hour of day
results["by_hour"] = {}
for h, grp in pivot.groupby("hour"):
    s = agg_stats(grp, str(h))
    if s:
        results["by_hour"][str(h)] = s

with open(DATA_OUT / "stage_stats.json", "w") as f:
    json.dump(results, f, indent=2)
print(f"  → stage_stats.json saved")

# ── Step 6: tat_raw.json (outliers only, for box plot dots) ───────────────
print("Computing tat_raw.json …")

# Export only true outlier points (outside 1.5*IQR) per stage per group.
# Box statistics (q1/q3/median/wLo/wHi) are read from stage_stats.json in the
# browser, so we only need the raw values here for rendering outlier dots.
# Cap outliers at 80 per stage to keep the file small.
def collect_outliers(sub, max_per_stage=80):
    if len(sub) == 0:
        return []
    records = []
    for col in STAGE_COLS:
        vals = sub[col].dropna()
        if len(vals) < 4:
            continue
        q1  = vals.quantile(0.25)
        q3  = vals.quantile(0.75)
        iqr = q3 - q1
        outliers = vals[(vals < q1 - 1.5 * iqr) | (vals > q3 + 1.5 * iqr)]
        if len(outliers) > max_per_stage:
            outliers = outliers.sample(max_per_stage, random_state=42)
        for v in outliers:
            records.append({col: round(float(v), 1)})
    return records

tat_data = {}

# By location
tat_data["by_location"] = {}
for loc, grp in pivot.groupby("event_street", dropna=True):
    tat_data["by_location"][loc] = collect_outliers(grp)

# Weekday vs Weekend
tat_data["by_weekday"] = {
    "Weekday": collect_outliers(pivot[~pivot["is_weekend"]]),
    "Weekend": collect_outliers(pivot[pivot["is_weekend"]]),
}

# Top 10 tests
tat_data["by_test"] = {}
for tc in top_tests[:10]:
    tat_data["by_test"][tc] = collect_outliers(pivot[pivot["test_code"] == tc])

with open(DATA_OUT / "tat_raw.json", "w") as f:
    json.dump(tat_data, f, indent=2)
print(f"  → tat_raw.json saved")

# ── Step 7: defects.json ──────────────────────────────────────────────────
print("Computing defects.json …")

# "Defects" = cancelled orders (we have cancellation_dt)
cancelled = pivot[pivot["is_cancelled"]].copy()

defects = {}

# Count by location
defects["by_location"] = (
    cancelled["event_street"]
    .value_counts()
    .rename_axis("location")
    .reset_index(name="count")
    .to_dict(orient="records")
)

# Count by test_code
defects["by_test"] = (
    cancelled["test_code"]
    .value_counts()
    .head(20)
    .rename_axis("test_code")
    .reset_index(name="count")
    .to_dict(orient="records")
)

# Count by weekday/weekend
defects["by_weekday"] = {
    "Weekday": int((cancelled["is_weekend"] == False).sum()),
    "Weekend": int((cancelled["is_weekend"] == True).sum()),
}

# Cancellations vs completions overall
total = len(pivot)
n_cancelled = int(pivot["is_cancelled"].sum())
defects["summary"] = {
    "total_orders": total,
    "cancelled": n_cancelled,
    "completed": total - n_cancelled,
    "cancel_rate_pct": round(100 * n_cancelled / total, 2)
}

# Stage at which cancellations tend to happen:
# Proxy: at which stage is data missing for cancelled orders
stage_cancel = {}
for col in STAGE_COLS[:-1]:  # exclude total TAT
    n_missing = int(cancelled[col].isna().sum())
    stage_cancel[col] = n_missing
defects["cancel_by_stage"] = stage_cancel

with open(DATA_OUT / "defects.json", "w") as f:
    json.dump(defects, f, indent=2)
print(f"  → defects.json saved")

# ── Step 8: meta.json (filter options) ────────────────────────────────────
print("Computing meta.json …")

locations = sorted(pivot["event_street"].dropna().unique().tolist())
tests_all = pivot["test_code"].value_counts().head(40).index.tolist()
months = sorted(pivot["month"].dropna().unique().tolist())
performing_locs = sorted(pivot["test_performing_location"].dropna().unique().tolist())

meta = {
    "locations": locations,
    "top_tests": tests_all,
    "months": months,
    "performing_locations": performing_locs,
    "stage_labels": STAGE_LABELS,
    "overall_stats": {
        "total_orders": len(pivot),
        "unique_accessions": int(pivot["accession_id"].nunique()),
        "unique_patients": "N/A (de-identified)",
        "date_range": [
            str(pivot["test_ordered_dt"].min()),
            str(pivot["test_ordered_dt"].max())
        ],
        "cancel_rate_pct": round(100 * pivot["is_cancelled"].mean(), 2),
        "median_tat_hours": round(float(pivot["dur_total_tat"].median()) / 60, 1)
            if pivot["dur_total_tat"].notna().any() else None
    }
}

with open(DATA_OUT / "meta.json", "w") as f:
    json.dump(meta, f, indent=2)
print(f"  → meta.json saved")

# ── Done ──────────────────────────────────────────────────────────────────
print("\nAll done! Files written to:", DATA_OUT)
for p in sorted(DATA_OUT.glob("*.json")):
    size_kb = p.stat().st_size / 1024
    print(f"  {p.name:30s}  {size_kb:8.1f} KB")
