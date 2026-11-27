# The three prompts, exactly as sent (Build It With AI — Episode 44)

## Prompt 1 — the opening ask (produces v1.html, kept in this kit)

> Here are two CSV files from my laundromat. equipment.csv lists every machine we own with
> the date we bought it, what it cost, how many months of warranty it came with, and the
> vendor. repairs.csv lists every repair we've paid for: date, machine, cost, what was done,
> who we paid. Build me a single HTML page I can open in a browser that reads both files and
> tells me which of my repair bills were under warranty.

## Prompt 2 — spelling it out (produces v2.html, kept in this kit)

> That's wrong: it decided a warranty never expires. Rebuild it properly. A machine's
> warranty runs from its purchase date for the stated number of months, and only a repair
> dated inside that window could have been claimed. Work out each machine's window, check
> every repair against it, total what I paid out of pocket while covered, flag machines
> whose windows are about to close, and be strict about bad rows instead of guessing.

## Prompt 3 — the law (produces Warranty_Window.html, the shipped tool)

> Still wrong — now it invents coverage nobody promised. Throw it away and build it to this
> exact law, no improvising:
>
> [the full SPEC.md was pasted here — it ships in this kit as SPEC.md]
>
> Money in integer cents, dates by the strict calendar rules, window ends computed by
> calendar months with the day clamped and the end day inclusive, refusals by file and line,
> duplicates held not counted, the claim floor / horizon / re-repair dials, the banner past
> 10%, and the self-audit that withholds every finding when the checks fail. Single offline
> HTML file, no network, stable element ids, and the engine as a pure function the test
> suite can call.
