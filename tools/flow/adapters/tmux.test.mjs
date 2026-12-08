import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTmuxRunner } from './tmux.mjs';
import { workerArgv } from './worker.mjs';

const worker = { name: 'w-1', folder: '/tmp/a b', prompt: '/begin 12 "x"' };

/** @param {string} [output] */
function fake(output = '%7\n') {
  /** @type {string[][]} */
  const reads = [];
  /** @type {string[][]} */
  const writes = [];
  const exec = {
    read: (/** @type {string[]} */ command) => {
      reads.push(command);
      return output;
    },
    write: (/** @type {string[]} */ command) => {
      writes.push(command);
      return output;
    },
  };
  return { runner: createTmuxRunner(exec), reads, writes };
}

describe('createTmuxRunner', () => {
  it('opens a detached window with the worker argv after a double dash', () => {
    const { runner, writes } = fake();
    runner.start(worker);
    expect(writes).toEqual([
      [
        'tmux',
        'new-window',
        '-d',
        '-P',
        '-F',
        '#{pane_id}',
        '-n',
        'w-1',
        '-c',
        '/tmp/a b',
        '--',
        'claude',
        '-n',
        'w-1',
        '--settings',
        '{"remoteControlAtStartup":false}',
        '/begin 12 "x"',
      ],
    ]);
  });

  it('prefixes the window name with the group name cut to 16 chars and keeps the session name', () => {
    const { runner, writes } = fake();
    runner.start({ ...worker, group: { key: 'issue:540', name: 'Runner groups and slots' } });
    expect(writes[0]?.slice(6, 8)).toEqual(['-n', 'Runner groups an · w-1']);
    expect(writes[0]?.slice(11)).toEqual(workerArgv('w-1', worker.prompt));
  });

  it('opens the window with the resume argv and the start args', () => {
    const { runner, writes } = fake();
    runner.start({ ...worker, resume: 's-1' });
    runner.start({ ...worker, args: ['--autocompact', '150000'], remoteControl: true });
    expect(writes[0]?.slice(11)).toEqual(workerArgv('w-1', worker.prompt, 's-1'));
    expect(writes[1]?.slice(11)).toEqual(workerArgv('w-1', worker.prompt, undefined, ['--autocompact', '150000'], true));
  });

  it('opens the window with a plain argv after a double dash', () => {
    const { runner, writes } = fake();
    runner.start({ name: 'owner', folder: '/tmp/a', argv: ['node', 'f.mjs', 'owner', '--watch'] });
    expect(writes).toEqual([
      ['tmux', 'new-window', '-d', '-P', '-F', '#{pane_id}', '-n', 'owner', '-c', '/tmp/a', '--', 'node', 'f.mjs', 'owner', '--watch'],
    ]);
  });

  it('renames the window of a pane', () => {
    const { runner, writes } = fake();
    runner.rename('%7', 'owner 3');
    expect(writes).toEqual([['tmux', 'rename-window', '-t', '%7', 'owner 3']]);
  });

  it('returns the printed pane id from start', () => {
    expect(fake('%7\n').runner.start(worker)).toBe('%7');
  });

  it('returns undefined from start on empty output', () => {
    expect(fake('\n').runner.start(worker)).toBeUndefined();
    expect(fake('').runner.start(worker)).toBeUndefined();
  });

  it('sends the text literally and then Enter', () => {
    const { runner, writes } = fake();
    runner.send('%7', '-x it\'s "q"');
    expect(writes).toEqual([
      ['tmux', 'send-keys', '-t', '%7', '-l', '--', '-x it\'s "q"'],
      ['tmux', 'send-keys', '-t', '%7', 'Enter'],
    ]);
  });

  it('escapes a trailing semicolon so tmux keeps it', () => {
    const { runner, writes } = fake();
    runner.send('%7', 'a;');
    runner.send('%7', ';');
    runner.send('%7', 'a;b');
    expect(writes.filter((call) => call[call.length - 1] !== 'Enter').map((call) => call.at(-1))).toEqual(['a\\;', '\\;', 'a;b']);
  });

  it('kills the window of a pane', () => {
    const { runner, writes } = fake();
    runner.kill('%7');
    expect(writes).toEqual([['tmux', 'kill-window', '-t', '%7']]);
  });

  it('reads the pid of the first process in the pane', () => {
    const { runner, reads } = fake('4242\n');
    expect(runner.foreground('%7')).toBe(4242);
    expect(reads).toEqual([['tmux', 'display-message', '-p', '-t', '%7', '#{pane_pid}']]);
  });

  it('returns no foreground pid on empty output, zero or a throw', () => {
    expect(fake('\n').runner.foreground('%7')).toBeUndefined();
    expect(fake('0\n').runner.foreground('%7')).toBeUndefined();
    const failing = createTmuxRunner({
      read: () => {
        throw new Error('gone');
      },
      write: () => '',
    });
    expect(failing.foreground('%7')).toBeUndefined();
  });

  it('reads its own pane from the environment', () => {
    const { runner } = fake();
    expect(runner.self({ TMUX_PANE: '%9' })).toBe('%9');
    expect(runner.self({})).toBeUndefined();
  });

  it('makes no call on disableRevive', () => {
    const { runner, reads, writes } = fake();
    runner.disableRevive('%7');
    expect([...reads, ...writes]).toEqual([]);
  });

  describe('against a tmux script on PATH', () => {
    /** @type {string | undefined} */
    let folder;
    afterEach(() => {
      if (folder) rmSync(folder, { recursive: true, force: true });
      folder = undefined;
    });

    it('runs start, send and kill with the logged argv and the returned pane id', () => {
      folder = mkdtempSync(join(tmpdir(), 'tmux-fake-'));
      const log = join(folder, 'log');
      const script = join(folder, 'tmux');
      writeFileSync(
        script,
        [
          '#!/bin/sh',
          `for arg in "$@"; do printf '%s\\n' "$arg" >> '${log}'; done`,
          `printf '%s\\n' '---' >> '${log}'`,
          `[ "$1" = new-window ] && printf '%%7\\n'`,
          'exit 0',
          '',
        ].join('\n'),
      );
      chmodSync(script, 0o755);
      const env = { ...process.env, PATH: `${folder}:${process.env.PATH}` };
      const exec = {
        read: (/** @type {string[]} */ [file, ...args]) => execFileSync(String(file), args, { env, encoding: 'utf8' }),
        write: (/** @type {string[]} */ [file, ...args]) => execFileSync(String(file), args, { env, encoding: 'utf8' }),
      };
      const runner = createTmuxRunner(exec);
      const pane = runner.start(worker);
      runner.send(String(pane), 'go on');
      runner.kill(String(pane));
      const calls = readFileSync(log, 'utf8')
        .split('---\n')
        .filter((call) => call !== '')
        .map((call) => call.trimEnd().split('\n'));
      expect(pane).toBe('%7');
      expect(calls).toEqual([
        ['new-window', '-d', '-P', '-F', '#{pane_id}', '-n', 'w-1', '-c', '/tmp/a b', '--', ...workerArgv('w-1', worker.prompt)],
        ['send-keys', '-t', '%7', '-l', '--', 'go on'],
        ['send-keys', '-t', '%7', 'Enter'],
        ['kill-window', '-t', '%7'],
      ]);
    });
  });
});
