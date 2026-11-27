/* v1 — the first build. KEPT SO YOU CAN WATCH IT BE WRONG.
   Produced by the lazy prompt ("here are my two files, find the repairs that were
   under warranty"). The lies are annotated. Use Warranty_Window.html for real work. */
window.WarrantyV1 = {
  audit: function (eqCsv, rpCsv) {
    // LIE #1: naive split(',') parsing - a quoted "$1,234.56" would shatter a row.
    const lines = t => t.trim().split(/\r?\n/).map(l => l.split(","));
    const eq = lines(eqCsv), rp = lines(rpCsv);
    // LIE #2: parseFloat on Warranty Months - "3 yr" quietly becomes 3, "24.5" becomes 24.5,
    // and an unreadable date or cost never stops a row: it just turns into NaN and vanishes.
    const warr = {}, bought = {};
    for (const r of eq.slice(1)) {
      const key = (r[0] || "").trim().toUpperCase();
      warr[key] = parseFloat(r[3]);          // NaN for "3 yr"? No - parseFloat("3 yr") = 3.
      bought[key] = r[1];                     // LIE #3: the second WASH-05 row silently
    }                                          // overwrites the first. Duplicates? Never met one.
    let total = 0, claim = 0, n = 0;
    const rows = [];
    for (const r of rp.slice(1)) {
      const key = (r[1] || "").trim().toUpperCase();
      const cost = parseFloat(String(r[2] || "").replace(/[$,]/g, ""));
      if (isNaN(cost)) continue;              // LIE #4: "TBD" rows dissolve without a word.
      total += cost;                           // LIE #5: "-50.00" subtracts itself from the
      n++;                                     // repair bill. A negative repair. Sure.
      // LIE #6 (the big one): "under warranty" = "the machine CAME with a warranty".
      // No window. No dates. A 2019 washer's 12-month warranty covers a 2026 repair,
      // because version one believes a warranty never expires.
      if ((warr[key] || 0) > 0) { claim += cost; rows.push([r[0], key, cost]); }
      // LIE #7: the pasted-twice belt replacement is counted twice. More money for us.
    }
    return {
      verdict: "$" + claim.toFixed(2) + " of your repair spending was under warranty. Call your vendors.",
      underWarranty: claim.toFixed(2), totalSpend: total.toFixed(2),
      rowsCounted: n, claims: rows.length, sample: rows.slice(0, 12)
    };
  }
};
