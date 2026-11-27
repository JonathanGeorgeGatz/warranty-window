# The Warranty Window — free tool (Build It With AI, Episode 44)

Open `Warranty_Window.html` in any browser. It runs entirely on your computer: no uploads,
no account, no network. Load your equipment list and repair ledger, or press **Try the
sample business** to watch it audit Tumblewick Wash &amp; Fold, the fictional laundromat
every number in the episode comes from.

## Files

- `Warranty_Window.html` — the tool. One file, offline.
- `sample/equipment.csv`, `sample/repairs.csv` — Tumblewick's books (fictional).
- `sample/wrecked_repairs.csv` — the mangled copy that makes the tool refuse the job.
- `v1.html`, `v2.html` — the two wrong builds, kept RUNNABLE with their lies annotated in
  the source, so you can watch them be wrong.
- `SPEC.md` — the law the final build implements.
- `PROMPTS.md` — the three prompts, exactly as sent.
- `checker.py` — the rival implementation, written blind from the spec by a separate
  session; run `python3 checker.py sample/equipment.csv sample/repairs.csv` and compare.
- `engine.js`, `engine_v1.js`, `engine_v2.js` — the engines on their own.

## Your own books

Export two CSVs and rename the columns to match:

- Equipment: `Asset, Purchased, Cost, Warranty Months, Vendor`
- Repairs: `Date, Asset, Cost, Description, Paid To`

Dates as `2026-03-05` or `3/5/2026`. The asset names just have to match between the two
files — the tool is forgiving about case and spacing, strict about everything else.

## The numbers behind the episode

On the frozen sample at the default dials: repair spend $15,546.58 · paid while covered
$1,833.00 = 11.8% → STOP PAYING FOR COVERED REPAIRS · 9 covered repairs (7 at or above
the $50 floor) · windows closing: DRY-07 in 18 days, WASH-11 in 52 · three repeat
breakdowns on DRY-02 · the ice machine nobody listed · one repair dated before its
machine was bought · one duplicate row held · 9 of 120 rows refused by name.

It reads lists, not contracts: whether a covered repair is worth a claim call — and
whether a vendor will honor it — stays your judgment. Not financial or legal advice.
