#!/usr/bin/env python3
"""The Warranty Window -- rival auditing engine, written blind from SPEC.md.

Usage:
    python3 checker.py <equipment.csv> <repairs.csv> [floorCents] [horizonDays] [guardDays]

Defaults: floorCents=5000, horizonDays=60, guardDays=90.
Prints exactly one JSON document (the SPEC section 10 output object, or an
error object) to stdout. Python 3 stdlib only.
"""

import csv
import io
import json
import re
import sys
from datetime import date as Date, timedelta

ISO_DATE_RE = re.compile(r'^(\d{4})-(\d{2})-(\d{2})$')
US_DATE_RE = re.compile(r'^(\d{1,2})/(\d{1,2})/(\d{4})$')
COST_RE = re.compile(r'^(\d+)(?:\.(\d{1,2}))?$')
WARRANTY_RE = re.compile(r'^\d+$')


# ---------------------------------------------------------------- primitives

def parse_date(raw):
    """Strict date parse per SPEC section 2. Returns datetime.date or None."""
    s = raw.strip()
    m = ISO_DATE_RE.match(s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    else:
        m = US_DATE_RE.match(s)
        if not m:
            return None
        mo, d, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        return Date(y, mo, d)
    except ValueError:
        return None


def parse_cents(raw):
    """Cost parse per SPEC section 2. Returns integer cents or None.

    Strip '$', ',' and whitespace; plain non-negative decimal with at most
    2 decimal places. Negative (or anything else) fails the match.
    """
    s = re.sub(r'[\s$,]', '', raw)
    m = COST_RE.match(s)
    if not m:
        return None
    cents = int(m.group(1)) * 100
    frac = m.group(2)
    if frac is not None:
        cents += int(frac) * (10 if len(frac) == 1 else 1)
    return cents


def asset_key(raw):
    """SPEC section 3: trim, collapse internal whitespace runs, uppercase."""
    return re.sub(r'\s+', ' ', raw.strip()).upper()


def add_months(d, months):
    """SPEC section 6: add calendar months, day clamped to target month."""
    t = d.month - 1 + months
    y = d.year + t // 12
    mo = t % 12 + 1
    if y > 9999:          # beyond datetime.date range; saturate
        return Date(9999, 12, 31)
    if mo == 12:
        last = 31
    else:
        last = (Date(y, mo + 1, 1) - timedelta(days=1)).day
    return Date(y, mo, min(d.day, last))


def iso(d):
    return d.isoformat() if d is not None else None


# ---------------------------------------------------------------- CSV layer

def _is_blank_record(rec):
    """A physically blank line (no fields, or a single all-whitespace field)."""
    return len(rec) == 0 or (len(rec) == 1 and rec[0].strip() == '')


def load_csv(text):
    """Return (header_map, data_rows).

    header_map: trimmed-lowercased column name -> index (first occurrence).
    data_rows: list of (line_number, record); blank records skipped but still
    numbered. Line numbers are LOGICAL row numbers per SPEC section 1: the
    header is line 1 and the first data row is line 2.
    """
    rdr = csv.reader(io.StringIO(text, newline=''))
    header_map = {}
    data = []
    for line, rec in enumerate(rdr, start=1):
        if line == 1:
            for i, cell in enumerate(rec):
                k = cell.strip().lower()
                if k not in header_map:
                    header_map[k] = i
        elif not _is_blank_record(rec):
            data.append((line, rec))
    return header_map, data


def field(hmap, rec, name):
    """Raw cell for a (lowercased) column name; '' when absent/short row."""
    idx = hmap.get(name)
    if idx is None or idx >= len(rec):
        return ''
    return rec[idx]


# ---------------------------------------------------------------- the audit

def audit(equipment_csv, repairs_csv, floor_cents=5000, horizon_days=60,
          guard_days=90):
    # --- SPEC section 1: a leading UTF-8 BOM is ignored
    if equipment_csv.startswith('﻿'):
        equipment_csv = equipment_csv[1:]
    if repairs_csv.startswith('﻿'):
        repairs_csv = repairs_csv[1:]

    # --- errors: empty files, then missing columns (equipment before repairs)
    if equipment_csv.strip() == '':
        return {"error": "empty file: equipment"}
    if repairs_csv.strip() == '':
        return {"error": "empty file: repairs"}

    eq_map, eq_rows = load_csv(equipment_csv)
    rp_map, rp_rows = load_csv(repairs_csv)

    for name in ("Asset", "Purchased", "Cost", "Warranty Months"):
        if name.lower() not in eq_map:
            return {"error": "missing required column: %s (equipment)" % name}
    for name in ("Date", "Asset", "Cost"):
        if name.lower() not in rp_map:
            return {"error": "missing required column: %s (repairs)" % name}

    refusals = []
    ledger_dates = []
    total_rows = 0

    def refuse(which, line, reason):
        refusals.append({"file": which, "line": line, "reason": reason})

    # --- equipment rows (SPEC sections 2, 3)
    equip_kept = []            # in file order
    equip_by_key = {}
    for line, rec in eq_rows:
        total_rows += 1
        d = parse_date(field(eq_map, rec, 'purchased'))
        if d is not None:
            ledger_dates.append(d)          # counts even if refused later
        if d is None:
            refuse("equipment", line, "bad date")
            continue
        asset_raw = field(eq_map, rec, 'asset')
        if asset_raw.strip() == '':
            refuse("equipment", line, "blank asset")
            continue
        cents = parse_cents(field(eq_map, rec, 'cost'))
        if cents is None:
            refuse("equipment", line, "bad cost")
            continue
        wraw = field(eq_map, rec, 'warranty months').strip()
        if not WARRANTY_RE.match(wraw):
            refuse("equipment", line, "bad warranty")
            continue
        months = int(wraw)
        key = asset_key(asset_raw)
        if key in equip_by_key:
            refuse("equipment", line, "duplicate asset")
            continue
        e = {
            "key": key,
            "line": line,
            "purchased": d,
            "costCents": cents,
            "warrantyMonths": months,
            "vendor": field(eq_map, rec, 'vendor').strip(),
            "windowEnd": add_months(d, months) if months > 0 else None,
        }
        equip_kept.append(e)
        equip_by_key[key] = e

    # --- repair rows (SPEC sections 2, 4)
    kept_repairs = []          # in file order
    held = []
    for line, rec in rp_rows:
        total_rows += 1
        d = parse_date(field(rp_map, rec, 'date'))
        if d is not None:
            ledger_dates.append(d)          # counts even if refused/held later
        if d is None:
            refuse("repairs", line, "bad date")
            continue
        asset_raw = field(rp_map, rec, 'asset')
        if asset_raw.strip() == '':
            refuse("repairs", line, "blank asset")
            continue
        cents = parse_cents(field(rp_map, rec, 'cost'))
        if cents is None:
            refuse("repairs", line, "bad cost")
            continue
        if cents == 0:
            refuse("repairs", line, "zero cost")
            continue
        key = asset_key(asset_raw)
        desc = field(rp_map, rec, 'description').strip()
        paid_to = field(rp_map, rec, 'paid to').strip()
        sig = (key, d, cents, desc)
        explainer = None
        for prev_row in kept_repairs:       # earlier kept, not already used
            if prev_row["_sig"] == sig and not prev_row["_explained"]:
                explainer = prev_row
                break
        if explainer is not None:
            explainer["_explained"] = True
            held.append({
                "key": key,
                "heldLine": line,
                "matchedLine": explainer["line"],
                "date": d,
                "cents": cents,
            })
            continue
        kept_repairs.append({
            "line": line,
            "key": key,
            "date": d,
            "cents": cents,
            "desc": desc,
            "paidTo": paid_to,
            "_sig": sig,
            "_explained": False,
        })

    # --- ledger clock (SPEC section 5)
    ledger_end = max(ledger_dates) if ledger_dates else None

    # --- classification (SPEC section 7), file order
    for r in kept_repairs:
        e = equip_by_key.get(r["key"])
        if e is None:
            r["status"] = "orphan"
        elif r["date"] < e["purchased"]:
            r["status"] = "before purchase"
        elif e["windowEnd"] is not None and r["date"] <= e["windowEnd"]:
            r["status"] = "covered"
        else:
            r["status"] = "out of warranty"

    # --- re-repair flag (SPEC section 7): the predecessor of R is chosen
    # among the OTHER kept repair rows on the same asset whose date is before
    # R's, or equal with a smaller line number -- regardless of file position.
    # Latest date wins; ties broken by largest line number.
    for r in kept_repairs:
        r["reRepair"] = False
        r["prev"] = None
        if guard_days <= 0:
            continue
        best = None
        for p in kept_repairs:
            if p is r or p["key"] != r["key"]:
                continue
            if not (p["date"] < r["date"] or
                    (p["date"] == r["date"] and p["line"] < r["line"])):
                continue
            if best is None or p["date"] > best["date"] or \
                    (p["date"] == best["date"] and p["line"] > best["line"]):
                best = p
        if best is None:
            continue                         # first repair never flagged
        gap = (r["date"] - best["date"]).days
        if 0 <= gap <= guard_days:
            r["reRepair"] = True
            r["prev"] = {"line": best["line"], "date": best["date"],
                         "gap": gap}

    # --- lists
    covered_rows = [r for r in kept_repairs if r["status"] == "covered"]
    orphan_rows = [r for r in kept_repairs if r["status"] == "orphan"]
    before_rows = [r for r in kept_repairs if r["status"] == "before purchase"]
    oow_rows = [r for r in kept_repairs if r["status"] == "out of warranty"]
    rerepair_rows = [r for r in kept_repairs if r["reRepair"]]

    # --- totals (SPEC section 8)
    spend = sum(r["cents"] for r in kept_repairs)
    covered_cents = sum(r["cents"] for r in covered_rows)
    recoverable_cents = sum(r["cents"] for r in covered_rows
                            if r["cents"] >= floor_cents)
    under_floor_cents = covered_cents - recoverable_cents
    orphan_cents = sum(r["cents"] for r in orphan_rows)
    before_cents = sum(r["cents"] for r in before_rows)
    covered_count = len(covered_rows)
    recoverable_count = sum(1 for r in covered_rows
                            if r["cents"] >= floor_cents)
    if spend == 0:
        pct = 0.0
    else:
        pct = ((recoverable_cents * 2000 + spend) // (2 * spend)) / 10
    banner = recoverable_cents * 10 > spend

    # --- per-asset rollup and expiring (SPEC sections 7, 10)
    assets_out = []
    expiring = []
    for e in equip_kept:
        mine = [r for r in kept_repairs if r["key"] == e["key"]]
        a_cov = sum(r["cents"] for r in mine if r["status"] == "covered")
        a_rec = sum(r["cents"] for r in mine
                    if r["status"] == "covered" and r["cents"] >= floor_cents)
        days_left = None
        if e["windowEnd"] is not None and ledger_end is not None:
            diff = (e["windowEnd"] - ledger_end).days
            if diff >= 0:
                days_left = diff
                if diff <= horizon_days:
                    expiring.append({
                        "key": e["key"],
                        "windowEnd": iso(e["windowEnd"]),
                        "daysLeft": diff,
                    })
        assets_out.append({
            "key": e["key"],
            "line": e["line"],
            "purchased": iso(e["purchased"]),
            "costCents": e["costCents"],
            "warrantyMonths": e["warrantyMonths"],
            "vendor": e["vendor"],
            "windowEnd": iso(e["windowEnd"]),
            "daysLeft": days_left,
            "repairs": len(mine),
            "repairCents": sum(r["cents"] for r in mine),
            "coveredCents": a_cov,
            "recoverableCents": a_rec,
        })

    # --- self-audit (SPEC section 9)
    checks = []

    ok1 = len(refusals) * 10 <= total_rows
    checks.append({"name": "refusal rate <= 10%", "pass": ok1})

    ok2 = (
        sum(r["cents"] for r in covered_rows)
        + sum(r["cents"] for r in orphan_rows)
        + sum(r["cents"] for r in before_rows)
        + sum(r["cents"] for r in oow_rows) == spend
        and recoverable_cents + under_floor_cents == covered_cents
    )
    checks.append({"name": "money conservation", "pass": ok2})

    # coverage recount: reverse file order, windows recomputed from scratch
    windows2 = {}
    for e in equip_kept:
        w_end = add_months(e["purchased"], e["warrantyMonths"]) \
            if e["warrantyMonths"] > 0 else None
        windows2[e["key"]] = (e["purchased"], w_end)
    ok3 = True
    t2 = {"spend": 0, "cov": 0, "rec": 0, "under": 0, "orph": 0, "bp": 0,
          "covn": 0, "recn": 0}
    for r in reversed(kept_repairs):
        w = windows2.get(r["key"])
        if w is None:
            st = "orphan"
        elif r["date"] < w[0]:
            st = "before purchase"
        elif w[1] is not None and w[0] <= r["date"] <= w[1]:
            st = "covered"
        else:
            st = "out of warranty"
        if st != r["status"]:
            ok3 = False
        t2["spend"] += r["cents"]
        if st == "covered":
            t2["cov"] += r["cents"]
            t2["covn"] += 1
            if r["cents"] >= floor_cents:
                t2["rec"] += r["cents"]
                t2["recn"] += 1
            else:
                t2["under"] += r["cents"]
        elif st == "orphan":
            t2["orph"] += r["cents"]
        elif st == "before purchase":
            t2["bp"] += r["cents"]
    ok3 = ok3 and (
        t2["spend"] == spend and t2["cov"] == covered_cents
        and t2["rec"] == recoverable_cents
        and t2["under"] == under_floor_cents
        and t2["orph"] == orphan_cents and t2["bp"] == before_cents
        and t2["covn"] == covered_count and t2["recn"] == recoverable_count
    )
    checks.append({"name": "coverage recount", "pass": ok3})

    kept_lines = {r["line"] for r in kept_repairs}
    used_explainers = set()
    ok4 = True
    for h in held:
        ml = h["matchedLine"]
        if ml not in kept_lines or ml == h["heldLine"] \
                or ml in used_explainers:
            ok4 = False
        used_explainers.add(ml)
    checks.append({"name": "duplicate explainers", "pass": ok4})

    audit_pass = ok1 and ok2 and ok3 and ok4

    # --- assemble output (SPEC section 10)
    refusals_sorted = sorted(
        refusals, key=lambda x: (0 if x["file"] == "equipment" else 1,
                                 x["line"]))
    assets_sorted = sorted(
        assets_out, key=lambda a: (-a["recoverableCents"], -a["coveredCents"],
                                   -a["repairCents"], a["key"]))
    covered_out = sorted(
        ({
            "line": r["line"],
            "key": r["key"],
            "date": iso(r["date"]),
            "cents": r["cents"],
            "desc": r["desc"],
            "paidTo": r["paidTo"],
            "windowEnd": iso(equip_by_key[r["key"]]["windowEnd"]),
            "underFloor": r["cents"] < floor_cents,
            "reRepair": r["reRepair"],
        } for r in covered_rows),
        key=lambda x: (-x["cents"], x["line"]))
    orphans_out = sorted(
        ({"line": r["line"], "key": r["key"], "date": iso(r["date"]),
          "cents": r["cents"], "desc": r["desc"]} for r in orphan_rows),
        key=lambda x: (x["key"], x["line"]))
    before_out = sorted(
        ({"line": r["line"], "key": r["key"], "date": iso(r["date"]),
          "cents": r["cents"],
          "purchased": iso(equip_by_key[r["key"]]["purchased"])}
         for r in before_rows),
        key=lambda x: (x["key"], x["line"]))
    rerepairs_out = sorted(
        ({"line": r["line"], "key": r["key"], "date": iso(r["date"]),
          "cents": r["cents"], "prevLine": r["prev"]["line"],
          "prevDate": iso(r["prev"]["date"]),
          "gapDays": r["prev"]["gap"]} for r in rerepair_rows),
        key=lambda x: (x["date"], x["line"]))
    expiring_out = sorted(expiring, key=lambda x: (x["daysLeft"], x["key"]))
    duplicates_out = sorted(
        ({"key": h["key"], "heldLine": h["heldLine"],
          "matchedLine": h["matchedLine"], "date": iso(h["date"]),
          "cents": h["cents"]} for h in held),
        key=lambda x: (x["key"], x["heldLine"]))

    out = {
        "rows": {
            "total": total_rows,
            "kept": total_rows - len(refusals) - len(held),
            "refused": len(refusals),
            "held": len(held),
        },
        "refusals": refusals_sorted,
        "assets": assets_sorted,
        "covered": covered_out,
        "orphans": orphans_out,
        "beforePurchase": before_out,
        "reRepairs": rerepairs_out,
        "expiring": expiring_out,
        "duplicates": duplicates_out,
        "totals": {
            "repairSpendCents": spend,
            "coveredCents": covered_cents,
            "recoverableCents": recoverable_cents,
            "underFloorCents": under_floor_cents,
            "orphanCents": orphan_cents,
            "beforePurchaseCents": before_cents,
            "coveredCount": covered_count,
            "recoverableCount": recoverable_count,
            "recoverablePct": pct,
        },
        "banner": banner,
        "selfAudit": {"pass": audit_pass, "checks": checks},
        "ledgerEnd": iso(ledger_end),
    }

    if not audit_pass:                      # SPEC section 9: withhold findings
        out["assets"] = []
        out["covered"] = []
        out["orphans"] = []
        out["beforePurchase"] = []
        out["reRepairs"] = []
        out["expiring"] = []
        out["duplicates"] = []
        out["totals"] = None
        out["banner"] = False
        withheld = {}
        for k, v in out.items():            # keep key order, insert withheld
            withheld[k] = v
            if k == "banner":
                withheld["withheld"] = True
        out = withheld

    return out


# ---------------------------------------------------------------- CLI

def main(argv):
    if len(argv) < 3:
        print(json.dumps({"error": "usage: checker.py <equipment.csv> "
                                   "<repairs.csv> [floorCents] [horizonDays] "
                                   "[guardDays]"}))
        return 2
    eq_path, rp_path = argv[1], argv[2]
    floor_cents = int(argv[3]) if len(argv) > 3 else 5000
    horizon_days = int(argv[4]) if len(argv) > 4 else 60
    guard_days = int(argv[5]) if len(argv) > 5 else 90
    with open(eq_path, 'r', encoding='utf-8-sig', newline='') as f:
        eq_text = f.read()
    with open(rp_path, 'r', encoding='utf-8-sig', newline='') as f:
        rp_text = f.read()
    result = audit(eq_text, rp_text, floor_cents, horizon_days, guard_days)
    print(json.dumps(result))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
