import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHerdrRunner } from './herdr.mjs';
import { workerArgv } from './worker.mjs';

const worker = { name: 'w-1', folder: '/tmp/a b', prompt: '/begin 12 "x"' };
const group = { key: 'issue:540', name: 'Runner groups and slots' };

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
        JSON.stringify(['claude', '-n', 'w-1', '--settings', '{"remoteControlAtStartup":false}', '/begin 12 "x"']),
      ],
      ['hc', 'label', 'term-1', 'revive.auto=off'],
    ]);
  });

  it('prefixes the tab title with the group name cut to 16 chars and labels the terminal with the group key', () => {
    const { runner, writes } = fake('t-1');
    runner.start({ ...worker, group });
    expect(writes[0]?.slice(5, 7)).toEqual(['--name', 'Runner groups an · w-1']);
    expect(writes.slice(1)).toEqual([
      ['hc', 'label', 'term-1', 'revive.auto=off'],
      ['hc', 'label', 'term-1', 'flow.group=issue:540'],
    ]);
  });

  it('keeps the session name in the tab argv with and without a group', () => {
    const plain = fake('t-1');
    const grouped = fake('t-1');
    plain.runner.start(worker);
    grouped.runner.start({ ...worker, group });
    expect(grouped.writes[0]?.at(-1)).toBe(plain.writes[0]?.at(-1));
    expect(JSON.parse(String(grouped.writes[0]?.at(-1))).slice(0, 3)).toEqual(['claude', '-n', 'w-1']);
  });

  it('warns and still returns the terminal when the group label fails', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { runner } = fake('t-1', true);
    expect(runner.start({ ...worker, group })).toBe('term-1');
    expect(error).toHaveBeenCalledWith('warning: flow.group not set on term-1');
  });

  it('passes start args into the tab argv', () => {
    const { runner, writes } = fake('t-1');
    runner.start({ ...worker, args: ['--autocompact', '150000'] });
    const argv = JSON.parse(String(writes[0]?.at(-1)));
    expect(argv).toContain('--autocompact');
    expect(argv).toContain('150000');
  });

  it('keeps Remote Control in the tab argv when the start asks for it', () => {
    const { runner, writes } = fake('t-1');
    runner.start({ ...worker, remoteControl: true });
    expect(writes[0]?.at(-1)).toBe(JSON.stringify(workerArgv(worker.name, worker.prompt, undefined, [], true)));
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

  it('returns the terminal of the tab.new reply from start', () => {
    expect(fake('t-1').runner.start(worker)).toBe('term-1');
  });

  it('sends text to a terminal', () => {
    const { runner, writes } = fake('t-1');
    runner.send('t1', 'go');
    expect(writes).toEqual([['hc', 'send', 't1', 'go']]);
  });

  it('kills a terminal', () => {
    const { runner, writes } = fake('t-1');
    runner.kill('t1');
    expect(writes).toEqual([['herdr-app', 'do', 'terminal.kill', '--terminal', 't1']]);
  });

  it('reads the foreground pid of a terminal', () => {
    /** @type {string[][]} */
    const reads = [];
    const exec = {
      read: (/** @type {string[]} */ command) => {
        reads.push(command);
        return JSON.stringify({ foreground: { pid: 4242 } });
      },
      write: () => '',
    };
    expect(createHerdrRunner(exec, 'room.label', 't-1').foreground('t1')).toBe(4242);
    expect(reads).toEqual([['hc', 'get', 't1', '--json']]);
  });

  it('returns no foreground pid when the read throws or the field is absent', () => {
    const failing = createHerdrRunner(
      {
        read: () => {
          throw new Error('gone');
        },
        write: () => '',
      },
      'room.label',
      't-1',
    );
    expect(failing.foreground('t1')).toBeUndefined();
    expect(createHerdrRunner({ read: () => '{}', write: () => '' }, 'room.label', 't-1').foreground('t1')).toBeUndefined();
  });

  it('reads its own terminal from the environment', () => {
    const { runner } = fake('t-1');
    expect(runner.self({ HC_TERMINAL_ID: 't9' })).toBe('t9');
    expect(runner.self({})).toBeUndefined();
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

  it('opens a tab with a plain argv and turns Revive off', () => {
    const { runner, writes } = fake('t-1');
    expect(runner.start({ name: 'owner', folder: '/tmp/a b', argv: ['node', 'f.mjs', 'owner', '--watch'] })).toBe('term-1');
    expect(writes).toEqual([
      [
        'herdr-app',
        'do',
        'tab.new',
        '--space',
        'space-9',
        '--name',
        'owner',
        '--folder',
        '/tmp/a b',
        '--focus',
        'false',
        '--argv',
        JSON.stringify(['node', 'f.mjs', 'owner', '--watch']),
      ],
      ['hc', 'label', 'term-1', 'revive.auto=off'],
    ]);
  });

  describe('rename', () => {
    /**
     * @param {Record<string, string>} labels
     * @param {string} [reply]
     */
    function renamer(labels, reply = '{"ok": true}') {
      /** @type {string[][]} */
      const reads = [];
      /** @type {string[][]} */
      const writes = [];
      const exec = {
        read: (/** @type {string[]} */ command) => {
          reads.push(command);
          return JSON.stringify({ labels });
        },
        write: (/** @type {string[]} */ command) => {
          writes.push(command);
          return reply;
        },
      };
      return { runner: createHerdrRunner(exec, 'room.label', 't-9'), reads, writes };
    }

    it('renames the tab of the herdr.tab label of the terminal', () => {
      const { runner, reads, writes } = renamer({ 'herdr.tab': 'tb-1' });
      runner.rename('t-1', 'owner 3');
      expect(reads).toEqual([['hc', 'get', 't-1', '--json']]);
      expect(writes).toEqual([['herdr-app', 'do', 'tab.rename', '--id', 'tb-1', '--name', 'owner 3']]);
    });

    it('throws and writes nothing when the terminal has no herdr.tab label', () => {
      const { runner, writes } = renamer({});
      expect(() => runner.rename('t-1', 'owner 3')).toThrow('herdr runner: terminal t-1 has no label herdr.tab');
      expect(writes).toEqual([]);
    });

    it('throws the error that tab.rename replies', () => {
      const { runner } = renamer({ 'herdr.tab': 'tb-1' }, JSON.stringify({ error: { code: 'tab_not_found' } }));
      expect(() => runner.rename('t-1', 'owner 3')).toThrow('herdr runner: tab.rename failed: {"code":"tab_not_found"}');
    });
  });

  it('throws when the terminal has no space label', () => {
    const runner = createHerdrRunner({ read: () => JSON.stringify({ labels: {} }), write: () => '' }, 'room.label', 't-1');
    expect(() => runner.start(worker)).toThrow(/room\.label/);
  });
});
