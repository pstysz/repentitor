/** @typedef {{ name?: string, home?: number, turnAt?: string, waitAt?: string }} GroupEntry */
/** @typedef {{ issue: number, group?: string, question?: unknown }} GroupSlot */
/** @typedef {{ issue: number, group: { key: string, name: string } }} ReadyIssue */
/** @typedef {{ issue: number, group: string, tag: 'home' | 'borrow' }} OrderEntry */
/** @typedef {{ issue: number, group: string }} NextEntry */
/** @typedef {{ group: string, reason: 'start' | 'end' }} TurnChange */
/** @typedef {{ state: Record<string, GroupEntry>, slotCount: Map<string, number>, question: Set<string>, first: Map<string, number>, open: Set<string>, names: Map<string, string>, turns: TurnChange[], time: string }} Pick */

/**
 * @param {GroupSlot[]} slots
 * @returns {{ slotCount: Map<string, number>, question: Set<string> }}
 */
function countSlots(slots) {
  const slotCount = new Map();
  const question = new Set();
  for (const slot of slots) {
    if (slot.group === undefined) continue;
    slotCount.set(slot.group, (slotCount.get(slot.group) ?? 0) + 1);
    if (slot.question !== undefined) question.add(slot.group);
  }
  return { slotCount, question };
}

/**
 * @param {ReadyIssue[]} ready
 * @returns {{ first: Map<string, number>, names: Map<string, string> }}
 */
function firstReady(ready) {
  const first = new Map();
  const names = new Map();
  ready.forEach(({ group }, index) => {
    if (first.has(group.key)) return;
    first.set(group.key, index);
    names.set(group.key, group.name);
  });
  return { first, names };
}

/**
 * @param {Pick} pick
 * @param {string} key
 */
function hasTurn(pick, key) {
  return pick.state[key]?.turnAt !== undefined;
}

/**
 * @param {Pick} pick
 * @param {string} a
 * @param {string} b
 */
function byFirst(pick, a, b) {
  const infinity = Number.POSITIVE_INFINITY;
  return (pick.first.get(a) ?? infinity) - (pick.first.get(b) ?? infinity) || (a < b ? -1 : Number(a > b));
}

/**
 * @param {Pick} pick
 * @param {string} key
 */
function endTurn(pick, key) {
  const entry = pick.state[key];
  if (entry === undefined) return;
  delete entry.turnAt;
  delete entry.waitAt;
  pick.turns.push({ group: key, reason: 'end' });
}

/**
 * @param {Pick} pick
 * @param {string[]} keep
 */
function endTurns(pick, keep) {
  for (const [key, entry] of Object.entries(pick.state)) {
    if (entry.turnAt === undefined || pick.first.has(key) || pick.slotCount.has(key) || keep.includes(key)) continue;
    endTurn(pick, key);
  }
}

/**
 * @param {Pick} pick
 * @param {number} activeGroups
 * @param {string[]} keep
 */
function yieldTurns(pick, activeGroups, keep) {
  const holders = Object.keys(pick.state).filter((key) => hasTurn(pick, key));
  const heirs = [...pick.first.keys()].filter((key) => !hasTurn(pick, key) && pick.open.has(key)).length;
  const stuck = holders
    .filter((key) => pick.first.has(key) && !pick.open.has(key) && !pick.slotCount.has(key) && !keep.includes(key))
    .sort((a, b) => byFirst(pick, b, a));
  for (const key of stuck.slice(0, Math.max(0, heirs - (activeGroups - holders.length)))) endTurn(pick, key);
}

/**
 * @param {Pick} pick
 * @param {number} activeGroups
 */
function startTurns(pick, activeGroups) {
  let free = activeGroups - Object.keys(pick.state).filter((key) => hasTurn(pick, key)).length;
  const slotted = [...pick.slotCount.keys()].filter((key) => !hasTurn(pick, key)).sort((a, b) => byFirst(pick, a, b));
  const waiting = [...pick.first.keys()];
  for (const key of [...slotted, ...waiting.filter((group) => pick.open.has(group)), ...waiting.filter((group) => !pick.open.has(group))]) {
    if (free <= 0) return;
    if (hasTurn(pick, key)) continue;
    const name = pick.names.get(key);
    pick.state[key] = { ...(name !== undefined && { name }), ...pick.state[key], turnAt: pick.time, waitAt: pick.time };
    pick.turns.push({ group: key, reason: 'start' });
    free -= 1;
  }
}

