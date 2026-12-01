import { describe, expect, it } from 'vitest';
import { createHerdrRunner } from './herdr.mjs';

const worker = { name: 'w-1', folder: '/tmp/a b', prompt: '/start-issue 12 "x"' };

/** @param {string} terminalId */
function fake(terminalId) {
  /** @type {string[][]} */
  const reads = [];
  /** @type {string[][]} */
  const writes = [];
  const exec = {
    read: (/** @type {string[]} */ command) => {
      reads.push(command);
      return JSON.stringify({ labels: { 'room.label': 'space-9' } });
    },
    write: (/** @type {string[]} */ command) => {
      writes.push(command);
    },
  };
  return { runner: createHerdrRunner(exec, 'room.label', terminalId), reads, writes };
}

describe('createHerdrRunner', () => {
  it('opens a tab in the space of the terminal with the worker argv as one JSON element each', () => {
    const { runner, reads, writes } = fake('t-1');
    runner.start(worker);
    expect(reads).toEqual([['hc', 'get', 't-1', '--json']]);
    expect(writes).toEqual([
      [
        'herdr-app',
        'do',
        'tab.new',
        '--space',
        'space-9',
        '--name',
        'w-1',
        '--folder',
        '/tmp/a b',
        '--focus',
        'false',
        '--argv',
        JSON.stringify(['claude', '-n', 'w-1', '--remote-control', 'w-1', '/start-issue 12 "x"']),
      ],
    ]);
  });

  it('throws on start without a terminal id', () => {
    const writes = /** @type {string[][]} */ ([]);
    const runner = createHerdrRunner({ read: () => '', write: (command) => void writes.push(command) }, 'room.label', undefined);
    expect(() => runner.start(worker)).toThrow('herdr runner: HC_TERMINAL_ID is not set');
    expect(writes).toEqual([]);
  });

  it('does not throw on creation without a terminal id', () => {
    expect(() => createHerdrRunner({ read: () => '', write: () => undefined }, 'room.label', undefined)).not.toThrow();
  });

  it('throws when the terminal has no space label', () => {
    const runner = createHerdrRunner({ read: () => JSON.stringify({ labels: {} }), write: () => undefined }, 'room.label', 't-1');
    expect(() => runner.start(worker)).toThrow(/room\.label/);
  });
});
