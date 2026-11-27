/* The Warranty Window — engine (the law). Pure function, no DOM, no network.
   WarrantyWindow.audit(equipmentCsv, repairsCsv, {floorCents, horizonDays, guardDays}) */
(function (root) {
  "use strict";

  // ---------- CSV ----------
  function parseCsv(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const rows = []; let row = [], field = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c !== "\r") field += c;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.length > 1 || (r.length === 1 && r[0].trim() !== ""));
  }

  // ---------- dates ----------
  const MD = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const leap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const mdays = (y, m) => (m === 2 && leap(y)) ? 29 : MD[m - 1];
  function parseDate(s) {
    s = s.trim();
    let y, m, d, mt;
    if ((mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
    else if ((mt = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) { m = +mt[1]; d = +mt[2]; y = +mt[3]; }
    else return null;
    if (m < 1 || m > 12 || d < 1 || d > mdays(y, m)) return null;
    return { y, m, d };
  }
  // days since civil epoch (Howard Hinnant's algorithm)
  function serial(dd) {
    let { y, m, d } = dd;
    y -= m <= 2 ? 1 : 0;
    const era = Math.floor(y / 400);
    const yoe = y - era * 400;
    const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  const iso = dd => `${String(dd.y).padStart(4, "0")}-${String(dd.m).padStart(2, "0")}-${String(dd.d).padStart(2, "0")}`;
  function addMonths(dd, n) {
    let y = dd.y, m = dd.m + n;
    y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
    return { y, m, d: Math.min(dd.d, mdays(y, m)) };
  }

  // ---------- money ----------
  function parseCents(s) {
    s = s.trim().replace(/[$,\s]/g, "");
    if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
    const neg = s[0] === "-"; if (neg) s = s.slice(1);
    const [w, f = ""] = s.split(".");
    const cents = parseInt(w, 10) * 100 + (f.length ? parseInt(f.padEnd(2, "0"), 10) : 0);
    return neg ? -cents : cents;
  }
  const keyOf = s => s.trim().replace(/\s+/g, " ").toUpperCase();

  function headerMap(row) {
    const map = {};
    row.forEach((h, i) => { const k = h.trim().toLowerCase(); if (!(k in map)) map[k] = i; });
    return map;
  }

  function audit(eqCsv, rpCsv, dials) {
    dials = dials || {};
    const floorCents = "floorCents" in dials ? +dials.floorCents : 5000;
    const horizonDays = "horizonDays" in dials ? +dials.horizonDays : 60;
    const guardDays = "guardDays" in dials ? +dials.guardDays : 90;

    if (!eqCsv || !eqCsv.trim()) return { error: "empty file: equipment" };
    if (!rpCsv || !rpCsv.trim()) return { error: "empty file: repairs" };
    const eqRows = parseCsv(eqCsv), rpRows = parseCsv(rpCsv);
    const eqH = headerMap(eqRows[0]), rpH = headerMap(rpRows[0]);
    for (const c of ["Asset", "Purchased", "Cost", "Warranty Months"])
      if (!(c.toLowerCase() in eqH)) return { error: `missing required column: ${c} (equipment)` };
    for (const c of ["Date", "Asset", "Cost"])
      if (!(c.toLowerCase() in rpH)) return { error: `missing required column: ${c} (repairs)` };

    const refusals = [];
    let totalRows = 0, maxSerial = -Infinity, maxIso = null;
    const seeDate = s => { const dd = parseDate(s); if (dd) { const sr = serial(dd); if (sr > maxSerial) { maxSerial = sr; maxIso = iso(dd); } } };

    // equipment
    const assets = new Map(); // key -> asset record
    for (let i = 1; i < eqRows.length; i++) {
      totalRows++;
      const r = eqRows[i], line = i + 1;
      const get = c => (r[eqH[c]] !== undefined ? r[eqH[c]] : "");
      seeDate(get("purchased"));
      const dd = parseDate(get("purchased"));
      if (!dd) { refusals.push({ file: "equipment", line, reason: "bad date" }); continue; }
      const name = get("asset");
      if (!name.trim()) { refusals.push({ file: "equipment", line, reason: "blank asset" }); continue; }
      const cents = parseCents(get("cost"));
      if (cents === null || cents < 0) { refusals.push({ file: "equipment", line, reason: "bad cost" }); continue; }
      const wmRaw = get("warranty months").trim();
      if (!/^\d+$/.test(wmRaw)) { refusals.push({ file: "equipment", line, reason: "bad warranty" }); continue; }
      const wm = parseInt(wmRaw, 10);
      const key = keyOf(name);
      if (assets.has(key)) { refusals.push({ file: "equipment", line, reason: "duplicate asset" }); continue; }
      const windowEnd = wm > 0 ? addMonths(dd, wm) : null;
      assets.set(key, {
        key, line, purchased: dd, pSerial: serial(dd), costCents: cents, warrantyMonths: wm,
        vendor: ("vendor" in eqH ? get("vendor") : "").trim(),
        windowEnd, wSerial: windowEnd ? serial(windowEnd) : null,
        repairs: 0, repairCents: 0, coveredCents: 0, recoverableCents: 0
      });
    }

    // repairs: validate + hold duplicates
    const kept = [];
    const dupKeyMap = new Map();
    const duplicates = [];
    for (let i = 1; i < rpRows.length; i++) {
      totalRows++;
      const r = rpRows[i], line = i + 1;
      const get = c => (r[rpH[c]] !== undefined ? r[rpH[c]] : "");
      seeDate(get("date"));
      const dd = parseDate(get("date"));
      if (!dd) { refusals.push({ file: "repairs", line, reason: "bad date" }); continue; }
      const name = get("asset");
      if (!name.trim()) { refusals.push({ file: "repairs", line, reason: "blank asset" }); continue; }
      const cents = parseCents(get("cost"));
      if (cents === null || cents < 0) { refusals.push({ file: "repairs", line, reason: "bad cost" }); continue; }
      if (cents === 0) { refusals.push({ file: "repairs", line, reason: "zero cost" }); continue; }
      const desc = ("description" in rpH ? get("description") : "").trim();
      const paidTo = ("paid to" in rpH ? get("paid to") : "").trim();
      const key = keyOf(name);
      const sig = key + "\u0000" + iso(dd) + "\u0000" + cents + "\u0000" + desc;
      if (dupKeyMap.has(sig)) {
        const base = dupKeyMap.get(sig);
        duplicates.push({ key, heldLine: line, matchedLine: base.line, date: iso(dd), cents });
        dupKeyMap.delete(sig); // each explainer used at most once
        continue;
      }
      const rec = { line, key, dd, sr: serial(dd), cents, desc, paidTo };
      dupKeyMap.set(sig, rec);
      kept.push(rec);
    }

    const ledgerEnd = maxIso;
    const refused = refusals.length, held = duplicates.length;

    // classify
    function classify(list) {
      const covered = [], orphans = [], beforePurchase = [], out = [];
      for (const e of list) {
        const a = assets.get(e.key);
        if (!a) { orphans.push(e); continue; }
        if (e.sr < a.pSerial) { beforePurchase.push(e); continue; }
        if (a.wSerial !== null && e.sr <= a.wSerial) { covered.push(e); continue; }
        out.push(e);
      }
      return { covered, orphans, beforePurchase, out };
    }
    const C = classify(kept);

    // re-repair flags (kept rows, any status)
    const byAsset = new Map();
    for (const e of kept) { if (!byAsset.has(e.key)) byAsset.set(e.key, []); byAsset.get(e.key).push(e); }
    const reRepairs = [];
    const flagged = new Set();
    if (guardDays > 0) {
      for (const [, list] of byAsset) {
        for (const e of list) {
          let prev = null;
          for (const o of list) {
            if (o === e) continue;
            if (o.sr > e.sr) continue;
            if (o.sr === e.sr && o.line >= e.line) continue;
            if (!prev || o.sr > prev.sr || (o.sr === prev.sr && o.line > prev.line)) prev = o;
          }
          if (prev && e.sr - prev.sr <= guardDays) {
            reRepairs.push({ line: e.line, key: e.key, date: iso(e.dd), cents: e.cents, prevLine: prev.line, prevDate: iso(prev.dd), gapDays: e.sr - prev.sr });
            flagged.add(e);
          }
        }
      }
    }

    // totals
    const sum = list => list.reduce((s, e) => s + e.cents, 0);
    const repairSpendCents = sum(kept);
    const coveredCents = sum(C.covered);
    const recoverable = C.covered.filter(e => e.cents >= floorCents);
    const recoverableCents = sum(recoverable);
    const underFloorCents = coveredCents - recoverableCents;
    const orphanCents = sum(C.orphans), beforePurchaseCents = sum(C.beforePurchase);
    const recoverablePct = repairSpendCents > 0 ? Math.floor((recoverableCents * 2000 + repairSpendCents) / (2 * repairSpendCents)) / 10 : 0;

    // per-asset rollups
    const endSr = ledgerEnd ? serial(parseDate(ledgerEnd)) : null;
    for (const e of kept) {
      const a = assets.get(e.key);
      if (!a) continue;
      a.repairs++; a.repairCents += e.cents;
    }
    for (const e of C.covered) {
      const a = assets.get(e.key);
      a.coveredCents += e.cents;
      if (e.cents >= floorCents) a.recoverableCents += e.cents;
    }
    const expiring = [];
    for (const a of assets.values()) {
      a.daysLeft = (a.wSerial !== null && endSr !== null && a.wSerial >= endSr) ? a.wSerial - endSr : null;
      if (a.daysLeft !== null && a.daysLeft <= horizonDays)
        expiring.push({ key: a.key, windowEnd: iso(a.windowEnd), daysLeft: a.daysLeft });
    }

    // self-audit
    const checks = [];
    const dataRows = totalRows;
    checks.push({ name: "refusal rate <= 10%", pass: refused * 10 <= dataRows });
    const conserve = coveredCents + orphanCents + beforePurchaseCents + sum(C.out) === repairSpendCents
      && recoverableCents + underFloorCents === coveredCents;
    checks.push({ name: "money conservation", pass: conserve });
    // coverage recount in reverse order with windows recomputed
    let recountOk = true;
    {
      const rev = kept.slice().reverse();
      const C2 = classify(rev);
      const tally = L => L.reduce((s, e) => s + e.cents, 0) + "/" + L.length;
      recountOk = tally(C2.covered) === tally(C.covered) && tally(C2.orphans) === tally(C.orphans)
        && tally(C2.beforePurchase) === tally(C.beforePurchase) && tally(C2.out) === tally(C.out);
      const w2 = new Set(C2.covered.map(e => e.line)), w1 = new Set(C.covered.map(e => e.line));
      recountOk = recountOk && w2.size === w1.size && [...w1].every(l => w2.has(l));
    }
    checks.push({ name: "coverage recount", pass: recountOk });
    let dupOk = true;
    {
      const used = new Set();
      for (const d of duplicates) {
        const ex = kept.find(e => e.line === d.matchedLine);
        if (!ex || ex.line === d.heldLine || used.has(d.matchedLine)) { dupOk = false; break; }
        used.add(d.matchedLine);
      }
    }
    checks.push({ name: "duplicate explainers", pass: dupOk });
    const pass = checks.every(c => c.pass);

    // output
    const assetOut = [...assets.values()].map(a => ({
      key: a.key, line: a.line, purchased: iso(a.purchased), costCents: a.costCents,
      warrantyMonths: a.warrantyMonths, vendor: a.vendor,
      windowEnd: a.windowEnd ? iso(a.windowEnd) : null, daysLeft: a.daysLeft,
      repairs: a.repairs, repairCents: a.repairCents, coveredCents: a.coveredCents,
      recoverableCents: a.recoverableCents
    })).sort((x, y) => y.recoverableCents - x.recoverableCents || y.coveredCents - x.coveredCents
      || y.repairCents - x.repairCents || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));

    const coveredOut = C.covered.map(e => {
      const a = assets.get(e.key);
      return { line: e.line, key: e.key, date: iso(e.dd), cents: e.cents, desc: e.desc,
        paidTo: e.paidTo, windowEnd: iso(a.windowEnd), underFloor: e.cents < floorCents,
        reRepair: flagged.has(e) };
    }).sort((x, y) => y.cents - x.cents || x.line - y.line);
    const orphanOut = C.orphans.map(e => ({ line: e.line, key: e.key, date: iso(e.dd), cents: e.cents, desc: e.desc }))
      .sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0) || x.line - y.line);
    const bpOut = C.beforePurchase.map(e => ({ line: e.line, key: e.key, date: iso(e.dd), cents: e.cents, purchased: iso(assets.get(e.key).purchased) }))
      .sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0) || x.line - y.line);
    reRepairs.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0) || x.line - y.line);
    expiring.sort((x, y) => x.daysLeft - y.daysLeft || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
    duplicates.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0) || x.heldLine - y.heldLine);
    refusals.sort((x, y) => (x.file === y.file ? x.line - y.line : x.file === "equipment" ? -1 : 1));

    const base = {
      rows: { total: totalRows, kept: kept.length + assets.size, refused, held },
      refusals,
      assets: assetOut, covered: coveredOut, orphans: orphanOut, beforePurchase: bpOut,
      reRepairs, expiring, duplicates,
      totals: {
        repairSpendCents, coveredCents, recoverableCents, underFloorCents, orphanCents,
        beforePurchaseCents, coveredCount: C.covered.length, recoverableCount: recoverable.length,
        recoverablePct
      },
      banner: recoverableCents * 10 > repairSpendCents,
      selfAudit: { pass, checks },
      ledgerEnd
    };
    if (!pass) {
      return {
        rows: base.rows, refusals: base.refusals,
        assets: [], covered: [], orphans: [], beforePurchase: [], reRepairs: [], expiring: [],
        duplicates: [], totals: null, banner: false,
        selfAudit: base.selfAudit, ledgerEnd: base.ledgerEnd, withheld: true
      };
    }
    return base;
  }

  const api = { audit };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.WarrantyWindow = api;
})(typeof window !== "undefined" ? window : globalThis);
