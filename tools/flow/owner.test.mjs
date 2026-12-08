import { describe, expect, it } from 'vitest';
import { renderOwner } from './flow.mjs';
import { ownerWatch } from './owner.mjs';

/** @typedef {import('./tick.mjs').OwnerEntry} OwnerEntry */

const CLEAR = '\x1b[2J\x1b[H';
const now = Date.parse('2026-12-08T12:00:00+01:00');
const stop = new Error('stop');

/**
 * @param {number} number
 * @returns {OwnerEntry}
 */
function entry(number) {
  return { kind: 'action', key: `#${number}`, number, since: '2026-12-08T11:00:00+01:00', blocks: 0, action: `do the owner steps: Issue ${number}` };
}

/**
 * @param {OwnerEntry[]} entries
 * @param {string} at
 * @returns {string}
 */
function facts(entries, at) {
  return JSON.stringify({ at, ownerQueue: entries });
}

/**
 * @param {(string | undefined)[]} texts
 * @param {((name: string) => void) | 'none'} [rename]
 * @returns {unknown[][]}
 */
function rounds(texts, rename) {
  /** @type {unknown[][]} */
  const events = [];
  let round = 0;
  expect(() =>
    ownerWatch({
      read: () => texts[round],
      render: (text) => renderOwner(text, now),
      print: (text) => events.push(['print', text]),
      warn: (text) => events.push(['warn', text]),
      ...(rename === 'none' ? {} : { rename: rename ?? ((name) => events.push(['rename', name])) }),
      sleep: (ms) => {
        events.push(['sleep', ms]);
        round += 1;
        if (round === texts.length) throw stop;
      },
      pollMs: 5,
    }),
  ).toThrow(stop);
  return events;
}

describe('ownerWatch', () => {
  const two = facts([entry(11), entry(12)], '2026-12-08T11:59:00.000Z');

  it('prints the clear and the queue lines and renames to the count in the first round', () => {
    expect(rounds([two])).toEqual([
      ['print', `${CLEAR}action #11 1h blocks 0 do the owner steps: Issue 11\naction #12 1h blocks 0 do the owner steps: Issue 12`],
      ['rename', 'owner 2'],
      ['sleep', 5],
    ]);
  });

  it('prints and renames nothing for an unchanged text', () => {
    expect(rounds([two, two]).slice(3)).toEqual([['sleep', 5]]);
  });

  it('reprints a changed text with the same count and does not rename', () => {
    const later = facts([entry(11), entry(12)], '2026-12-08T11:59:20.000Z');
    expect(rounds([two, later]).slice(3)).toEqual([
      ['print', `${CLEAR}action #11 1h blocks 0 do the owner steps: Issue 11\naction #12 1h blocks 0 do the owner steps: Issue 12`],
      ['sleep', 5],
    ]);
  });

  it('reprints owner queue empty and renames to owner 0 when the count drops to 0', () => {
    expect(rounds([two, facts([], '2026-12-08T11:59:20.000Z')]).slice(3)).toEqual([
      ['print', `${CLEAR}owner queue empty`],
      ['rename', 'owner 0'],
      ['sleep', 5],
    ]);
  });

  it('prints owner queue empty for a missing file', () => {
    expect(rounds([undefined])).toEqual([
      ['print', `${CLEAR}owner queue empty`],
      ['rename', 'owner 0'],
      ['sleep', 5],
    ]);
  });

  it('warns once for a repeated rename failure and renames once it succeeds', () => {
    /** @type {unknown[][]} */
    const calls = [];
    const rename = (/** @type {string} */ name) => {
      calls.push(['rename', name]);
      if (calls.length < 3) throw new Error('tab.rename failed');
    };
    const events = rounds([two, two, two, two], rename);
    expect(events.filter(([kind]) => kind === 'warn')).toEqual([['warn', 'warning: owner tab not renamed: tab.rename failed']]);
    expect(calls).toEqual([
      ['rename', 'owner 2'],
      ['rename', 'owner 2'],
      ['rename', 'owner 2'],
    ]);
  });

  it('warns again for a new rename failure message', () => {
    const messages = ['first', 'first', 'second'];
    const rename = () => {
      throw new Error(messages.shift() ?? 'second');
    };
    const events = rounds([two, two, two], rename);
    expect(events.filter(([kind]) => kind === 'warn')).toEqual([
      ['warn', 'warning: owner tab not renamed: first'],
      ['warn', 'warning: owner tab not renamed: second'],
    ]);
  });

  it('prints and sleeps but never renames or warns without a rename', () => {
    expect(rounds([two, facts([], '2026-12-08T11:59:20.000Z')], 'none')).toEqual([
      ['print', `${CLEAR}action #11 1h blocks 0 do the owner steps: Issue 11\naction #12 1h blocks 0 do the owner steps: Issue 12`],
      ['sleep', 5],
      ['print', `${CLEAR}owner queue empty`],
      ['sleep', 5],
    ]);
  });
});
