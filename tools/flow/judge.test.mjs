import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { brief, judgeCall } from './judge.mjs';

const schema = { type: 'object', required: ['verdicts'] };

/**
 * @param {{ status?: number | null, stdout?: string, error?: Error }} reply
 */
function fakeExec(reply) {
  /** @type {{ command: string, args: string[], options: Record<string, unknown> }[]} */
  const calls = [];
  const exec = (/** @type {string} */ command, /** @type {string[]} */ args, /** @type {Record<string, unknown>} */ options) => {
    calls.push({ command, args, options });
    return { status: reply.status ?? 0, stdout: reply.stdout ?? '', error: reply.error };
  };
  return { exec, calls };
}

/**
 * @param {unknown} value
 * @returns {string}
 */
const envelope = (value) => JSON.stringify({ type: 'result', is_error: false, structured_output: value });

/**
 * @param {Partial<Parameters<typeof judgeCall>[0]>} [own]
 * @param {{ status?: number | null, stdout?: string, error?: Error }} [reply]
 */
function call(own = {}, reply = { stdout: envelope({ verdicts: [] }) }) {
  const { exec, calls } = fakeExec(reply);
  /** @type {string[]} */
  const logged = [];
  const result = judgeCall({
    exec,
    kind: 'conflicts',
    model: undefined,
    input: 'EVIDENCE',
    schema,
    timeoutMs: 1000,
    mainRoot: '/main',
    log: (line) => logged.push(line),
    ...own,
  });
  return { result, calls, logged };
}

describe('judgeCall', () => {
  it('runs claude headless with the restricted tool set and no session', () => {
    const { calls } = call();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe('claude');
    expect(calls[0]?.args).toEqual([
      '-p',
      '--restricted',
      '--tools',
      'Read,Grep,Glob',
      '--disallowedTools',
      'Read(./private/**)',
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(schema),
      '--no-session-persistence',
    ]);
  });

  it('adds the model only when one is given', () => {
    const { calls } = call({ model: 'haiku' });
    expect(calls[0]?.args.slice(-2)).toEqual(['--model', 'haiku']);
  });

  it('runs in the main checkout with the timeout and sends the brief and the evidence on stdin', () => {
    const { calls } = call();
    expect(calls[0]?.options).toEqual({ cwd: '/main', timeout: 1000, input: `${brief('conflicts')}\n\nEVIDENCE`, encoding: 'utf8' });
  });

  it('returns the structured output', () => {
    const { result, logged } = call({}, { stdout: envelope({ verdicts: [{ issue: 1 }] }) });
    expect(result).toEqual({ verdicts: [{ issue: 1 }] });
    expect(logged).toEqual([]);
  });

  it('parses a result text that holds the JSON', () => {
    const stdout = JSON.stringify({ result: '{"verdicts":[]}' });
    expect(call({}, { stdout }).result).toEqual({ verdicts: [] });
  });

  it('returns undefined and logs judge-failed on a timeout', () => {
    const error = Object.assign(new Error('spawnSync claude ETIMEDOUT'), { code: 'ETIMEDOUT' });
    const { result, logged } = call({}, { status: null, error });
    expect(result).toBeUndefined();
    expect(logged).toEqual(['judge-failed conflicts']);
  });

  it('returns undefined and logs judge-failed on a non-zero exit', () => {
    const { result, logged } = call({}, { status: 1, stdout: envelope({ verdicts: [] }) });
    expect(result).toBeUndefined();
    expect(logged).toEqual(['judge-failed conflicts']);
  });

  it('returns undefined on bad JSON', () => {
    const { result, logged } = call({}, { stdout: 'not json' });
    expect(result).toBeUndefined();
    expect(logged).toEqual(['judge-failed conflicts']);
  });

  it('returns undefined when a required key is missing', () => {
    const { result, logged } = call({}, { stdout: envelope({ other: 1 }) });
    expect(result).toBeUndefined();
    expect(logged).toEqual(['judge-failed conflicts']);
  });

  it('returns undefined when the exec throws', () => {
    const result = judgeCall({
      exec: () => {
        throw new Error('boom');
      },
      kind: 'upkeep',
      model: undefined,
      input: '',
      schema,
      timeoutMs: 1,
      mainRoot: '/main',
      log: () => {},
    });
    expect(result).toBeUndefined();
  });
});

describe('brief', () => {
  const dir = mkdtempSync(join(tmpdir(), 'judge-brief-'));
  const file = join(dir, 'SKILL.md');
  writeFileSync(
    file,
    [
      '# Orchestrate',
      '',
      '## Loop',
      'loop text',
      '',
      '## Conflicts',
      'conflict rule one',
      'conflict rule two',
      '',
      '## Upkeep',
      'upkeep rule',
      '',
      '## Proposal',
      'proposal rule',
      '',
    ].join('\n'),
  );

  it('reads the Conflicts section up to the next heading', () => {
    expect(brief('conflicts', file)).toBe('conflict rule one\nconflict rule two');
  });

  it('reads the Upkeep section', () => {
    expect(brief('upkeep', file)).toBe('upkeep rule');
  });

  it('reads the Proposal section to the end of the file', () => {
    expect(brief('proposal', file)).toBe('proposal rule');
  });

  it('throws for an unknown kind', () => {
    expect(() => brief('other', file)).toThrow('no brief for other');
  });

  it('reads the real Conflicts, Upkeep and Proposal sections by default', () => {
    for (const kind of ['conflicts', 'upkeep', 'proposal']) expect(brief(kind).length).toBeGreaterThan(100);
  });
});
