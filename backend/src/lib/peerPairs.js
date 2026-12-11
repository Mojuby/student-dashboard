// Suggests peer review pairs. Pure function: no database, no randomness, so the same input always gives the same suggestion.
//
// Learners are grouped by stack (a learner only reviews someone in their own stack, so the partner's work is in a field they
// can judge). Within a stack they are ranked by score (unscored learners count as the middle) and the strongest is paired with
// the weakest, the next strongest with the next weakest, and so on, so every pair is balanced. An odd learner out joins the
// middle pair as a trio. Reviews run in a circle (A reviews B, B reviews C, C reviews A), so everyone reviews exactly one
// partner and is reviewed by exactly one partner. A stack with a single learner cannot be paired and is returned in `unpaired`.
function suggestPairs(learners) {
  const byStack = new Map();
  for (const l of learners) byStack.set(l.stackId, [...(byStack.get(l.stackId) || []), l]);
  const pairs = [];
  const unpaired = [];
  for (const list of byStack.values()) {
    if (list.length < 2) { unpaired.push(...list.map((l) => l.id)); continue; }
    const known = list.filter((l) => Number.isFinite(l.score)).map((l) => l.score).sort((a, b) => a - b);
    const mid = known.length ? known[Math.floor(known.length / 2)] : 0;
    const ranked = [...list].sort((a, b) => ((Number.isFinite(b.score) ? b.score : mid) - (Number.isFinite(a.score) ? a.score : mid)) || String(a.name).localeCompare(String(b.name)));
    const groups = [];
    let lo = 0; let hi = ranked.length - 1;
    while (lo < hi) { groups.push([ranked[lo], ranked[hi]]); lo++; hi--; }
    if (lo === hi) groups[Math.floor(groups.length / 2)].push(ranked[lo]); // odd one out joins the middle pair
    for (const g of groups) for (let i = 0; i < g.length; i++) pairs.push({ reviewerId: g[i].id, partnerId: g[(i + 1) % g.length].id });
  }
  return { pairs, unpaired };
}

// Checks a set of pairs. Returns an error string, or null when valid.
function validatePairs(pairs, learnerStack) {
  const seen = new Set();
  for (const p of pairs) {
    if (p.reviewerId === p.partnerId) return 'A learner cannot review their own document.';
    if (seen.has(p.reviewerId)) return 'Each learner can review only one partner.';
    seen.add(p.reviewerId);
    const a = learnerStack.get(p.reviewerId); const b = learnerStack.get(p.partnerId);
    if (!a || !b) return 'Both learners must be in your assigned stacks.';
    if (a !== b) return 'Partners must be in the same stack.';
  }
  return null;
}

module.exports = { suggestPairs, validatePairs };
