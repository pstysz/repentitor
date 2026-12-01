import { describe, expect, it } from 'vitest';
import { createPrintRunner } from './print.mjs';

/** @param {{ name: string, folder: string, prompt: string, resume?: string }} worker */
function printed(worker) {
  /** @type {string[]} */
  const lines = [];
  createPrintRunner((line) => lines.push(line)).start(worker);
  return lines;
}

describe('createPrintRunner', () => {
  it('prints the folder and the worker command with quoted parts', () => {
    expect(printed({ name: 'w-1', folder: '/tmp/a b', prompt: '/start-issue 12 "x"' })).toEqual([
      "cd '/tmp/a b' && claude -n w-1 --remote-control w-1 '/start-issue 12 \"x\"'",
    ]);
  });

  it('escapes an embedded single quote', () => {
    expect(printed({ name: 'w-1', folder: '/tmp/a', prompt: "it's" })[0]).toContain("'it'\\''s'");
  });

  it('leaves safe parts unquoted', () => {
    expect(printed({ name: 'w-1', folder: '/tmp/a', prompt: 'go' })).toEqual(['cd /tmp/a && claude -n w-1 --remote-control w-1 go']);
  });

  it('prints the resume argv quoted with the script as one part', () => {
    expect(printed({ name: 'w-1', folder: '/tmp/a', prompt: 'go', resume: 's-1' })).toEqual([
      `cd /tmp/a && sh -c 'claude --resume "$1" -n "$2" --remote-control "$2" "$3"; if [ $? -eq 1 ]; then exec claude -n "$2" --remote-control "$2" "$3"; fi' sh s-1 w-1 go`,
    ]);
  });

  it('does nothing on disableRevive', () => {
    /** @type {string[]} */
    const lines = [];
    createPrintRunner((line) => lines.push(line)).disableRevive('t1');
    expect(lines).toEqual([]);
  });
});
