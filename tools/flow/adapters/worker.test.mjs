import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { groupTitle, workerArgv } from './worker.mjs';

const quiet = ['--settings', '{"remoteControlAtStartup":false}'];
const resumeScript = 'id="$1"; shift; claude --resume "$id" "$@"; if [ $? -eq 1 ]; then exec claude "$@"; fi';

describe('groupTitle', () => {
  it('prefixes the name with the group name', () => {
    expect(groupTitle('w-1', { name: 'Feature' })).toBe('Feature · w-1');
  });

  it('cuts the group name to 16 chars', () => {
    expect(groupTitle('w-1', { name: 'Runner groups and slots' })).toBe('Runner groups an · w-1');
  });

  it('drops a trailing space of the cut group name', () => {
    expect(groupTitle('w-1', { name: 'Run flow issues in groups' })).toBe('Run flow issues · w-1');
  });

  it('gives the name when there is no group', () => {
    expect(groupTitle('w-1', undefined)).toBe('w-1');
  });
});

describe('workerArgv', () => {
  it('starts a fresh session without Remote Control and without a resume id', () => {
    const argv = workerArgv('w-1', 'go');
    expect(argv).toEqual(['claude', '-n', 'w-1', ...quiet, 'go']);
    expect(argv).not.toContain('--remote-control');
  });

  it('puts extra args after claude', () => {
    expect(workerArgv('w-1', 'go', undefined, ['--autocompact', '150000'])).toEqual([
      'claude',
      '--autocompact',
      '150000',
      '-n',
      'w-1',
      ...quiet,
      'go',
    ]);
  });

  it('keeps Remote Control only when the start asks for it', () => {
    expect(workerArgv('w-1', 'go', undefined, [], true)).toEqual(['claude', '-n', 'w-1', '--remote-control', 'w-1', 'go']);
  });

  it('resumes the session without Remote Control and falls back to a fresh one only on exit code 1', () => {
    const argv = workerArgv('w-1', 'go', 's-1');
    expect(argv).toEqual(['sh', '-c', resumeScript, 'sh', 's-1', '-n', 'w-1', ...quiet, 'go']);
    expect(argv.join(' ')).not.toContain('--remote-control');
  });

  it('puts extra args once before the name in a resume', () => {
    const argv = workerArgv('w-1', 'go', 's-1', ['--model', 'm-1']);
    expect(argv.slice(3)).toEqual(['sh', 's-1', '--model', 'm-1', '-n', 'w-1', ...quiet, 'go']);
  });
});

describe('workerArgv resume script', () => {
  /** @type {string} */
  let dir;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'worker-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /**
   * @param {number} code
   * @param {string} [prompt]
   * @returns {string[]}
   */
  function runResume(code, prompt = 'go') {
    const log = join(dir, 'calls.log');
    const fake = join(dir, 'claude');
    const exitFirst = code === 0 ? '0' : '1';
    writeFileSync(fake, `#!/bin/sh\necho "$*" >> "${log}"\nif [ "$1" = "--resume" ]; then exit ${exitFirst}; fi\nexit 0\n`, { mode: 0o755 });
    const argv = workerArgv('w-1', prompt, 's-1', ['--model', 'm-1']);
    execFileSync('/bin/sh', argv.slice(1), { env: { PATH: `${dir}:/bin:/usr/bin` }, timeout: 5000 });
    return readFileSync(log, 'utf8').trim().split('\n');
  }

  it('starts a fresh session with the same tail when the resume exits 1', () => {
    const tail = `--model m-1 -n w-1 --settings {"remoteControlAtStartup":false} go`;
    expect(runResume(1)).toEqual([`--resume s-1 ${tail}`, tail]);
  });

  it('runs only the resume when it exits 0', () => {
    expect(runResume(0)).toEqual([`--resume s-1 --model m-1 -n w-1 --settings {"remoteControlAtStartup":false} go`]);
  });

  it('passes a prompt with double quotes, braces and $HOME unchanged to the resume and the fallback', () => {
    const prompt = '/flow:flow-resume 7 Owner answer to the stored question: Take "A" {x} $HOME';
    const tail = `--model m-1 -n w-1 --settings {"remoteControlAtStartup":false} ${prompt}`;
    expect(runResume(1, prompt)).toEqual([`--resume s-1 ${tail}`, tail]);
  });
});
