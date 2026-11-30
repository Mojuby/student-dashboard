// Capstone groups are cross-functional and balanced so every group carries a similar load: high and low performers are mixed,
// group sizes differ by at most one, and each stack is spread across the groups.
//
// "Performance" is the learner's total score so far WITHOUT the capstone itself (groups are formed before it is marked).
const performanceOf = (grade) => (grade && grade.totals.total !== null ? Math.round((Number(grade.totals.total) - (grade.capstone ?? 0)) * 10) / 10 : null);

// groups:   [{ id, name, stackId, members: [{ stack, score }] }]   (people already in the group count towards its balance)
// learners: [{ id, name, stack, stackId, score }]                    (qualified and not yet in any group)
// Strongest first, each learner goes to the group that currently has the fewest people; ties go to the group with the lowest
// combined score, then the fewest people from the same stack. A stack-limited group only takes its own stack.
function suggestGroups(groups, learners) {
  const state = groups.map((g) => ({ g, size: g.members.length, sum: g.members.reduce((s, m) => s + (m.score || 0), 0), stacks: g.members.reduce((m, x) => m.set(x.stack, (m.get(x.stack) || 0) + 1), new Map()), add: [] }));
  const unplaced = [];
  const ordered = [...learners].sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.name.localeCompare(b.name));
  for (const l of ordered) {
    const fits = state.filter((s) => !s.g.stackId || s.g.stackId === l.stackId);
    if (!fits.length) { unplaced.push(l); continue; }
    fits.sort((a, b) => a.size - b.size || a.sum - b.sum || (a.stacks.get(l.stack) || 0) - (b.stacks.get(l.stack) || 0));
    const best = fits[0];
    best.add.push(l); best.size++; best.sum += l.score || 0; best.stacks.set(l.stack, (best.stacks.get(l.stack) || 0) + 1);
  }
  return {
    groups: state.map((s) => ({
      id: s.g.id, name: s.g.name, existing: s.g.members.length, add: s.add, size: s.size,
      average: s.size ? Math.round((s.sum / s.size) * 10) / 10 : null, stackMix: Object.fromEntries(s.stacks),
    })),
    unplaced,
  };
}

module.exports = { performanceOf, suggestGroups };
