import { describe, expect, it } from 'vitest';
import { createPrintRunner } from './print.mjs';

/** @param {{ name: string, folder: string, prompt: string }} worker */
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
});
