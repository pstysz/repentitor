import { spawn } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const hook = join(root, '.claude/hooks/close-tab.mjs');
const settle = 1000;

type HookResult = { code: number | null; stdout: string; stderr: string };

const bases: string[] = [];

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

async function readLog(log: string): Promise<string> {
  return readFile(log, 'utf8').catch(() => '');
}

function runHook(input: unknown, env: NodeJS.ProcessEnv): Promise<HookResult> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [hook], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (code) => done({ code, stdout, stderr }));
    child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input));
  });
}

describe('close-tab hook', () => {
  let scratchpad: string;
  let request: string;
  let log: string;
  let bin: string;
  let empty: string;

  beforeEach(async () => {
    const base = await realpath(await mkdtemp(join(tmpdir(), 'repentitor-close-tab-')));
    bases.push(base);
    scratchpad = join(base, 'scratchpad');
    bin = join(base, 'bin');
    empty = join(base, 'empty');
    log = join(base, 'herdr.log');
    request = join(scratchpad, 'close-tab');
    await mkdir(scratchpad);
    await mkdir(bin);
    await mkdir(empty);
    const fake = join(bin, 'herdr-app');
    await writeFile(fake, `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\n`);
    await chmod(fake, 0o755);
  });

  afterAll(async () => {
    await Promise.all(bases.splice(0).map((base) => rm(base, { recursive: true, force: true })));
  });

  const env = (id?: string, path = bin): NodeJS.ProcessEnv => ({ PATH: path, ...(id === undefined ? {} : { HC_TERMINAL_ID: id }) });
  const stop = (extra: object = {}) => ({ hook_event_name: 'Stop', scratchpad_dir: scratchpad, ...extra });
  const quiet = { code: 0, stdout: '', stderr: '' };

  it('kills the terminal of a matching request and removes it', async () => {
    await writeFile(request, 't1');
    expect(await runHook(stop(), env('t1'))).toEqual(quiet);
    const deadline = Date.now() + 5000;
    while (!(await readLog(log)) && Date.now() < deadline) await sleep(50);
    await sleep(200);
    expect(await readLog(log)).toBe('do terminal.kill --terminal t1\n');
    expect(await exists(request)).toBe(false);
  });

  it('ignores a request for another terminal', async () => {
    await writeFile(request, 't2');
    expect(await runHook(stop(), env('t1'))).toEqual(quiet);
    await sleep(settle);
    expect(await readLog(log)).toBe('');
    expect(await exists(request)).toBe(true);
  });

  it('does nothing without HC_TERMINAL_ID', async () => {
    await writeFile(request, 't1');
    expect(await runHook(stop(), env())).toEqual(quiet);
    await sleep(settle);
    expect(await readLog(log)).toBe('');
    expect(await exists(request)).toBe(true);
  });

  it('does nothing without a request', async () => {
    expect(await runHook(stop(), env('t1'))).toEqual(quiet);
    await sleep(settle);
    expect(await readLog(log)).toBe('');
  });

  it('does nothing without scratchpad_dir', async () => {
    await writeFile(request, 't1');
    expect(await runHook({ hook_event_name: 'Stop' }, env('t1'))).toEqual(quiet);
    await sleep(settle);
    expect(await readLog(log)).toBe('');
    expect(await exists(request)).toBe(true);
  });

  it.each(['', 'not json', '{}'])('exits 0 on the input %j', async (input) => {
    expect(await runHook(input, env('t1'))).toEqual(quiet);
    await sleep(settle);
    expect(await readLog(log)).toBe('');
  });

  it('ignores an id that is not a Herdr terminal id', async () => {
    await writeFile(request, 't1; rm -rf x');
    expect(await runHook(stop(), env('t1; rm -rf x'))).toEqual(quiet);
    await sleep(settle);
    expect(await readLog(log)).toBe('');
    expect(await exists(request)).toBe(true);
  });

  it('stays silent when herdr-app is missing', async () => {
    await writeFile(request, 't1');
    expect(await runHook(stop(), env('t1', empty))).toEqual(quiet);
    await sleep(settle);
    expect(await readLog(log)).toBe('');
    expect(await exists(request)).toBe(false);
  });

  it('clears the request on UserPromptSubmit and kills nothing', async () => {
    await writeFile(request, 't1');
    expect(await runHook({ hook_event_name: 'UserPromptSubmit', scratchpad_dir: scratchpad }, env('t1'))).toEqual(quiet);
    await sleep(settle);
    expect(await readLog(log)).toBe('');
    expect(await exists(request)).toBe(false);
  });

  it('clears the request on UserPromptSubmit without HC_TERMINAL_ID', async () => {
    await writeFile(request, 't2');
    expect(await runHook({ hook_event_name: 'UserPromptSubmit', scratchpad_dir: scratchpad }, env())).toEqual(quiet);
    expect(await exists(request)).toBe(false);
  });

  it('exits 0 on UserPromptSubmit without a request', async () => {
    expect(await runHook({ hook_event_name: 'UserPromptSubmit', scratchpad_dir: scratchpad }, env('t1'))).toEqual(quiet);
  });

  it.each(['SessionStart', 'StopFailure', undefined])('kills only on Stop, not on %s', async (name) => {
    await writeFile(request, 't1');
    expect(await runHook(stop({ hook_event_name: name }), env('t1'))).toEqual(quiet);
    await sleep(settle);
    expect(await readLog(log)).toBe('');
    expect(await exists(request)).toBe(true);
  });
});
