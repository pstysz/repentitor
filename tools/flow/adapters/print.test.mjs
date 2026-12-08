import { describe, expect, it } from 'vitest';
import { createPrintRunner } from './print.mjs';

/** @param {{ name: string, folder: string, prompt: string, resume?: string, remoteControl?: boolean, group?: { key: string, name: string } }} worker */
function printed(worker) {
  /** @type {string[]} */
  const lines = [];
  createPrintRunner((line) => lines.push(line)).start(worker);
  return lines;
}

describe('createPrintRunner', () => {
  it('prints the folder and the worker command with quoted parts', () => {
    expect(printed({ name: 'w-1', folder: '/tmp/a b', prompt: '/begin 12 "x"' })).toEqual([
      "cd '/tmp/a b' && claude -n w-1 --settings '{\"remoteControlAtStartup\":false}' '/begin 12 \"x\"'",
    ]);
  });

  it('prints one group line before an unchanged command line', () => {
    expect(printed({ name: 'w-1', folder: '/tmp/a', prompt: 'go', group: { key: 'issue:540', name: 'Runner groups' } })).toEqual([
      '# group issue:540 Runner groups',
      ...printed({ name: 'w-1', folder: '/tmp/a', prompt: 'go' }),
    ]);
  });

  it('escapes an embedded single quote', () => {
    expect(printed({ name: 'w-1', folder: '/tmp/a', prompt: "it's" })[0]).toContain("'it'\\''s'");
  });

  it('leaves safe parts unquoted', () => {
    expect(printed({ name: 'w-1', folder: '/tmp/a', prompt: 'go', remoteControl: true })).toEqual([
      'cd /tmp/a && claude -n w-1 --remote-control w-1 go',
    ]);
  });

  it('prints the resume argv quoted with the script as one part', () => {
    expect(printed({ name: 'w-1', folder: '/tmp/a', prompt: 'go', resume: 's-1' })).toEqual([
      `cd /tmp/a && sh -c 'claude --resume "$1" -n "$2" "$4" "$5" "$3"; if [ $? -eq 1 ]; then exec claude -n "$2" "$4" "$5" "$3"; fi' sh s-1 w-1 go --settings '{"remoteControlAtStartup":false}'`,
    ]);
  });

  it('prints one command line for send and kill', () => {
    /** @type {string[]} */
    const lines = [];
    const runner = createPrintRunner((line) => lines.push(line));
    runner.send('t1', 'go on');
    runner.kill('t1');
    expect(lines).toEqual(["send t1 'go on'", 'kill t1']);
  });

  it('returns undefined from start, foreground and self', () => {
    const runner = createPrintRunner(() => undefined);
    expect(runner.start({ name: 'w-1', folder: '/tmp/a', prompt: 'go' })).toBeUndefined();
    expect(runner.foreground('t1')).toBeUndefined();
    expect(runner.self({ HC_TERMINAL_ID: 't9' })).toBeUndefined();
  });

  it('prints the folder and a plain argv', () => {
    /** @type {string[]} */
    const lines = [];
    createPrintRunner((line) => lines.push(line)).start({ name: 'owner', folder: '/tmp/a b', argv: ['node', 'f.mjs', 'owner', '--watch'] });
    expect(lines).toEqual(["cd '/tmp/a b' && node f.mjs owner --watch"]);
  });

  it('prints nothing on rename', () => {
    /** @type {string[]} */
    const lines = [];
    createPrintRunner((line) => lines.push(line)).rename('t1', 'owner 3');
    expect(lines).toEqual([]);
  });

  it('does nothing on disableRevive', () => {
    /** @type {string[]} */
    const lines = [];
    createPrintRunner((line) => lines.push(line)).disableRevive('t1');
    expect(lines).toEqual([]);
  });
});
