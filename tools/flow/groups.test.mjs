import { describe, expect, it } from 'vitest';
import { pickGroups } from './groups.mjs';

const time = '2026-12-02T12:00:00+01:00';
const earlier = '2026-12-02T11:00:00+01:00';

/**
 * @param {number} issue
 * @param {string} key
 * @returns {{ issue: number, group: { key: string, name: string } }}
 */
function ready(issue, key) {
  return { issue, group: { key, name: `Group ${key}` } };
}

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function deepFreeze(value) {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** @param {{ issue: number }[]} order */
function issues(order) {
  return order.map((entry) => entry.issue);
}

describe('pickGroups', () => {
  it('ends the turn of a group with no ready issue and no slot record and keeps its name and home', () => {
    const out = pickGroups(
      { slots: [], groups: { a: { name: 'A', home: 2, turnAt: earlier, waitAt: earlier } }, ready: [], kept: [], time },
      { activeGroups: 3 },
    );
    expect(out.groups).toEqual({ a: { name: 'A', home: 2 } });
    expect(out.turns).toEqual([{ group: 'a', reason: 'end' }]);
  });

  it('keeps the turn of a group with a slot record and no ready issue', () => {
    const out = pickGroups({ slots: [{ issue: 5, group: 'a' }], groups: { a: { turnAt: earlier } }, ready: [], kept: [], time }, { activeGroups: 3 });
    expect(out.groups).toEqual({ a: { turnAt: earlier } });
    expect(out.turns).toEqual([]);
  });

  it('keeps a held turn of a kept group and starts none for a kept group without one', () => {
    const groups = { a: { name: 'A', turnAt: earlier, waitAt: earlier } };
    const out = pickGroups({ slots: [], groups, ready: [], kept: [], keep: ['a', 'b'], time }, { activeGroups: 3 });
    expect(out.groups).toEqual(groups);
    expect(out.turns).toEqual([]);
    expect(out.order).toEqual([]);
  });

  it('starts turns up to activeGroups and records the turn start as the wait start', () => {
    const out = pickGroups({ slots: [], groups: {}, ready: [ready(1, 'a'), ready(2, 'b'), ready(3, 'c')], kept: [], time }, { activeGroups: 2 });
    expect(out.groups).toEqual({ a: { name: 'Group a', turnAt: time, waitAt: time }, b: { name: 'Group b', turnAt: time, waitAt: time } });
    expect(out.turns).toEqual([
      { group: 'a', reason: 'start' },
      { group: 'b', reason: 'start' },
    ]);
    expect(out.waiting).toEqual(['c']);
    expect(issues(out.order)).toEqual([1, 2]);
  });

  it('starts turns in the order of the first ready issue', () => {
    const out = pickGroups({ slots: [], groups: {}, ready: [ready(1, 'c'), ready(2, 'a'), ready(3, 'b')], kept: [], time }, { activeGroups: 2 });
    expect(out.turns).toEqual([
      { group: 'c', reason: 'start' },
      { group: 'a', reason: 'start' },
    ]);
    expect(out.waiting).toEqual(['b']);
  });

  it('resets an old wait start when a turn starts', () => {
    const out = pickGroups(
      { slots: [], groups: { a: { name: 'A', home: 1, waitAt: earlier } }, ready: [ready(1, 'a')], kept: [], time },
      { activeGroups: 1 },
    );
    expect(out.groups).toEqual({ a: { name: 'A', home: 1, turnAt: time, waitAt: time } });
  });

  it('breaks a tie of slotted groups without a turn by key', () => {
    const out = pickGroups(
      {
        slots: [
          { issue: 10, group: 'b' },
          { issue: 11, group: 'a' },
        ],
        groups: {},
        ready: [],
        kept: [],
        time,
      },
      { activeGroups: 1 },
    );
    expect(out.groups).toEqual({ a: { turnAt: time } });
  });

  it('leaves a ready issue that holds a slot record out of the order', () => {
    const out = pickGroups(
      { slots: [{ issue: 1, group: 'a' }], groups: { a: { turnAt: earlier } }, ready: [ready(1, 'a'), ready(2, 'a')], kept: [], time },
      { activeGroups: 3 },
    );
    expect(out.order).toEqual([{ issue: 2, group: 'a', tag: 'borrow' }]);
  });

  it('lists waiting groups in the order of their first ready issue', () => {
    const out = pickGroups(
      {
        slots: [{ issue: 9, group: 'x' }],
        groups: { x: { turnAt: earlier } },
        ready: [ready(1, 'c'), ready(2, 'a'), ready(3, 'c'), ready(4, 'b')],
        kept: [],
        time,
      },
      { activeGroups: 1 },
    );
    expect(out.waiting).toEqual(['c', 'a', 'b']);
    expect(out.order).toEqual([]);
  });

  it('gives a free turn to a group with a slot record before a waiting group', () => {
    const out = pickGroups(
      { slots: [{ issue: 9, group: 'b' }], groups: {}, ready: [ready(1, 'a'), ready(2, 'b')], kept: [], time },
      { activeGroups: 1 },
    );
    expect(out.groups).toEqual({ b: { name: 'Group b', turnAt: time } });
    expect(out.turns).toEqual([{ group: 'b', reason: 'start' }]);
    expect(out.waiting).toEqual(['a']);
    expect(out.order).toEqual([{ issue: 2, group: 'b', tag: 'borrow' }]);
  });

  it('clears the wait start of a turn group with a slot record', () => {
    const out = pickGroups(
      { slots: [{ issue: 9, group: 'a' }], groups: { a: { turnAt: earlier, waitAt: earlier } }, ready: [ready(1, 'a')], kept: [], time },
      { activeGroups: 3 },
    );
    expect(out.groups).toEqual({ a: { turnAt: earlier } });
  });

  it('orders home slots by wait start, then by the first ready issue', () => {
    const out = pickGroups(
      {
        slots: [],
        groups: {
          a: { turnAt: earlier, waitAt: '2026-12-02T11:00:00+01:00' },
          b: { turnAt: earlier, waitAt: '2026-12-02T11:30:00+01:00' },
          c: { turnAt: earlier, waitAt: '2026-12-02T10:30:00Z' },
        },
        ready: [ready(1, 'c'), ready(2, 'b'), ready(3, 'a')],
        kept: [],
        time,
      },
      { activeGroups: 3 },
    );
    expect(issues(out.order)).toEqual([3, 1, 2]);
  });

  it('breaks a wait start tie by the first ready issue', () => {
    const out = pickGroups(
      {
        slots: [],
        groups: { a: { turnAt: earlier, waitAt: earlier }, b: { turnAt: earlier, waitAt: earlier } },
        ready: [ready(1, 'b'), ready(2, 'a')],
        kept: [],
        time,
      },
      { activeGroups: 3 },
    );
    expect(issues(out.order)).toEqual([1, 2]);
  });

  it('gives each turn group its home slot before any borrow', () => {
    const out = pickGroups(
      { slots: [], groups: {}, ready: [ready(1, 'a'), ready(2, 'a'), ready(3, 'b'), ready(4, 'a')], kept: [], time },
      { activeGroups: 3 },
    );
    expect(out.order).toEqual([
      { issue: 1, group: 'a', tag: 'home' },
      { issue: 3, group: 'b', tag: 'home' },
      { issue: 2, group: 'a', tag: 'borrow' },
      { issue: 4, group: 'a', tag: 'borrow' },
    ]);
  });

  it('lends a further slot to the turn group with the fewest slot records', () => {
    const out = pickGroups(
      {
        slots: [
          { issue: 10, group: 'a' },
          { issue: 11, group: 'a' },
          { issue: 12, group: 'b' },
        ],
        groups: { a: { turnAt: earlier }, b: { turnAt: earlier } },
        ready: [ready(1, 'a'), ready(2, 'a'), ready(3, 'b'), ready(4, 'b')],
        kept: [],
        time,
      },
      { activeGroups: 3 },
    );
    expect(issues(out.order)).toEqual([3, 1, 4, 2]);
  });

  it('lends nothing to a group with a stored question', () => {
    const out = pickGroups(
      {
        slots: [
          { issue: 10, group: 'a', question: 'Which one?' },
          { issue: 11, group: 'b' },
          { issue: 12, group: 'b' },
        ],
        groups: { a: { turnAt: earlier }, b: { turnAt: earlier } },
        ready: [ready(1, 'a'), ready(2, 'b')],
        kept: [],
        time,
      },
      { activeGroups: 3 },
    );
    expect(out.order).toEqual([{ issue: 2, group: 'b', tag: 'borrow' }]);
  });

  it('keeps the turn and wait start of a kept issue and lets other groups borrow', () => {
    const input = {
      slots: [{ issue: 10, group: 'b' }],
      groups: { a: { turnAt: earlier, waitAt: earlier }, b: { turnAt: earlier } },
      ready: [ready(1, 'a'), ready(2, 'b'), ready(3, 'b')],
      time,
    };
    const fresh = pickGroups({ ...input, kept: [] }, { activeGroups: 3 });
    const kept = pickGroups({ ...input, kept: [1] }, { activeGroups: 3 });
    expect(kept.groups).toEqual(fresh.groups);
    expect(kept.groups.a).toEqual({ turnAt: earlier, waitAt: earlier });
    expect(kept.turns).toEqual(fresh.turns);
    expect(kept.waiting).toEqual(fresh.waiting);
    expect(issues(kept.order)).toEqual([2, 3]);
  });

  it('hands the turn of a skipped-only group without a slot record to a waiting group with an unskipped issue', () => {
    const input = {
      slots: [{ issue: 10, group: 'b' }],
      groups: { a: { turnAt: earlier, waitAt: earlier }, b: { turnAt: earlier } },
      ready: [ready(1, 'a'), ready(2, 'c')],
      kept: [],
      time,
    };
    const out = pickGroups({ ...input, skipped: [1] }, { activeGroups: 2 });
    expect(out.groups.a).toEqual({});
    expect(out.groups.c).toEqual({ name: 'Group c', turnAt: time, waitAt: time });
    expect(out.turns).toEqual([
      { group: 'a', reason: 'end' },
      { group: 'c', reason: 'start' },
    ]);
    expect(out.waiting).toEqual(['a']);
    expect(issues(out.order)).toEqual([2]);
  });

  it('keeps the turn of a skipped-only group while no waiting group has an unskipped issue', () => {
    const groups = { a: { turnAt: earlier, waitAt: earlier } };
    const out = pickGroups({ slots: [], groups, ready: [ready(1, 'a'), ready(2, 'c')], kept: [], skipped: [1, 2], time }, { activeGroups: 1 });
    expect(out.groups).toEqual(groups);
    expect(out.turns).toEqual([]);
  });

  it('keeps the turn of a skipped-only group that holds a slot record', () => {
    const groups = { a: { turnAt: earlier } };
    const out = pickGroups(
      { slots: [{ issue: 9, group: 'a' }], groups, ready: [ready(1, 'a'), ready(2, 'c')], kept: [], skipped: [1], time },
      { activeGroups: 1 },
    );
    expect(out.groups).toEqual(groups);
    expect(out.waiting).toEqual(['c']);
  });

  it('keeps the turn of a skipped-only kept group while a waiting group has an unskipped issue', () => {
    const groups = { a: { turnAt: earlier, waitAt: earlier } };
    const out = pickGroups(
      { slots: [], groups, ready: [ready(1, 'a'), ready(2, 'c')], kept: [], keep: ['a'], skipped: [1], time },
      { activeGroups: 1 },
    );
    expect(out.groups).toEqual(groups);
    expect(out.turns).toEqual([]);
  });

  it('takes the next issue of a group as its home when the first is kept', () => {
    const out = pickGroups(
      {
        slots: [{ issue: 10, group: 'b' }],
        groups: { a: { turnAt: earlier, waitAt: earlier }, b: { turnAt: earlier } },
        ready: [ready(1, 'a'), ready(2, 'b'), ready(3, 'a')],
        kept: [1],
        time,
      },
      { activeGroups: 3 },
    );
    expect(issues(out.order)).toEqual([3, 2]);
  });

  it('counts a slot record without a group for no group', () => {
    const out = pickGroups(
      { slots: [{ issue: 10 }], groups: { a: { turnAt: earlier, waitAt: earlier } }, ready: [], kept: [], time },
      { activeGroups: 3 },
    );
    expect(out.groups).toEqual({ a: {} });
    expect(out.turns).toEqual([{ group: 'a', reason: 'end' }]);
  });

  it('gives a home slot to a group whose only slot record has no group', () => {
    const out = pickGroups(
      { slots: [{ issue: 10 }], groups: { a: { turnAt: earlier, waitAt: earlier } }, ready: [ready(1, 'a')], kept: [], time },
      { activeGroups: 3 },
    );
    expect(out.groups).toEqual({ a: { turnAt: earlier, waitAt: earlier } });
    expect(out.order).toEqual([{ issue: 1, group: 'a', tag: 'home' }]);
  });

  it('gives the same order for its own output state', () => {
    const input = {
      slots: [{ issue: 10, group: 'b' }],
      groups: { b: { turnAt: earlier } },
      ready: [ready(1, 'a'), ready(2, 'b'), ready(3, 'c'), ready(4, 'a')],
      kept: [],
      time,
    };
    const first = pickGroups(input, { activeGroups: 2 });
    const second = pickGroups({ ...input, groups: first.groups, time: '2026-12-02T12:05:00+01:00' }, { activeGroups: 2 });
    expect(second.order).toEqual(first.order);
    expect(second.groups).toEqual(first.groups);
    expect(second.turns).toEqual([]);
  });

  it('leaves its input unchanged', () => {
    const input = deepFreeze({
      slots: [{ issue: 10, group: 'b' }],
      groups: { a: { turnAt: earlier }, b: { turnAt: earlier, waitAt: earlier } },
      ready: [ready(2, 'b'), ready(3, 'c')],
      kept: [2],
      time,
    });
    expect(() => pickGroups(input, { activeGroups: 3 })).not.toThrow();
  });

  describe('limit', () => {
    const input = {
      slots: [],
      groups: {},
      ready: [ready(1, 'a'), ready(2, 'a'), ready(3, 'b'), ready(4, 'a'), ready(5, 'c')],
      kept: [],
      time,
    };

    it('cuts the order at the limit and returns the next issue of each group in it', () => {
      const out = pickGroups({ ...input, limit: 3 }, { activeGroups: 3 });
      expect(out.order).toEqual([
        { issue: 1, group: 'a', tag: 'home' },
        { issue: 3, group: 'b', tag: 'home' },
        { issue: 5, group: 'c', tag: 'home' },
      ]);
      expect(out.next).toEqual([{ issue: 2, group: 'a' }]);
    });

    it('returns no next issue for a group with no further available issue', () => {
      const out = pickGroups({ ...input, limit: 4 }, { activeGroups: 3 });
      expect(issues(out.order)).toEqual([1, 3, 5, 2]);
      expect(out.next).toEqual([{ issue: 4, group: 'a' }]);
    });

    it('returns no next issue for a group cut out of the order', () => {
      const out = pickGroups({ ...input, limit: 1 }, { activeGroups: 3 });
      expect(out.next).toEqual([{ issue: 2, group: 'a' }]);
    });

    it('returns the whole order and no next issue without a limit', () => {
      const out = pickGroups(input, { activeGroups: 3 });
      expect(issues(out.order)).toEqual([1, 3, 5, 2, 4]);
      expect(out.next).toEqual([]);
    });
  });
});

/** @param {number} seed */
function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const keys = ['g0', 'g1', 'g2', 'g3', 'g4', 'g5'];
const times = ['2026-12-02T10:00:00+01:00', '2026-12-02T09:30:00Z', '2026-12-02T11:00:00+01:00', '2026-12-02T10:00:00Z'];

/**
 * @param {() => number} random
 * @param {number} slotCap
 */
function randomCase(random, slotCap) {
  /** @param {number} n */
  const int = (n) => Math.floor(random() * n);
  /** @template T @param {T[]} list @returns {T} */
  const pick = (list) => /** @type {T} */ (list[int(list.length)]);
  const activeGroups = 1 + int(slotCap);
  const slots = Array.from({ length: int(slotCap + 1) }, (_, index) => ({
    issue: random() < 0.3 ? 1 + 2 * index : 100 + index,
    ...(random() < 0.8 && { group: pick(keys) }),
    ...(random() < 0.2 && { question: 'Which one?' }),
  }));
  /** @type {Record<string, { name?: string, home?: number, turnAt?: string, waitAt?: string }>} */
  const groups = {};
  let turnGroups = 0;
  for (const key of keys) {
    if (random() < 0.4) continue;
    const withTurn = turnGroups < activeGroups && random() < 0.6;
    if (withTurn) turnGroups += 1;
    groups[key] = {
      ...(random() < 0.5 && { name: `Group ${key}` }),
      ...(random() < 0.5 && { home: 1 + int(slotCap) }),
      ...(withTurn && { turnAt: pick(times) }),
      ...(withTurn && random() < 0.7 && { waitAt: pick(times) }),
    };
  }
  const ready = Array.from({ length: int(10) }, (_, index) => {
    const key = pick(keys);
    return { issue: 1 + index, group: { key, name: `Group ${key}` } };
  });
  const kept = ready.filter(() => random() < 0.2).map((entry) => entry.issue);
  return { input: { slots, groups, ready, kept, time }, slotCap, activeGroups };
}

/** @typedef {ReturnType<typeof randomCase>['input']} Input */
/** @typedef {ReturnType<typeof pickGroups>} Output */

/**
 * @param {Input} input
 * @param {Output} out
 * @param {number} slotCap
 */
function checkOrder(input, out, slotCap) {
  const ordered = issues(out.order);
  const slotted = input.slots.map((slot) => slot.issue);
  expect(new Set(ordered).size).toBe(ordered.length);
  expect(ordered.filter((issue) => slotted.includes(issue) || input.kept.includes(issue))).toEqual([]);
  const taken = ordered.slice(0, Math.max(0, slotCap - input.slots.length));
  expect(taken.length + input.slots.length).toBeLessThanOrEqual(slotCap);
  expect(new Set([...taken, ...slotted]).size).toBe(taken.length + slotted.length);
}

/**
 * @param {Input} input
 * @param {Output} out
 * @param {string[]} turnKeys
 */
function checkHomesFirst(input, out, turnKeys) {
  const slotted = input.slots.map((slot) => slot.issue);
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const slot of input.slots) if (slot.group !== undefined) counts.set(slot.group, (counts.get(slot.group) ?? 0) + 1);
  const pendingHomes = new Set(
    input.ready
      .filter((entry) => turnKeys.includes(entry.group.key) && !counts.has(entry.group.key))
      .filter((entry) => !input.kept.includes(entry.issue) && !slotted.includes(entry.issue))
      .map((entry) => entry.group.key),
  );
  for (const entry of out.order) {
    expect(turnKeys).toContain(entry.group);
    if ((counts.get(entry.group) ?? 0) === 0) pendingHomes.delete(entry.group);
    else expect(pendingHomes).toEqual(new Set());
    counts.set(entry.group, (counts.get(entry.group) ?? 0) + 1);
  }
  expect(pendingHomes).toEqual(new Set());
}

