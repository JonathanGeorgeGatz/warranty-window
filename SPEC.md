# The Warranty Window — SPEC (the law)

A single-file, offline HTML tool for any business that owns equipment. It takes the two
lists every shop already has — what was bought (with its warranty) and what has been
repaired (and what that cost) — and makes every repair bill prove it fell OUTSIDE the
maker's warranty window before it counts as money honestly spent. It names the repairs
paid out of pocket while coverage was still live, the machines whose windows are about to
close, the repairs on equipment nobody ever listed, and it refuses what it cannot read,
line by line.

## 1. Inputs

Two CSV files, each with a header row; columns matched case-insensitively after trimming;
extra columns ignored; rows processed in file order. A leading UTF-8 BOM is ignored.
Line numbers in output are LOGICAL row numbers (the header is line 1, the first data row
line 2); no fixture or export this tool handles embeds newlines inside quoted fields.

- **Equipment** (what was bought): `Asset`, `Purchased`, `Cost`, `Warranty Months`,
  `Vendor` (optional column; empty when absent).
- **Repairs** (what was fixed): `Date`, `Asset`, `Cost`, `Description` (optional),
  `Paid To` (optional).

Required columns: Equipment `Asset`, `Purchased`, `Cost`, `Warranty Months`; Repairs
`Date`, `Asset`, `Cost`.

## 2. Row validation (refusals)

Money is held as INTEGER CENTS. Dates are strict: `YYYY-MM-DD` means zero-padded 4-2-2
(`2026-1-5` is `bad date`); `M/D/YYYY` allows 1–2 digit month and day with a 4-digit
year. Dates must be real calendar dates (leap rules apply).

A row is REFUSED, with its file, line number and a canonical reason, on the first failing
check in this order.

Equipment rows:
1. `bad date` — Purchased does not parse as above.
2. `blank asset` — Asset empty after trimming.
3. `bad cost` — Cost does not parse: strip `$`, `,` and whitespace; plain decimal with at
   most 2 decimal places; negative refused; zero is allowed.
4. `bad warranty` — Warranty Months, after trimming, is not a plain base-10 integer
   (digits only, leading zeros allowed; `0` is allowed and means no warranty; `2 yr`,
   `24.5`, `-6`, empty are all refused with this reason).
5. `duplicate asset` — the row's asset key (§3) equals an earlier KEPT equipment row's key.

Repair rows:
1. `bad date` — Date does not parse.
2. `blank asset` — Asset empty after trimming.
3. `bad cost` — Cost does not parse (same parse as above); negative refused.
4. `zero cost` — parses to exactly 0 cents.

## 3. Asset key

Trim, collapse internal whitespace runs to one space, uppercase. `wash-04 ` and
`Wash-04` are the same asset.

## 4. Duplicates (repairs)

In file order: a repair row whose (asset key, date, cents, trimmed Description) all equal
an earlier kept, not-already-held repair row's is HELD as a duplicate (each earlier row
explains at most one held row). Held rows are excluded from all repair math; they are
listed with both line numbers. Equipment rows are never held (a repeated asset is refused
by §2).

## 5. The ledger clock

Ledger end = the latest date that parses as a real calendar date across both files' data
rows, whether or not the row is later refused on another check or held as a duplicate.

## 6. The warranty window

Per kept equipment row with Warranty Months `m > 0`: the window starts on the purchase
date and ends on the purchase date plus `m` CALENDAR months, with the day-of-month
clamped to the target month's length (2025-01-31 + 1 month = 2025-02-28; 2024-01-31 + 1
month = 2024-02-29; 2024-02-29 + 12 months = 2025-02-28). The window INCLUDES its end
day. A row with `m = 0` has no window.

## 7. Repair classification

Each kept repair row gets exactly one primary status, decided in this order:
1. `orphan` — its asset key matches no kept equipment row.
2. `before purchase` — its date is earlier than its asset's purchase date.
3. `covered` — its asset has a window and purchase date ≤ repair date ≤ window end.
4. `out of warranty` — everything else (including assets with `m = 0`).

**Claim-floor dial** — $0, $50, or $100 (0 / 5000 / 10000 cents); DEFAULT $50: a
`covered` repair whose cents are ≥ the floor is RECOVERABLE; a covered repair under the
floor is listed as covered with an under-floor mark but not counted in recoverable money.

**Re-repair dial (the guarantee window)** — 0 (off), 30, 60, or 90 days; DEFAULT 90:
a kept repair row (any primary status) is additionally FLAGGED as a re-repair when the
dial is > 0 and the gap to its PREDECESSOR is within the dial (0 ≤ gap ≤ dial days).
The predecessor of a row R is chosen among the OTHER kept repair rows on the same asset
whose date is before R's date, or equal to R's date with a smaller line number —
regardless of where they sit in the file. Among those candidates the predecessor is the
one with the latest date, ties broken by the largest line number; the gap is R's date −
the predecessor's date in days. A row with no candidates (the asset's first repair by
that ordering) is never flagged.