/** @param {Pick} pick */
function setWaitStarts(pick) {
  for (const [key, entry] of Object.entries(pick.state)) {
    if (entry.turnAt === undefined) continue;
    if (pick.slotCount.has(key)) delete entry.waitAt;
    else entry.waitAt ??= pick.time;
  }
}

/**
 * @param {Pick} pick
 * @param {ReadyIssue[]} ready
 * @param {Set<number>} skipped
 * @returns {OrderEntry[]}
 */
function allocate(pick, ready, skipped) {
  /** @type {Map<string, number[]>} */
  const available = new Map();
  for (const { issue, group } of ready) {
    if (hasTurn(pick, group.key) && !skipped.has(issue)) available.set(group.key, [...(available.get(group.key) ?? []), issue]);
  }
  /** @type {OrderEntry[]} */
  const order = [];
  const count = new Map(pick.slotCount);
  /**
   * @param {string} key
   * @param {OrderEntry['tag']} tag
   */
  const take = (key, tag) => {
    order.push({ issue: /** @type {number} */ (available.get(key)?.shift()), group: key, tag });
    count.set(key, (count.get(key) ?? 0) + 1);
  };
  /** @param {string} key */
  const waitStart = (key) => Date.parse(pick.state[key]?.waitAt ?? pick.time);
  const homes = [...available.keys()].filter((key) => !pick.slotCount.has(key));
  for (const key of homes.sort((a, b) => waitStart(a) - waitStart(b) || byFirst(pick, a, b))) take(key, 'home');
  for (;;) {
    const [next] = [...available.keys()]
      .filter((key) => (available.get(key) ?? []).length > 0 && !pick.question.has(key))
      .sort((a, b) => (count.get(a) ?? 0) - (count.get(b) ?? 0) || byFirst(pick, a, b));
    if (next === undefined) return order;
    take(next, 'borrow');
  }
}

/**
 * @param {OrderEntry[]} order
 * @param {OrderEntry[]} rest
 * @returns {NextEntry[]}
 */
function nextIssues(order, rest) {
  const keys = [...new Set(order.map((entry) => entry.group))];
  return keys.flatMap((key) => {
    const later = rest.find((entry) => entry.group === key);
    return later ? [{ issue: later.issue, group: key }] : [];
  });
}

/**
 * @param {{ slots: GroupSlot[], groups: Record<string, GroupEntry>, ready: ReadyIssue[], kept: number[], skipped?: number[], keep?: string[], time: string, limit?: number }} input
 * @param {{ activeGroups: number }} config
 * @returns {{ groups: Record<string, GroupEntry>, order: OrderEntry[], next: NextEntry[], waiting: string[], turns: TurnChange[] }}
 */
export function pickGroups({ slots, groups, ready, kept, skipped = [], keep = [], time, limit = Number.POSITIVE_INFINITY }, { activeGroups }) {
  const open = new Set(ready.filter(({ issue }) => !skipped.includes(issue)).map(({ group }) => group.key));
  /** @type {Pick} */
  const pick = { state: structuredClone(groups), ...countSlots(slots), ...firstReady(ready), open, turns: [], time };
  endTurns(pick, keep);
  yieldTurns(pick, activeGroups, keep);
  startTurns(pick, activeGroups);
  setWaitStarts(pick);
  const all = allocate(pick, ready, new Set([...kept, ...slots.map((slot) => slot.issue)]));
  const order = all.slice(0, limit);
  const waiting = [...pick.first.keys()].filter((key) => !hasTurn(pick, key));
  return { groups: pick.state, order, next: nextIssues(order, all.slice(order.length)), waiting, turns: pick.turns };
}
