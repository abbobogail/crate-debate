// Ranking logic with no page code in it, so it can be tested on its own (see tests/).
(function (root) {
  const TIERS = ["loved", "liked", "meh"];
  const BANDS = { loved: [10, 8], liked: [7.9, 5], meh: [4.9, 1] };

  // entries: [{ id, tier }] from best to worst. Returns a Map of id -> score out of 10.
  function scores(entries) {
    const out = new Map();
    for (const t of TIERS) {
      const inTier = entries.filter((e) => e.tier === t);
      const [hi, lo] = BANDS[t];
      inTier.forEach((e, n) => out.set(e.id, Math.round((hi - ((hi - lo) * n) / Math.max(inTier.length, 3)) * 10) / 10));
    }
    return out;
  }

  // Start or continue a ranking.
  //   ids       everything to rank
  //   existing  entries already in this list; they keep their order
  //   carry     { id: tier } known from the person's other lists, so those skip the tier question
  //   known     other lists, each an array of ids from best to worst, used to skip answered match-ups
  function start({ ids, existing = [], carry = {}, known = [] }) {
    const sorted = { loved: [], liked: [], meh: [] }, tiers = {};
    for (const e of existing) { sorted[e.tier].push(e.id); tiers[e.id] = e.tier; }
    const fresh = [...new Set(ids)].filter((id) => !tiers[id]);
    const ask = fresh.filter((id) => !carry[id]);
    for (const id of fresh) if (carry[id]) tiers[id] = carry[id];
    return next({ step: "tier", total: fresh.length, fresh, ask, asked: 0, q: null, tiers, sorted, known, lo: 0, hi: 0, picks: 0 });
  }

  function next(s) {
    if (s.asked < s.ask.length) return { ...s, step: "tier", item: s.ask[s.asked] };
    let q = s.q || TIERS.flatMap((t) => s.fresh.filter((id) => s.tiers[id] === t));
    let sorted = s.sorted;
    while (q.length) {
      const id = q[0], t = s.tiers[id], list = sorted[t];
      const [lo, hi] = bounds(id, list, s.known);
      if (lo < hi) return { ...s, step: "duel", q, sorted, lo, hi, a: id, b: list[(lo + hi) >> 1] };
      sorted = { ...sorted, [t]: [...list.slice(0, lo), id, ...list.slice(lo)] };
      q = q.slice(1);
    }
    return { ...s, step: "done", q, sorted };
  }

  // Where an item could go, given orders the person has already settled elsewhere.
  function bounds(id, list, known) {
    let lo = 0, hi = list.length;
    for (const order of known) {
      const at = order.indexOf(id);
      if (at < 0) continue;
      list.forEach((other, n) => {
        const o = order.indexOf(other);
        if (o < 0) return;
        if (o < at) lo = Math.max(lo, n + 1); else hi = Math.min(hi, n);
      });
    }
    return lo <= hi ? [lo, hi] : [0, list.length]; // old lists disagree, so ask again
  }

  // tier: "loved" | "liked" | "meh", or null to leave the item out.
  function setTier(s, tier) {
    const id = s.ask[s.asked];
    return next({ ...s, asked: s.asked + 1, fresh: tier ? s.fresh : s.fresh.filter((x) => x !== id), tiers: tier ? { ...s.tiers, [id]: tier } : s.tiers });
  }

  // winner: "a" (the new item), "b" (the one already placed) or "tie" (goes right after b).
  function pick(s, winner) {
    const mid = (s.lo + s.hi) >> 1;
    const lo = winner === "a" ? s.lo : mid + 1, hi = winner === "a" ? mid : winner === "tie" ? mid + 1 : s.hi;
    const n = { ...s, picks: s.picks + 1, lo, hi };
    const t = s.tiers[s.a], list = s.sorted[t];
    if (lo < hi) return { ...n, b: list[(lo + hi) >> 1] };
    return next({ ...n, sorted: { ...s.sorted, [t]: [...list.slice(0, lo), s.a, ...list.slice(lo)] }, q: s.q.slice(1) });
  }

  const entries = (s) => TIERS.flatMap((tier) => s.sorted[tier].map((id) => ({ id, tier })));

  function progress(s) {
    if (s.step === "done") return 1;
    const tierPart = s.ask.length ? s.asked / s.ask.length : 1;
    const placed = s.q && s.fresh.length ? 1 - s.q.length / s.fresh.length : 0;
    return s.ask.length ? tierPart * 0.4 + placed * 0.6 : placed;
  }

  // Two people's scores (Maps). Returns null until they share enough.
  function match(a, b) {
    const shared = [...a.keys()].filter((id) => b.has(id));
    const diffs = shared.map((id) => ({ id, a: a.get(id), b: b.get(id), gap: Math.abs(a.get(id) - b.get(id)) })).sort((x, y) => y.gap - x.gap);
    const mean = diffs.reduce((t, d) => t + d.gap, 0) / (diffs.length || 1);
    return { shared: shared.length, percent: shared.length < 3 ? null : Math.round(Math.max(0, 1 - mean / 5) * 100), diffs };
  }

  const api = { TIERS, scores, start, setTier, pick, entries, progress, match };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.Engine = api;
})(typeof window !== "undefined" ? window : globalThis);
