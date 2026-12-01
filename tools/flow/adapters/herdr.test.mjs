import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHerdrRunner } from './herdr.mjs';
import { workerArgv } from './worker.mjs';

const worker = { name: 'w-1', folder: '/tmp/a b', prompt: '/start-issue 12 "x"' };

/**
 * @param {string} terminalId
 * @param {boolean} [failLabel]
 */
function fake(terminalId, failLabel = false) {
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
      if (failLabel && command[0] === 'hc') throw new Error('hc failed');
      return command[0] === 'herdr-app' ? JSON.stringify({ space: 'space-9', tab: 'tab-1', terminal: 'term-1' }) : '';
    },
  };
  return { runner: createHerdrRunner(exec, 'room.label', terminalId), reads, writes };
}

describe('createHerdrRunner', () => {
  afterEach(() => vi.restoreAllMocks());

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
      ['hc', 'label', 'term-1', 'revive.auto=off'],
    ]);
  });

  it('opens the tab with the resume argv when a session id is given', () => {
    const { runner, writes } = fake('t-1');
    runner.start({ ...worker, resume: 's-1' });
    expect(writes[0]?.at(-1)).toBe(JSON.stringify(workerArgv(worker.name, worker.prompt, 's-1')));
  });

  it('warns and does not throw when the label call fails', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { runner } = fake('t-1', true);
    expect(() => runner.start(worker)).not.toThrow();
    expect(error).toHaveBeenCalledWith('warning: revive.auto not set on term-1');
  });

  it('warns and does not throw when tab.new prints no terminal', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const runner = createHerdrRunner({ read: () => JSON.stringify({ labels: { 'room.label': 's' } }), write: () => '' }, 'room.label', 't-1');
    expect(() => runner.start(worker)).not.toThrow();
    expect(error).toHaveBeenCalledWith('warning: revive.auto not set, tab.new printed no terminal');
  });

  it('throws the error that tab.new replies and labels nothing', () => {
    /** @type {string[][]} */
    const writes = [];
    const exec = {
      read: () => JSON.stringify({ labels: { 'room.label': 's' } }),
      write: (/** @type {string[]} */ command) => {
        writes.push(command);
        return JSON.stringify({ error: { code: 'space_not_found', message: 'no space s' } });
      },
    };
    const runner = createHerdrRunner(exec, 'room.label', 't-1');
    expect(() => runner.start(worker)).toThrow('herdr runner: tab.new failed: {"code":"space_not_found","message":"no space s"}');
    expect(writes.map((command) => command[0])).toEqual(['herdr-app']);
  });

  it('warns and does not throw when tab.new replies an object without error and terminal', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const runner = createHerdrRunner(
      { read: () => JSON.stringify({ labels: { 'room.label': 's' } }), write: () => '{"tab":"tab-1"}' },
      'room.label',
      't-1',
    );
    expect(() => runner.start(worker)).not.toThrow();
    expect(error).toHaveBeenCalledWith('warning: revive.auto not set, tab.new printed no terminal');
  });

  it('turns Revive off for a terminal on demand', () => {
    const { runner, writes } = fake('t-1');
    runner.disableRevive('t1');
    expect(writes).toEqual([['hc', 'label', 't1', 'revive.auto=off']]);
  });

  it('throws on start without a terminal id', () => {
    const writes = /** @type {string[][]} */ ([]);
    const exec = {
      read: () => '',
      write: (/** @type {string[]} */ command) => {
        writes.push(command);
        return '';
      },
    };
    const runner = createHerdrRunner(exec, 'room.label', undefined);
    expect(() => runner.start(worker)).toThrow('herdr runner: HC_TERMINAL_ID is not set');
    expect(writes).toEqual([]);
  });

  it('does not throw on creation without a terminal id', () => {
    expect(() => createHerdrRunner({ read: () => '', write: () => '' }, 'room.label', undefined)).not.toThrow();
  });

  it('throws when the terminal has no space label', () => {
    const runner = createHerdrRunner({ read: () => JSON.stringify({ labels: {} }), write: () => '' }, 'room.label', 't-1');
    expect(() => runner.start(worker)).toThrow(/room\.label/);
  });
});