**Expiring-soon dial (the horizon)** — 30, 60, or 90 days; DEFAULT 60: a kept asset with
a window whose end is on or after ledger end and within `horizon` days of it
(0 ≤ window end − ledger end ≤ horizon) is EXPIRING, reported with its window end and
days left (window end − ledger end).

## 8. Totals and the banner

In cents:
- `repairSpendCents` — Σ cents of all kept repair rows (orphans and before-purchase
  included: the business paid them).
- `coveredCents` — Σ cents of covered rows (under-floor included).
- `recoverableCents` — Σ cents of covered rows at or above the floor.
- `underFloorCents` — coveredCents − recoverableCents.
- `orphanCents`, `beforePurchaseCents` — Σ cents of those lists.
- `recoverablePct` = recoverable / repairSpend × 100, rounded half-up to one decimal,
  computed INTEGER-EXACT as
  `floor((recoverable × 2000 + repairSpend) / (2 × repairSpend)) / 10`;
  0 when repairSpend = 0.

**Banner: when recoverable cents exceed 10.0% of repair spend (integer-exact:
`recoverable × 10 > repairSpend`), the page prints STOP PAYING FOR COVERED REPAIRS.**

## 9. Self-audit (trust pass)

ALL must hold, or the page prints **DO NOT TRUST THIS AUDIT** and withholds every finding
(refusals stay visible). Withheld output shape: `assets`, `covered`, `orphans`,
`beforePurchase`, `reRepairs`, `expiring`, `duplicates` emptied to `[]`, `totals` null,
`banner` false, `withheld: true`; `rows`, `refusals`, `selfAudit`, `ledgerEnd` stay.
1. Refused rows ≤ 10% of all data rows (both files combined).
2. Money conservation, recomputed from the lists: covered + orphan + before-purchase +
   out-of-warranty cents = repairSpendCents, and recoverable + under-floor = covered.
3. Coverage recount: every kept repair re-classified in REVERSE file order with windows
   recomputed from scratch; every status and every total must come out identical.
4. Every held duplicate's explaining row exists, is distinct, used at most once.

## 10. Output

Pure function:
`audit(equipmentCsv, repairsCsv, {floorCents, horizonDays, guardDays})` →

```
{
  rows: {total, kept, refused, held},   // total = all data rows in both files;
                                        // kept = total - refused - held
  refusals: [{file: "equipment"|"repairs", line, reason}],
  assets: [{key, line, purchased, costCents, warrantyMonths, vendor, windowEnd|null,
            daysLeft|null, repairs, repairCents, coveredCents, recoverableCents}],
            // daysLeft = window end − ledger end in days, null when no window or the
            // window ended before ledger end; repairs = kept repair-row count
  covered: [{line, key, date, cents, desc, paidTo, windowEnd, underFloor, reRepair}],
  orphans: [{line, key, date, cents, desc}],
  beforePurchase: [{line, key, date, cents, purchased}],
  reRepairs: [{line, key, date, cents, prevLine, prevDate, gapDays}],
  expiring: [{key, windowEnd, daysLeft}],
  duplicates: [{key, heldLine, matchedLine, date, cents}],
  totals: {repairSpendCents, coveredCents, recoverableCents, underFloorCents,
           orphanCents, beforePurchaseCents, coveredCount, recoverableCount,
           recoverablePct},
  banner: true|false,
  selfAudit: {pass, checks: [{name, pass}]},
  ledgerEnd: "YYYY-MM-DD"
}
```

`covered[].reRepair` is true when that row also carries the §7 re-repair flag.
`coveredCount` counts all covered rows; `recoverableCount` only those at/above the floor.

Sorting: refusals by (file: equipment first, then repairs; line); assets by
recoverableCents desc, then coveredCents desc, then repairCents desc, then key; covered
by cents desc, then line; orphans and beforePurchase by key, then line; reRepairs by
date, then line; expiring by daysLeft asc, then key; duplicates by key, then heldLine.
Dates in output as `YYYY-MM-DD`. Self-audit check names, exactly: `refusal rate <= 10%`,
`money conservation`, `coverage recount`, `duplicate explainers`.

Errors: `{"error": "empty file: <which>"}` for an empty/whitespace-only input
("equipment" or "repairs"), `{"error": "missing required column: <Name> (<which>)"}` for
the first missing column, checking Equipment's (Asset, Purchased, Cost, Warranty Months)
then Repairs' (Date, Asset, Cost).

## 11. No network, no accounts

One HTML file, fully offline; the test suite runs it with the network blocked.
