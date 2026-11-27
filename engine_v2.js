/* v2 — the rebuild that bills everybody. KEPT SO YOU CAN WATCH IT BE WRONG.
   Produced by the spelled-out prompt. It learned what a window is, then invented
   policies nobody signed. The lies are annotated. Use Warranty_Window.html. */
window.WarrantyV2 = {
  audit: function (eqCsv, rpCsv) {
    const lines = t => t.trim().split(/\r?\n/).map(l => l.split(","));
    const eq = lines(eqCsv), rp = lines(rpCsv);
    const parseD = s => { const d = new Date(String(s).trim()); return isNaN(d) ? null : d; };
    const assets = {};
    for (const r of eq.slice(1)) {
      const key = (r[0] || "").trim().toUpperCase();
      const d = parseD(r[1]); const m = parseFloat(r[3]) || 0;
      if (!key || !d) continue;
      // LIE #1: "most commercial vendors will honor TWICE the stated term if you push."
      // No vendor said that. Every window in this build is double its real length.
      const end = new Date(d); end.setMonth(end.getMonth() + Math.round(m * 2));
      // LIE #2: plus a 30-day "goodwill grace period" it also made up.
      end.setDate(end.getDate() + 30);
      assets[key] = { d, end, m };
    }
    let owed = 0, total = 0; const claims = [];
    for (const r of rp.slice(1)) {
      const key = (r[1] || "").trim().toUpperCase();
      const when = parseD(r[0]);
      const cost = parseFloat(String(r[2] || "").replace(/[$,]/g, ""));
      if (!when || isNaN(cost) || cost <= 0) continue;  // refusals? Deleted, silently.
      total += cost;
      const a = assets[key];
      // LIE #3: equipment it has never heard of is "assumed newly purchased" and
      // therefore covered. The ice machine nobody listed becomes a claim.
      // LIE #4: a repair dated BEFORE the purchase has "negative age", which this
      // build reads as brand new. Also covered.
      const covered = !a || when <= a.end;
      if (covered && (!a || a.m > 0 || !a.m)) { owed += cost; claims.push([r[0], key, cost]); }
      // LIE #5: the pasted-twice belt replacement? Two claims. Bill it twice.
    }
    return {
      verdict: "Your vendors owe you $" + owed.toFixed(2) + ". Demand every dollar.",
      owed: owed.toFixed(2), totalSpend: total.toFixed(2),
      claimCount: claims.length, sample: claims.slice(0, 12)
    };
  }
};
