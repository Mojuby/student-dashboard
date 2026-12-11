const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { suggestPairs, validatePairs } = require('../src/lib/peerPairs');

const L = (id, stackId, score) => ({ id, stackId, name: id, score });
const reviewedBy = (pairs) => new Map(pairs.map((p) => [p.reviewerId, p.partnerId]));

describe('suggestPairs', () => {
  it('pairs the strongest with the weakest inside a stack, each reviewing the other', () => {
    const { pairs, unpaired } = suggestPairs([L('a', 's', 90), L('b', 's', 80), L('c', 's', 30), L('d', 's', 20)]);
    const m = reviewedBy(pairs);
    assert.equal(m.get('a'), 'd'); assert.equal(m.get('d'), 'a'); assert.equal(m.get('b'), 'c'); assert.equal(m.get('c'), 'b');
    assert.deepEqual(unpaired, []);
  });
  it('never pairs across stacks and leaves a lone learner unpaired', () => {
    const { pairs, unpaired } = suggestPairs([L('a', 's1', 50), L('b', 's1', 40), L('c', 's2', 70)]);
    assert.equal(pairs.length, 2); assert.deepEqual(unpaired, ['c']);
    assert.ok(pairs.every((p) => ['a', 'b'].includes(p.reviewerId) && ['a', 'b'].includes(p.partnerId)));
  });
  it('an odd number forms one trio reviewing in a circle: everyone reviews one and is reviewed by one', () => {
    const { pairs } = suggestPairs([L('a', 's', 90), L('b', 's', 70), L('c', 's', 50), L('d', 's', 30), L('e', 's', 10)]);
    assert.equal(pairs.length, 5);
    assert.equal(new Set(pairs.map((p) => p.reviewerId)).size, 5);
    assert.equal(new Set(pairs.map((p) => p.partnerId)).size, 5);
    assert.ok(pairs.every((p) => p.reviewerId !== p.partnerId));
  });
  it('treats learners without scores as average and is deterministic', () => {
    const input = [L('a', 's', NaN), L('b', 's', NaN), L('c', 's', 60), L('d', 's', 10)];
    assert.deepEqual(suggestPairs(input), suggestPairs([...input].reverse()));
  });
});

describe('validatePairs', () => {
  const stack = new Map([['a', 's1'], ['b', 's1'], ['c', 's2']]);
  it('accepts valid pairs', () => assert.equal(validatePairs([{ reviewerId: 'a', partnerId: 'b' }, { reviewerId: 'b', partnerId: 'a' }], stack), null));
  it('rejects self-review, double review, cross-stack and unknown learners', () => {
    assert.match(validatePairs([{ reviewerId: 'a', partnerId: 'a' }], stack), /own document/);
    assert.match(validatePairs([{ reviewerId: 'a', partnerId: 'b' }, { reviewerId: 'a', partnerId: 'b' }], stack), /only one partner/);
    assert.match(validatePairs([{ reviewerId: 'a', partnerId: 'c' }], stack), /same stack/);
    assert.match(validatePairs([{ reviewerId: 'a', partnerId: 'zz' }], stack), /assigned stacks/);
  });
});