/**
 * @param {Input} input
 * @param {Output} out
 */
function checkQuestionGroups(input, out) {
  const questionGroups = input.slots.filter((slot) => slot.question !== undefined && slot.group !== undefined).map((slot) => slot.group);
  expect(out.order.filter((entry) => questionGroups.includes(entry.group))).toEqual([]);
}

/**
 * @param {Input} input
 * @param {Output} out
 */
function checkTags(input, out) {
  const slotted = new Set(input.slots.flatMap((slot) => (slot.group === undefined ? [] : [slot.group])));
  const seen = new Set();
  for (const entry of out.order) {
    expect(entry.tag).toBe(slotted.has(entry.group) || seen.has(entry.group) ? 'borrow' : 'home');
    seen.add(entry.group);
  }
}

/**
 * @param {Output} out
 * @param {Output} cut
 * @param {number} limit
 */
function checkNext(out, cut, limit) {
  expect(cut.order).toEqual(out.order.slice(0, limit));
  const groups = cut.order.map((entry) => entry.group);
  for (const entry of cut.next) {
    expect(groups).toContain(entry.group);
    expect(issues(cut.order)).not.toContain(entry.issue);
    expect(entry.issue).toBe(out.order.slice(limit).find((later) => later.group === entry.group)?.issue);
  }
  expect(new Set(cut.next.map((entry) => entry.group)).size).toBe(cut.next.length);
}

describe('pickGroups properties', () => {
  it.each([3, 5])('holds the group rules in 500 random cases at slotCap %s', (slotCap) => {
    const random = mulberry32(549 + slotCap);
    for (let run = 0; run < 500; run += 1) {
      const { input, activeGroups } = randomCase(random, slotCap);
      const out = pickGroups(input, { activeGroups });
      const turnKeys = Object.keys(out.groups).filter((key) => out.groups[key]?.turnAt !== undefined);
      expect(turnKeys.length).toBeLessThanOrEqual(activeGroups);
      checkOrder(input, out, slotCap);
      checkHomesFirst(input, out, turnKeys);
      checkQuestionGroups(input, out);
      checkTags(input, out);
      const limit = Math.floor(random() * (out.order.length + 1));
      checkNext(out, pickGroups({ ...input, limit }, { activeGroups }), limit);
      const fresh = pickGroups({ ...input, kept: [] }, { activeGroups });
      expect([out.groups, out.turns, out.waiting]).toEqual([fresh.groups, fresh.turns, fresh.waiting]);
    }
  });
});
