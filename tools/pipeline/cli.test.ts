import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type BatchesApi, POLL_MS } from '@repentitor/pipeline/batch';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { cost, maxCost } from '@repentitor/pipeline/cost';
import { GOLDEN_DIR, goldenFile, type Recording } from '@repentitor/pipeline/golden';
import { readLedger } from '@repentitor/pipeline/ledger';
import { MODEL_IDS, readPipelineSettings } from '@repentitor/pipeline/models';
import { readPrices } from '@repentitor/pipeline/prices';
import { loadPrompt } from '@repentitor/pipeline/request';
import type { SourceState } from '@repentitor/pipeline/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flowCost, flowVerdict, main } from './cli.ts';
import { criteriaOf } from './measure.ts';

const seed = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../seed/${name}`, import.meta.url), 'utf8'));

const START = Date.parse('2026-11-25T00:30:00+01:00');
const CREATED = '2026-11-25T00:31:00+01:00';
const ENDED = '2026-11-25T01:13:00+01:00';
const MODEL = readPipelineSettings().model;

let time = START;
const now = () => new Date(time);

let root: string;
let dir: string;
let docPath: string;
let profilePath: string;
let lines: string[];
let keyPath: string;
let golden: string;

beforeEach(() => {
  time = START;
  root = mkdtempSync(join(tmpdir(), 'pipeline-cli-'));
  dir = join(root, 'learner-a');
  docPath = join(root, 'doc.json');
  profilePath = join(root, 'profile.json');
  writeFileSync(docPath, JSON.stringify((seed('doc-flatten.json') as { doc: unknown }).doc));
  writeFileSync(profilePath, JSON.stringify(seed('profile.json')));
  keyPath = join(root, 'test-key');
  golden = join(root, 'golden');
  writeFileSync(keyPath, 'test-key\n');
  lines = [];
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const log = (line: string) => {
  lines.push(line);
};

const base = { log, now, cost: () => 'run' };

const runArgs = (ceiling: string, ...extra: string[]) => [
  'run',
  '--doc',
  docPath,
  '--dir',
  dir,
  '--profile',
  profilePath,
  '--ceiling',
  ceiling,
  '--key',
  keyPath,
  ...extra,
];

const args = (ceiling = '1', ...extra: string[]) => runArgs(ceiling, '--trigger', 'schedule', ...extra);

const refresh = (ceiling = '1', ...extra: string[]) => runArgs(ceiling, '--trigger', 'refresh', ...extra);

const recording = (sectionId: string): Recording['message'] =>
  (JSON.parse(readFileSync(new URL(goldenFile(MODEL, 'doc-flatten', sectionId, 'recording'), GOLDEN_DIR), 'utf8')) as Recording).message;

const modelPrices = () => {
  const name = Object.keys(MODEL_IDS).find((key) => MODEL_IDS[key] === MODEL);
  const prices = name === undefined ? undefined : readPrices().models.get(name);
  if (prices === undefined) throw new Error(`no prices for ${MODEL}`);
  return prices;
};

const actualOf = ({ usage }: Recording['message'], batchFactor?: number): number =>
  cost(
    modelPrices(),
    {
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    },
    batchFactor,
  );

const sectionOf = (params: { messages: unknown }): string => (JSON.stringify(params.messages).includes('HOMEWORK 1') ? 'H01' : 'L01');

const breakLedger = () => {
  const ledger = join(dir, 'ledger.json');
  rmSync(ledger, { force: true });
  mkdirSync(ledger);
};

const storedSource = () => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'source.json'), JSON.stringify({ sections: { L01: {}, H01: {} } }));
};

const addLesson = () => {
  const doc = JSON.parse(readFileSync(docPath, 'utf8')) as { body: { content: unknown[] } };
  const paragraph = (content: string, namedStyleType: string) => ({
    paragraph: { elements: [{ textRun: { content, textStyle: {} } }], paragraphStyle: { namedStyleType } },
  });
  doc.body.content.push(paragraph('Lesson 2\n', 'TITLE'), paragraph('Ask about the weekend.\n', 'NORMAL_TEXT'));
  writeFileSync(docPath, JSON.stringify(doc));
};

type Status = 'in_progress' | 'ended';

const api = (
  options: {
    statuses?: Status[];
    create?: () => void;
    batch?: Partial<Awaited<ReturnType<BatchesApi['retrieve']>>>;
    onCount?: () => Promise<void>;
    onFinal?: (index: number) => void;
  } = {},
) => {
  const statuses = [...(options.statuses ?? [])];
  let submitted: string[] = [];
  const countTokens = vi.fn(async (_params: unknown) => {
    await options.onCount?.();
    return { input_tokens: 1000 };
  });
  const create = vi.fn(async (body: Parameters<BatchesApi['create']>[0]) => {
    submitted = body.requests.map(({ custom_id }) => custom_id);
    options.create?.();
    return { id: 'msgbatch_1' };
  });
  const retrieve = vi.fn(async (id: string) => {
    const status = statuses.shift() ?? 'ended';
    return {
      id,
      processing_status: status,
      created_at: CREATED,
      ended_at: status === 'ended' ? ENDED : null,
      request_counts: { processing: 0, succeeded: submitted.length, errored: 0, canceled: 0, expired: 0 },
      ...options.batch,
    };
  });
  const results = vi.fn(async (_id: string) =>
    (async function* () {
      for (const id of submitted) yield { custom_id: id, result: { type: 'succeeded', message: recording(id) } };
    })(),
  );
  const list = vi.fn(async (_params: unknown) => ({
    data: [
      {
        id: 'msgbatch_2',
        created_at: ENDED,
        processing_status: 'in_progress',
        request_counts: { processing: 3, succeeded: 0, errored: 0, canceled: 0, expired: 0 },
      },
      {
        id: 'msgbatch_1',
        created_at: CREATED,
        processing_status: 'ended',
        request_counts: { processing: 0, succeeded: 1, errored: 1, canceled: 0, expired: 0 },
      },
    ],
  }));
  const wait = vi.fn(async (ms: number) => {
    time += ms;
  });
  let streams = 0;
  const stream = vi.fn((params: { messages: unknown }) => {
    const index = streams++;
    return {
      on: () => undefined,
      currentMessage: undefined,
      finalMessage: async () => {
        options.onFinal?.(index);
        return recording(sectionOf(params));
      },
    };
  });
  return {
    deps: {
      ...base,
      wait,
      messages: () => ({ countTokens, stream }) as unknown as MessagesApi,
      batches: () => ({ create, retrieve, results, list }) as unknown as BatchesApi,
    },
    countTokens,
    stream,
    create,
    retrieve,
    results,
    list,
    wait,
  };
};

const readState = (): SourceState => JSON.parse(readFileSync(join(dir, 'source.json'), 'utf8')) as SourceState;

const createFails = () => {
  throw new Error('socket hang up');
};

const spend = (usd: number) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'ledger.json'), JSON.stringify([{ id: 'earlier', model: MODEL, batch: false, reserved: usd, actual: usd }]));
};

const pendingRun = async (stub: ReturnType<typeof api>): Promise<void> => {
  expect(await main(args(), stub.deps)).toBe(1);
};

describe('pipeline cli', () => {
  it('a refused reservation prints the remaining budget and exits 2', async () => {
    const stub = api();
    expect(await main(args('0.0001'), stub.deps)).toBe(2);
    expect(lines.join('\n')).toContain('remaining budget: 0.0001 USD');
    expect(lines.at(-2)).toMatch(/^sent 0, written 0, /);
    expect(stub.create).not.toHaveBeenCalled();
    expect(existsSync(join(dir, 'source.json'))).toBe(false);
    expect(existsSync(join(dir, 'ledger.json'))).toBe(false);
  });

  it('run on a wait verdict logs it, makes no model call and exits 3', async () => {
    const stub = api();
    const verdict = 'wait: the day spend 9.5000 USD plus the estimate 1.0000 USD passes 10.0000 USD.';
    expect(await main(args(), { ...stub.deps, cost: () => verdict })).toBe(3);
    expect(lines[0]).toBe(verdict);
    expect(lines).toContain('estimate 1 USD: ceiling 1 minus spent 0');
    expect(lines).toContain('after an owner answer, run again with --owner-approved');
    expect(stub.countTokens).not.toHaveBeenCalled();
    expect(stub.create).not.toHaveBeenCalled();
    expect(stub.stream).not.toHaveBeenCalled();
    expect(existsSync(join(dir, 'source.json'))).toBe(false);
  });

  it('run --owner-approved skips the cost check and proceeds', async () => {
    const stub = api();
    const check = vi.fn(() => 'ask: x');
    expect(await main(args('1', '--owner-approved'), { ...stub.deps, cost: check })).toBe(0);
    expect(check).not.toHaveBeenCalled();
    expect(stub.create).toHaveBeenCalledTimes(1);
  });

  it('the ledger holds batch entries at the Batch prices', async () => {
    const { batchFactor } = readPrices();
    expect(await main(args(), api().deps)).toBe(0);
    const ledger = readLedger(join(dir, 'ledger.json'));
    expect(ledger).toHaveLength(2);
    for (const entry of ledger) {
      expect(entry.batch).toBe(true);
      expect(entry.reserved).toBe(maxCost(modelPrices(), 1000, 32000, batchFactor));
      expect(entry.actual).toBe(actualOf(recording(entry.id.split('-').at(-1) ?? ''), batchFactor));
    }
  });

  it('a create error that is not 4xx writes source.json with the pending batch and exits 1', async () => {
    const stub = api({ create: createFails });
    expect(await main(args(), stub.deps)).toBe(1);
    expect(lines.join('\n')).toContain('socket hang up');
    expect(lines.at(-2)).toMatch(/^sent 0, written 0, /);
    const { batch } = readState();
    expect(batch?.submittedAt).toBe(new Date(START).toISOString());
    expect(batch?.batchId).toBeUndefined();
    expect(Object.keys(batch?.sections ?? {}).sort()).toEqual(['H01', 'L01']);
    expect(existsSync(join(dir, 'report.json'))).toBe(true);
    const ledger = readLedger(join(dir, 'ledger.json'));
    expect(ledger).toHaveLength(2);
    expect(ledger.every(({ actual }) => actual === undefined)).toBe(true);
  });

  it("a second run on a locked folder exits 1 and keeps the first run's lock", async () => {
    const lock = join(dir, 'ledger.lock');
    const inner: string[] = [];
    let innerCode = -1;
    let lockedInside = false;
    const stub = api({
      onCount: async () => {
        if (innerCode !== -1) return;
        innerCode = await main(args(), { ...api().deps, log: (line) => inner.push(line) });
        lockedInside = existsSync(lock);
      },
    });
    expect(await main(args(), stub.deps)).toBe(0);
    expect(innerCode).toBe(1);
    expect(inner.join('\n')).toContain(lock);
    expect(lockedInside).toBe(true);
    expect(existsSync(lock)).toBe(false);
  });

  it('the lock is removed after exit 2', async () => {
    expect(await main(args('0.0001'), api().deps)).toBe(2);
    expect(existsSync(join(dir, 'ledger.lock'))).toBe(false);
  });

  it('the lock is removed after a throw inside the run', async () => {
    const missingProfile = join(root, 'missing.json');
    const run = ['run', '--doc', docPath, '--dir', dir, '--profile', missingProfile, '--ceiling', '1', '--key', keyPath, '--trigger', 'schedule'];
    expect(await main(run, api().deps)).toBe(1);
    expect(existsSync(join(dir, 'ledger.lock'))).toBe(false);
  });

  it('a leftover lock stops the run with its path', async () => {
    const lock = join(dir, 'ledger.lock');
    mkdirSync(dir, { recursive: true });
    writeFileSync(lock, '');
    expect(await main(args(), api().deps)).toBe(1);
    expect(lines.join('\n')).toContain(lock);
    expect(lines.join('\n')).toContain('when no run is active');
    expect(existsSync(lock)).toBe(true);
    expect(existsSync(join(dir, 'source.json'))).toBe(false);
  });

  it('an unchanged source sends nothing', async () => {
    const stub = api();
    expect(await main(args(), stub.deps)).toBe(0);
    expect(stub.create).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(stub.create.mock.calls[0]?.[0].requests[0]?.params.messages)).toContain('Today: 2026-11-25');
    expect(existsSync(join(dir, 'source.json'))).toBe(true);
    expect(existsSync(join(dir, 'report.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'lessons', 'L01.json'), 'utf8'))).toMatchObject({ lesson: { id: 'L01' } });
    expect(readdirSync(dir, { recursive: true }).filter((name) => String(name).endsWith('.tmp'))).toEqual([]);
    expect(await main(args(), stub.deps)).toBe(0);
    expect(stub.create).toHaveBeenCalledTimes(1);
  });

  it('missing flags print the usage and exit 1', async () => {
    expect(await main(['run', '--doc', docPath], base)).toBe(1);
    expect(lines.join('\n')).toContain('usage: node tools/pipeline/cli.ts run');
    expect(lines.join('\n')).toContain('--key <key file> [--wait]');
    expect(lines.join('\n')).toContain('--trigger schedule|refresh');
  });

  it('run without --trigger prints the usage and exits 1', async () => {
    const stub = api();
    expect(await main(runArgs('1'), stub.deps)).toBe(1);
    expect(lines.join('\n')).toContain('usage: node tools/pipeline/cli.ts run');
    expect(stub.countTokens).not.toHaveBeenCalled();
    expect(stub.create).not.toHaveBeenCalled();
    expect(stub.stream).not.toHaveBeenCalled();
  });

  it('an unknown trigger exits 1 before any model call', async () => {
    const stub = api();
    expect(await main(runArgs('1', '--trigger', 'other'), stub.deps)).toBe(1);
    expect(lines.join('\n')).toContain('--trigger must be schedule or refresh');
    expect(stub.countTokens).not.toHaveBeenCalled();
    expect(stub.create).not.toHaveBeenCalled();
    expect(stub.stream).not.toHaveBeenCalled();
    expect(existsSync(join(dir, 'source.json'))).toBe(false);
  });

  it('refresh on a stored source sends single calls', async () => {
    storedSource();
    const stub = api();
    expect(await main(refresh(), stub.deps)).toBe(0);
    expect(stub.stream).toHaveBeenCalledTimes(2);
    expect(stub.create).not.toHaveBeenCalled();
    const ledger = readLedger(join(dir, 'ledger.json'));
    expect(ledger).toHaveLength(2);
    expect(ledger.every(({ batch }) => batch === false)).toBe(true);
    for (const id of ['L01', 'H01']) expect(existsSync(join(dir, 'lessons', `${id}.json`))).toBe(true);
  });

  it('a refusal after a finished call writes its lesson and exits 2', async () => {
    storedSource();
    const ceiling = maxCost(modelPrices(), 1000, readPipelineSettings().maxTokens) + actualOf(recording('L01')) / 2;
    const stub = api();
    expect(await main(refresh(String(ceiling)), stub.deps)).toBe(2);
    expect(stub.stream).toHaveBeenCalledTimes(1);
    expect(lines.at(-2)).toMatch(/^sent 1, written 1, /);
    expect(lines.at(-1)).toContain('remaining budget:');
    expect(existsSync(join(dir, 'lessons', 'L01.json'))).toBe(true);
    expect(existsSync(join(dir, 'source.json'))).toBe(true);
  });

  it('an error after a finished call writes its lesson, prints the error and exits 1', async () => {
    storedSource();
    const stub = api({
      onFinal: (index) => {
        if (index === 0) breakLedger();
      },
    });
    expect(await main(refresh(), stub.deps)).toBe(1);
    expect(lines.at(-2)).toMatch(/^sent 1, written 1, /);
    expect(lines.at(-1)).toContain('EISDIR');
    expect(existsSync(join(dir, 'lessons', 'L01.json'))).toBe(true);
  });

  it('refresh --wait on an open batch checks it once', async () => {
    storedSource();
    const stub = api({ statuses: ['in_progress', 'in_progress'] });
    expect(await main(args(), stub.deps)).toBe(0);
    expect(readState().batch?.batchId).toBe('msgbatch_1');
    expect(await main(refresh('1', '--wait'), stub.deps)).toBe(0);
    expect(stub.retrieve).toHaveBeenCalledTimes(2);
    expect(stub.wait).not.toHaveBeenCalled();
    expect(stub.stream).not.toHaveBeenCalled();
  });

  it('refresh after a collect and a refused single call writes the collected lessons and exits 2', async () => {
    storedSource();
    const stub = api({ statuses: ['in_progress'] });
    expect(await main(args(), stub.deps)).toBe(0);
    addLesson();
    expect(await main(refresh('0.0001'), stub.deps)).toBe(2);
    expect(stub.create).toHaveBeenCalledTimes(1);
    expect(stub.retrieve).toHaveBeenCalledTimes(2);
    expect(readdirSync(join(dir, 'lessons')).sort()).toEqual(['H01.json', 'L01.json']);
    expect(lines.at(-2)).toMatch(/^sent 2, written 2, /);
    expect(readState().batch).toBeUndefined();
  });

  it('run collects an ended batch and writes its lessons', async () => {
    const stub = api();
    expect(await main(args(), stub.deps)).toBe(0);
    expect(stub.retrieve).toHaveBeenCalledTimes(1);
    expect(stub.wait).not.toHaveBeenCalled();
    expect(lines.at(-1)).toMatch(/^sent 2, written 2, /);
    for (const id of ['L01', 'H01']) {
      expect(JSON.parse(readFileSync(join(dir, 'lessons', `${id}.json`), 'utf8'))).toMatchObject({ lesson: { id } });
    }
    expect(readState().batch).toBeUndefined();
    expect(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))).toMatchObject({ batch: { expired: [] } });
  });

  it('run without --wait checks the batch once and exits 0 with the open batch', async () => {
    const stub = api({ statuses: ['in_progress', 'in_progress'] });
    expect(await main(args(), stub.deps)).toBe(0);
    expect(stub.retrieve).toHaveBeenCalledTimes(1);
    expect(stub.wait).not.toHaveBeenCalled();
    expect(lines.at(-1)).toBe('batch msgbatch_1 is open. Run again to collect it');
    expect(readState().batch?.batchId).toBe('msgbatch_1');
    expect(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))).toMatchObject({ batchOpen: 'msgbatch_1' });
    expect(readdirSync(join(dir, 'lessons'))).toEqual([]);
  });

  it('run --wait polls until the batch ends', async () => {
    const stub = api({ statuses: ['in_progress', 'in_progress'] });
    expect(await main(args('1', '--wait'), stub.deps)).toBe(0);
    expect(stub.retrieve).toHaveBeenCalledTimes(3);
    expect(stub.wait.mock.calls).toEqual([[POLL_MS], [POLL_MS]]);
    expect(lines.at(-1)).toMatch(/^sent 2, written 2, /);
    expect(readState().batch).toBeUndefined();
  });

  it('a pending batch prints the recovery and exits 1', async () => {
    const stub = api({ create: createFails });
    await pendingRun(stub);
    lines = [];
    expect(await main(args(), stub.deps)).toBe(1);
    expect(stub.create).toHaveBeenCalledTimes(1);
    const text = lines.join('\n');
    expect(text).toContain(new Date(START).toISOString());
    expect(text).toContain(`1. Run \`node tools/pipeline/cli.ts batches --key ${keyPath}\``);
    expect(text).toContain('with 2 requests');
    expect(text).toContain('2. If it is there, run `node tools/pipeline/cli.ts run ... --batch-id <id>`');
    expect(text).toContain(`3. If it is not there, run \`node tools/pipeline/cli.ts release --dir ${dir}\``);
  });

  describe('recovery', () => {
    it('batches lists the recent batches in one call', async () => {
      const stub = api();
      expect(await main(['batches', '--key', keyPath], stub.deps)).toBe(0);
      expect(stub.list.mock.calls).toEqual([[{ limit: 20 }]]);
      expect(lines).toEqual([`msgbatch_2 ${ENDED} in_progress 3 requests`, `msgbatch_1 ${CREATED} ended 2 requests`]);
    });

    it('batches without --key prints the usage', async () => {
      expect(await main(['batches'], base)).toBe(1);
      expect(lines.join('\n')).toContain('batches --key <key file>');
    });

    it('run --batch-id pins the pending batch and collects it', async () => {
      const stub = api({ create: createFails });
      await pendingRun(stub);
      expect(await main(args('1', '--batch-id', 'msgbatch_1'), stub.deps)).toBe(0);
      expect(stub.create).toHaveBeenCalledTimes(1);
      expect(stub.retrieve.mock.calls.map(([id]) => id)).toEqual(['msgbatch_1', 'msgbatch_1']);
      expect(lines.at(-1)).toMatch(/^sent 2, written 2, /);
      expect(existsSync(join(dir, 'lessons', 'L01.json'))).toBe(true);
      expect(readState().batch).toBeUndefined();
      expect(readLedger(join(dir, 'ledger.json')).every(({ actual }) => actual !== undefined)).toBe(true);
    });

    it('run --batch-id refuses a batch created more than 10 minutes from the submit time', async () => {
      const stub = api({ create: createFails, batch: { created_at: '2026-11-25T00:40:01+01:00' } });
      await pendingRun(stub);
      expect(await main(args('1', '--batch-id', 'msgbatch_1'), stub.deps)).toBe(1);
      expect(stub.retrieve).toHaveBeenCalledTimes(1);
      expect(lines.at(-1)).toContain('more than 10 minutes');
      expect(readState().batch?.batchId).toBeUndefined();
    });

    it('run --batch-id refuses a batch whose request count differs from the pending sections', async () => {
      const stub = api({ create: createFails, batch: { request_counts: { processing: 0, succeeded: 2, errored: 1, canceled: 0, expired: 0 } } });
      await pendingRun(stub);
      expect(await main(args('1', '--batch-id', 'msgbatch_1'), stub.deps)).toBe(1);
      expect(stub.retrieve).toHaveBeenCalledTimes(1);
      expect(lines.at(-1)).toContain('holds 3 requests, the pending batch has 2 sections');
      expect(readState().batch?.batchId).toBeUndefined();
    });

    it('run --batch-id without a record prints that no batch is pending and exits 1', async () => {
      const stub = api();
      expect(await main(args('1', '--batch-id', 'msgbatch_1'), stub.deps)).toBe(1);
      expect(lines.at(-1)).toBe('no pending batch to pin');
      expect(stub.retrieve).not.toHaveBeenCalled();
      expect(stub.create).not.toHaveBeenCalled();
    });

    it('run --batch-id on a record with a batch id exits 1', async () => {
      const stub = api({ statuses: ['in_progress'] });
      expect(await main(args(), stub.deps)).toBe(0);
      expect(await main(args('1', '--batch-id', 'msgbatch_9'), stub.deps)).toBe(1);
      expect(lines.at(-1)).toBe('the batch msgbatch_1 is already pinned');
      expect(stub.retrieve).toHaveBeenCalledTimes(1);
    });

    it('release settles the pending batch at 0 and removes it', async () => {
      const stub = api({ create: createFails });
      await pendingRun(stub);
      expect(await main(['release', '--dir', dir], base)).toBe(0);
      expect(readState().batch).toBeUndefined();
      expect(readLedger(join(dir, 'ledger.json')).map(({ actual }) => actual)).toEqual([0, 0]);
      expect(existsSync(join(dir, 'ledger.lock'))).toBe(false);
    });

    it('release refuses a record that has a batch id', async () => {
      const stub = api({ statuses: ['in_progress'] });
      expect(await main(args(), stub.deps)).toBe(0);
      expect(await main(['release', '--dir', dir], base)).toBe(1);
      expect(lines.at(-1)).toContain('msgbatch_1');
      expect(readState().batch?.batchId).toBe('msgbatch_1');
      expect(readLedger(join(dir, 'ledger.json')).every(({ actual }) => actual === undefined)).toBe(true);
    });

    it('release without a record prints that nothing is pending and exits 0', async () => {
      mkdirSync(dir, { recursive: true });
      expect(await main(['release', '--dir', dir], base)).toBe(0);
      expect(lines).toEqual(['no batch is pending']);
    });

    it('release on a folder that does not exist prints that nothing is pending and exits 0', async () => {
      expect(await main(['release', '--dir', dir], base)).toBe(0);
      expect(lines).toEqual(['no batch is pending']);
      expect(existsSync(dir)).toBe(false);
    });

    it('release on a locked folder exits 1', async () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'ledger.lock'), '');
      expect(await main(['release', '--dir', dir], base)).toBe(1);
      expect(lines.join('\n')).toContain('when no run is active');
    });
  });

  describe('record', () => {
    const recordArgs = (ceiling = '10', ...extra: string[]) => ['record', '--key', keyPath, '--dir', dir, '--ceiling', ceiling, ...extra];

    const message = (): Recording['message'] =>
      ({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: JSON.stringify(seed('L01.json')) }],
        stop_reason: 'end_turn',
        stop_details: null,
        usage: { cache_creation_input_tokens: 0, cache_read_input_tokens: 0, input_tokens: 1000, output_tokens: 500 },
      }) as unknown as Recording['message'];

    const stubMessages = (failing: number[] = [], hook: (point: 'count' | 'final', index: number) => void = () => undefined) => {
      let calls = 0;
      let counts = 0;
      return () =>
        ({
          countTokens: async () => {
            hook('count', counts++);
            return { input_tokens: 1000 };
          },
          stream: () => {
            const index = calls++;
            const listeners: ((finished: Recording['message']) => void)[] = [];
            return {
              on: (event: string, listener: (finished: Recording['message']) => void) => {
                if (event === 'finalMessage') listeners.push(listener);
              },
              currentMessage: undefined,
              finalMessage: async () => {
                hook('final', index);
                if (failing.includes(index)) throw new Error('x');
                const finished = message();
                for (const listener of listeners) listener(finished);
                return finished;
              },
            };
          },
        }) as unknown as MessagesApi;
    };

    const files = (suffix: string): string[] =>
      readdirSync(golden, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith(suffix) && (suffix === '.expected.json' || !file.endsWith('.expected.json')))
        .sort();

    it('record on a locked folder exits 1 before any model call', async () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'ledger.lock'), '');
      expect(await main(recordArgs(), { ...base, messages: stubMessages(), golden })).toBe(1);
      expect(existsSync(golden)).toBe(false);
    });

    it('record writes a recording and an expected file per allowlisted model and section', async () => {
      expect(await main(recordArgs(), { ...base, messages: stubMessages(), golden })).toBe(0);
      expect(files('.json')).toHaveLength(9);
      expect(files('.expected.json')).toHaveLength(9);
      const version = loadPrompt(readFileSync(new URL('../../packages/pipeline/prompts/lesson.md', import.meta.url), 'utf8')).version;
      const [first] = files('.json');
      expect(JSON.parse(readFileSync(join(golden, first ?? ''), 'utf8'))).toMatchObject({ promptVersion: version, source: expect.any(String) });
      expect(readLedger(join(dir, 'ledger.json'))).toHaveLength(9);
      expect(lines.join('\n')).toContain('recorded 9, missing 0');
    });

    it('record with --source doc-private records only its section', async () => {
      expect(await main(recordArgs('10', '--source', 'doc-private'), { ...base, messages: stubMessages(), golden })).toBe(0);
      expect(files('.json')).toStrictEqual(
        readPipelineSettings()
          .allowlist.map((model) => `${model}/doc-private-L01.json`)
          .sort(),
      );
    });

    it('record with --out writes into that folder and not into the golden folder', async () => {
      const out = join(root, 'out');
      expect(await main(recordArgs('10', '--source', 'doc-private', '--out', out), { ...base, messages: stubMessages(), golden })).toBe(0);
      const written = readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.json'));
      const models = readPipelineSettings().allowlist;
      expect(written.sort()).toStrictEqual(
        models.flatMap((model) => [`${model}/doc-private-L01.expected.json`, `${model}/doc-private-L01.json`]).sort(),
      );
      expect(existsSync(golden)).toBe(false);
    });

    it('record writes no file for an api failure and goes on', async () => {
      expect(await main(recordArgs(), { ...base, messages: stubMessages([4]), golden })).toBe(0);
      expect(files('.json')).toHaveLength(8);
      expect(lines.join('\n')).toContain('no recording for');
      expect(lines.join('\n')).toContain('recorded 8, missing 1');
    });

    it('record stops on a refused reservation and keeps finished recordings', async () => {
      const prices = readPrices().models.get('Claude Haiku 5.5');
      if (prices === undefined) throw new Error('no Haiku prices');
      const ceiling = String(maxCost(prices, 1000, readPipelineSettings().maxTokens) * 1.1);
      expect(await main(recordArgs(ceiling), { ...base, messages: stubMessages(), golden })).toBe(2);
      expect(lines.join('\n')).toMatch(/remaining budget: \d+\.\d{4} USD/);
      expect(files('.json').length).toBeGreaterThanOrEqual(1);
    });

    it('record stops on a reserve error, keeps finished recordings and exits 1', async () => {
      const hook = (point: string, index: number) => {
        if (point === 'count' && index === 2) breakLedger();
      };
      expect(await main(recordArgs(), { ...base, messages: stubMessages([], hook), golden })).toBe(1);
      expect(files('.json')).toHaveLength(2);
      expect(lines.join('\n')).toContain('EISDIR');
    });

    it('record keeps the recording of a call whose settle fails and exits 1', async () => {
      const hook = (point: string, index: number) => {
        if (point === 'final' && index === 2) breakLedger();
      };
      expect(await main(recordArgs(), { ...base, messages: stubMessages([], hook), golden })).toBe(1);
      expect(files('.json')).toHaveLength(3);
      expect(files('.expected.json')).toHaveLength(3);
      expect(lines.join('\n')).toContain('EISDIR');
    });

    it('record into the same dir twice keeps both sets of ledger entries', async () => {
      const later = () => new Date('2026-11-24T23:30:01Z');
      expect(await main(recordArgs(), { ...base, messages: stubMessages(), golden })).toBe(0);
      expect(await main(recordArgs(), { ...base, now: later, messages: stubMessages(), golden })).toBe(0);
      expect(readLedger(join(dir, 'ledger.json'))).toHaveLength(18);
    });

    it('record with --source doc-private and --model claude-sonnet-5-5 records one file', async () => {
      const args = recordArgs('10', '--source', 'doc-private', '--model', 'claude-sonnet-5-5');
      expect(await main(args, { ...base, messages: stubMessages(), golden })).toBe(0);
      expect(files('.json')).toStrictEqual(['claude-sonnet-5-5/doc-private-L01.json']);
      expect(readLedger(join(dir, 'ledger.json'))).toHaveLength(1);
    });

    it('record rejects a model outside the allowlist', async () => {
      const stream = vi.fn();
      const messages = () => ({ countTokens: vi.fn(), stream }) as unknown as MessagesApi;
      expect(await main(recordArgs('10', '--model', 'claude-other'), { ...base, messages, golden })).toBe(1);
      expect(lines.join('\n')).toContain(`--model must be one of ${readPipelineSettings().allowlist.join(', ')}`);
      expect(stream).not.toHaveBeenCalled();
    });

    it('record rejects an unknown source', async () => {
      expect(await main(recordArgs('10', '--source', 'other'), { ...base, messages: stubMessages(), golden })).toBe(1);
      expect(lines.join('\n')).toContain('--source must be one of doc-flatten, doc-private');
    });

    it('record calls cost with the ceiling minus the spend and the ledger path', async () => {
      spend(0.5);
      const check = vi.fn((_estimate: number, _ledger: string) => 'run');
      expect(await main(recordArgs('10', '--source', 'doc-private'), { ...base, cost: check, messages: stubMessages(), golden })).toBe(0);
      expect(check.mock.calls).toEqual([[9.5, join(dir, 'ledger.json')]]);
    });

    it('record on an ask verdict logs it, makes no model call and exits 3', async () => {
      const stream = vi.fn();
      const messages = () => ({ countTokens: vi.fn(), stream }) as unknown as MessagesApi;
      const verdict = 'ask: the estimate 10.0000 USD is above 1.0000 USD. Ask the owner with the estimate.';
      expect(await main(recordArgs(), { ...base, cost: () => verdict, messages, golden })).toBe(3);
      expect(lines).toEqual([verdict, 'estimate 10 USD: ceiling 10 minus spent 0', 'after an owner answer, run again with --owner-approved']);
      expect(stream).not.toHaveBeenCalled();
      expect(existsSync(golden)).toBe(false);
    });

    it('record --owner-approved skips the cost check and records', async () => {
      const check = vi.fn(() => 'ask: x');
      expect(
        await main(recordArgs('10', '--source', 'doc-private', '--owner-approved'), { ...base, cost: check, messages: stubMessages(), golden }),
      ).toBe(0);
      expect(check).not.toHaveBeenCalled();
      expect(lines.join('\n')).toContain(`recorded ${readPipelineSettings().allowlist.length}, missing 0`);
    });

    it('record refuses an empty verdict with exit 3', async () => {
      expect(await main(recordArgs(), { ...base, cost: () => '', messages: stubMessages(), golden })).toBe(3);
      expect(existsSync(golden)).toBe(false);
    });

    it('record on a spent ceiling estimates 0, then the reservation refusal exits 2', async () => {
      spend(1.5);
      const check = vi.fn((_estimate: number, _ledger: string) => 'run');
      expect(await main(recordArgs('1'), { ...base, cost: check, messages: stubMessages(), golden })).toBe(2);
      expect(check.mock.calls[0]?.[0]).toBe(0);
      expect(lines.join('\n')).toContain('reservation refused');
    });

    it('record rounds the estimate to 4 decimals', async () => {
      spend(0.267);
      const check = vi.fn((_estimate: number, _ledger: string) => 'ask: x');
      expect(await main(recordArgs('1.267'), { ...base, cost: check, messages: stubMessages(), golden })).toBe(3);
      expect(check.mock.calls[0]?.[0]).toBe(1);
    });

    it('record without --key prints the usage', async () => {
      expect(await main(['record', '--dir', dir, '--ceiling', '10'], { ...base, golden })).toBe(1);
      expect(lines.join('\n')).toContain('record --key');
    });

    describe('--task', () => {
      type Params = { model: string; max_tokens: number; output_config: { effort: string; format: { schema: { properties: object } } } };

      const ANSWERS: Record<string, unknown> = {
        hint: { hint: 'h' },
        check: { verdict: 'correct', explanation: 'e', corrected: 'c' },
        explain: { memo: 'm', compare: 'c', examples: ['a', 'b', 'c'] },
        en: { en: 'w', example: 'e', note: 'n', accept: [] },
        items: { items: [{ key: 'k', sentence: 'a ___ b', answer: 'x', accept: [], native: 'n', explain: 'e' }] },
        level: { level: 'B1', reason: 'r' },
      };

      const reply = (text: string): Recording['message'] =>
        ({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'text', text }],
          stop_reason: 'end_turn',
          stop_details: null,
          usage: { cache_creation_input_tokens: 0, cache_read_input_tokens: 0, input_tokens: 1000, output_tokens: 500 },
        }) as unknown as Recording['message'];

      const stubTasks = (failing: number[] = []) => {
        const seen: Params[] = [];
        const stream = vi.fn((params: Params) => {
          const index = seen.push(params) - 1;
          const [first = ''] = Object.keys(params.output_config.format.schema.properties);
          const listeners: ((finished: Recording['message']) => void)[] = [];
          return {
            on: (event: string, listener: (finished: Recording['message']) => void) => {
              if (event === 'finalMessage') listeners.push(listener);
            },
            currentMessage: undefined,
            finalMessage: async () => {
              if (failing.includes(index)) throw new Error('x');
              const finished = reply(JSON.stringify(ANSWERS[first]));
              for (const listener of listeners) listener(finished);
              return finished;
            },
          };
        });
        const countTokens = vi.fn(async () => ({ input_tokens: 1000 }));
        return { seen, stream, countTokens, messages: () => ({ countTokens, stream }) as unknown as MessagesApi };
      };

      const taskArgs = (...extra: string[]) => recordArgs('10', '--task', ...extra);

      it('record --task all writes a recording and an expected file per class, case and model', async () => {
        const stub = stubTasks();
        expect(await main(taskArgs('all'), { ...base, messages: stub.messages, golden })).toBe(0);
        expect(files('.json')).toHaveLength(57);
        expect(files('.expected.json')).toHaveLength(57);
        expect(lines.at(-1)).toBe('recorded 57, missing 0');
        expect(readLedger(join(dir, 'ledger.json'))).toHaveLength(57);
      });

      it('record --task writes the recording and the replayed expected file', async () => {
        const stub = stubTasks();
        expect(await main(taskArgs('hint', '--model', 'claude-sonnet-5-5'), { ...base, messages: stub.messages, golden })).toBe(0);
        const version = loadPrompt(readFileSync(new URL('../../packages/pipeline/prompts/hint.md', import.meta.url), 'utf8')).version;
        const file = join(golden, 'claude-sonnet-5-5/hint-vocab.json');
        expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
          model: 'claude-sonnet-5-5',
          promptVersion: version,
          taskClass: 'hint',
          caseId: 'vocab',
          message: reply('{"hint":"h"}'),
        });
        expect(JSON.parse(readFileSync(join(golden, 'claude-sonnet-5-5/hint-vocab.expected.json'), 'utf8'))).toStrictEqual({
          kind: 'ok',
          answer: { hint: 'h' },
        });
      });

      it('record --task hint --model claude-sonnet-5-5 writes 5 recordings', async () => {
        const stub = stubTasks();
        expect(await main(taskArgs('hint', '--model', 'claude-sonnet-5-5'), { ...base, messages: stub.messages, golden })).toBe(0);
        expect(files('.json')).toStrictEqual(['cloze', 'fix', 'gap', 'translate', 'vocab'].map((id) => `claude-sonnet-5-5/hint-${id}.json`).sort());
        expect(lines.at(-1)).toBe('recorded 5, missing 0');
      });

      it('record --task sends the effort and max_tokens of the parameters rows', async () => {
        const stub = stubTasks();
        expect(await main(taskArgs('sentences', '--model', 'claude-haiku-5-5'), { ...base, messages: stub.messages, golden })).toBe(0);
        expect(stub.seen.map(({ model, max_tokens, output_config }) => [model, max_tokens, output_config.effort])).toStrictEqual([
          ['claude-haiku-5-5', 6000, 'medium'],
          ['claude-haiku-5-5', 6000, 'medium'],
        ]);
        const check = stubTasks();
        expect(
          await main(['record', '--key', keyPath, '--dir', join(root, 'other'), '--ceiling', '10', '--task', 'check'], {
            ...base,
            messages: check.messages,
            golden,
          }),
        ).toBe(0);
        expect(new Set(check.seen.map(({ max_tokens, output_config }) => `${max_tokens} ${output_config.effort}`))).toStrictEqual(
          new Set(['1000 low']),
        );
      });

      it('record --task other exits 1 and names the six classes', async () => {
        const stub = stubTasks();
        expect(await main(taskArgs('other'), { ...base, messages: stub.messages, golden })).toBe(1);
        expect(lines.join('\n')).toContain('hint, check, explain, word, sentences, level');
        expect(stub.stream).not.toHaveBeenCalled();
      });

      it('record --task with --source exits 1 before any model call', async () => {
        const stub = stubTasks();
        expect(await main(taskArgs('hint', '--source', 'doc-private'), { ...base, messages: stub.messages, golden })).toBe(1);
        expect(lines.join('\n')).toContain('--task and --source cannot be used together');
        expect(stub.stream).not.toHaveBeenCalled();
      });

      it('record --task writes no file for an api failure and counts it as missing', async () => {
        const stub = stubTasks([1]);
        expect(await main(taskArgs('hint', '--model', 'claude-haiku-5-5'), { ...base, messages: stub.messages, golden })).toBe(0);
        expect(files('.json')).toHaveLength(4);
        expect(lines.join('\n')).toMatch(/no recording for claude-haiku-5-5 hint \S+: api \S+/);
        expect(lines.at(-1)).toBe('recorded 4, missing 1');
      });

      it('record --task stops on a refused reservation and keeps the finished files', async () => {
        const prices = readPrices().models.get('Claude Haiku 5.5');
        if (prices === undefined) throw new Error('no Haiku prices');
        const stub = stubTasks();
        const ceiling = String(maxCost(prices, 1000, 1000) * 1.1);
        expect(
          await main(['record', '--key', keyPath, '--dir', dir, '--ceiling', ceiling, '--task', 'all'], { ...base, messages: stub.messages, golden }),
        ).toBe(2);
        expect(lines.join('\n')).toMatch(/remaining budget: \d+\.\d{4} USD/);
        expect(files('.json').length).toBeGreaterThanOrEqual(1);
        expect(files('.json').length).toBeLessThan(57);
        expect(files('.expected.json')).toHaveLength(files('.json').length);
      });

      it('record --task on an ask verdict makes no model call and exits 3', async () => {
        const stub = stubTasks();
        expect(await main(taskArgs('all'), { ...base, cost: () => 'ask: x', messages: stub.messages, golden })).toBe(3);
        expect(stub.countTokens).not.toHaveBeenCalled();
        expect(stub.stream).not.toHaveBeenCalled();
        expect(existsSync(golden)).toBe(false);
      });

      it('record --task --owner-approved skips the cost check', async () => {
        const check = vi.fn(() => 'ask: x');
        const stub = stubTasks();
        expect(await main(taskArgs('level', '--owner-approved'), { ...base, cost: check, messages: stub.messages, golden })).toBe(0);
        expect(check).not.toHaveBeenCalled();
        expect(lines.at(-1)).toBe('recorded 3, missing 0');
      });
    });
  });

  describe('measure', () => {
    const measureArgs = (ceiling = '10', ...extra: string[]) => ['measure', '--key', keyPath, '--dir', dir, '--ceiling', ceiling, ...extra];

    const hintCriteria = criteriaOf(readFileSync(new URL('./rubrics/hint.md', import.meta.url), 'utf8'));

    const reply = (text: string) => ({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      stop_details: null,
      usage: { cache_creation_input_tokens: 0, cache_read_input_tokens: 0, input_tokens: 1000, output_tokens: 500 },
    });

    const judged = (score: number) =>
      JSON.stringify({ scores: Object.fromEntries(hintCriteria.map((criterion) => [criterion, { reason: 'r', score }])) });

    const stubMeasure = (answer: (model: string) => string | Error) => {
      const countTokens = vi.fn(async () => ({ input_tokens: 1000 }));
      const stream = vi.fn((params: { model: string }) => ({
        on: () => undefined,
        currentMessage: undefined,
        finalMessage: async () => {
          const text = answer(params.model);
          if (text instanceof Error) throw text;
          return reply(text);
        },
      }));
      return { countTokens, stream, messages: () => ({ countTokens, stream }) as unknown as MessagesApi };
    };

    const passing = (model: string) => (model === 'claude-opus-5-5' ? judged(5) : '{"hint":"h"}');

    const resultOf = (taskClass: string): { rows: unknown[]; choice: unknown } =>
      JSON.parse(readFileSync(join(dir, 'results', `${taskClass}.json`), 'utf8')) as { rows: unknown[]; choice: unknown };

    it('measure without --key prints the usage', async () => {
      expect(await main(['measure', '--dir', dir, '--ceiling', '10'], base)).toBe(1);
      expect(lines.join('\n')).toContain('measure --key');
    });

    it('measure on an ask verdict logs it, makes no model call and exits 3', async () => {
      const stub = stubMeasure(passing);
      expect(await main(measureArgs(), { ...base, cost: () => 'ask: x', messages: stub.messages })).toBe(3);
      expect(stub.countTokens).not.toHaveBeenCalled();
      expect(stub.stream).not.toHaveBeenCalled();
      expect(existsSync(join(dir, 'results'))).toBe(false);
    });

    it('measure on a locked folder exits 1 before any model call', async () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'ledger.lock'), '');
      const stub = stubMeasure(passing);
      expect(await main(measureArgs(), { ...base, messages: stub.messages })).toBe(1);
      expect(stub.stream).not.toHaveBeenCalled();
    });

    it('measure --task hint writes only results/hint.json and logs the choice', async () => {
      const stub = stubMeasure(passing);
      expect(await main(measureArgs('10', '--task', 'hint'), { ...base, messages: stub.messages })).toBe(0);
      expect(readdirSync(join(dir, 'results'))).toEqual(['hint.json']);
      const { rows, choice } = resultOf('hint');
      expect(rows).toHaveLength(20);
      expect(choice).toMatchObject({ model: MODEL_IDS['Claude Haiku 5.5'], effort: 'low', maxTokens: 1000 });
      expect(lines.join('\n')).toMatch(/^hint: claude-haiku-5-5 low max_tokens 1000 mean cost \S+ USD mean input 1000 largest output 500$/m);
      expect(readLedger(join(dir, 'ledger.json')).length).toBeGreaterThan(0);
    });

    it('measure without --task covers all six classes', async () => {
      const stub = stubMeasure(() => '{}');
      expect(await main(measureArgs(), { ...base, messages: stub.messages })).toBe(0);
      expect(readdirSync(join(dir, 'results')).sort()).toEqual([
        'check.json',
        'explain.json',
        'hint.json',
        'level.json',
        'sentences.json',
        'word.json',
      ]);
    });

    it('measure --task report writes only results/report.json and logs the choice', async () => {
      const reportCriteria = criteriaOf(readFileSync(new URL('./rubrics/report.md', import.meta.url), 'utf8'));
      const judgedReport = JSON.stringify({ scores: Object.fromEntries(reportCriteria.map((criterion) => [criterion, { reason: 'r', score: 5 }])) });
      const answer = JSON.stringify({
        outcome: 'no-change',
        note: 'NATIVE: ok',
        diagnosis: 'The entry is correct.',
        items: [],
        exercises: [],
        word: null,
      });
      const stub = stubMeasure((model) => (model === 'claude-opus-5-5' ? judgedReport : answer));
      expect(await main(measureArgs('10', '--task', 'report'), { ...base, messages: stub.messages })).toBe(0);
      expect(readdirSync(join(dir, 'results'))).toEqual(['report.json']);
      const { rows, choice } = resultOf('report');
      expect(rows).toHaveLength(14);
      expect(choice).toMatchObject({ model: MODEL_IDS['Claude Sonnet 5.5'], effort: 'low', maxTokens: 1000 });
      expect(lines.join('\n')).toMatch(/^report: claude-sonnet-5-5 low max_tokens 1000 mean cost \S+ USD mean input 1000 largest output 500$/m);
    });

    it('measure with an unknown --task prints the valid classes and exits 1', async () => {
      const stub = stubMeasure(passing);
      expect(await main(measureArgs('10', '--task', 'nope'), { ...base, messages: stub.messages })).toBe(1);
      expect(lines.join('\n')).toContain('hint, check, explain, word, sentences, level, report');
      expect(stub.stream).not.toHaveBeenCalled();
    });

    it('measure logs that no configuration passes when every output fails its schema', async () => {
      const stub = stubMeasure(() => '{}');
      expect(await main(measureArgs('10', '--task', 'hint'), { ...base, messages: stub.messages })).toBe(0);
      expect(resultOf('hint').choice).toBeNull();
      expect(lines.join('\n')).toContain('hint: no configuration passes');
    });

    it('measure logs an incomplete class when a call fails with an api error', async () => {
      const stub = stubMeasure(() => new Error('reset'));
      expect(await main(measureArgs('10', '--task', 'hint'), { ...base, messages: stub.messages })).toBe(0);
      expect(resultOf('hint').choice).toBe('incomplete');
      expect(lines.join('\n')).toContain('hint: incomplete, run again with --task hint');
    });

    it('measure on a refused reservation writes the collected rows, marks the class incomplete and exits 2', async () => {
      const stub = stubMeasure(passing);
      expect(await main(measureArgs('0.1', '--task', 'hint'), { ...base, messages: stub.messages })).toBe(2);
      const { rows, choice } = resultOf('hint');
      expect(rows).toHaveLength(1);
      expect(choice).toBe('incomplete');
      expect(lines.join('\n')).toContain('reservation refused, remaining budget:');
    });

    it('measure stops at the first refused class and runs no later class', async () => {
      const stub = stubMeasure(passing);
      expect(await main(measureArgs('0.1'), { ...base, messages: stub.messages })).toBe(2);
      expect(readdirSync(join(dir, 'results'))).toEqual(['hint.json']);
    });

    it('measure calls cost with the ceiling minus the spend and the ledger path', async () => {
      spend(0.25);
      const check = vi.fn((_estimate: number, _ledger: string) => 'ask: x');
      expect(await main(measureArgs('1'), { ...base, cost: check, messages: stubMeasure(passing).messages })).toBe(3);
      expect(check.mock.calls[0]).toEqual([0.75, join(dir, 'ledger.json')]);
    });

    it('measure --owner-approved skips the cost check', async () => {
      const check = vi.fn((_estimate: number, _ledger: string) => 'ask: x');
      expect(
        await main(measureArgs('10', '--task', 'hint', '--owner-approved'), { ...base, cost: check, messages: stubMeasure(passing).messages }),
      ).toBe(0);
      expect(check).not.toHaveBeenCalled();
    });
  });
});

describe('flowCost', () => {
  const repositoryConfig = JSON.parse(readFileSync(new URL('../../flow.config.json', import.meta.url), 'utf8')) as { cost: object };
  const flowConfig = { ...repositoryConfig, cost: { ...repositoryConfig.cost, ledgers: 'no-such-ledgers', timeZone: 'Europe/Berlin' } };

  it('runs the flow CLI with XDG_CONFIG_HOME in a temp folder', () => {
    const home = process.env.XDG_CONFIG_HOME ?? '';
    expect(home).not.toBe('');
    expect(realpathSync(home).startsWith(realpathSync(tmpdir()))).toBe(true);
  });

  it('returns run under the run limit and an ask line above it', () => {
    const saved = Object.entries(process.env).filter(([name]) => name.startsWith('GIT_'));
    for (const [name] of saved) delete process.env[name];
    try {
      const repo = join(root, 'repo');
      spawnSync('git', ['init', '--quiet', repo]);
      writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(flowConfig));
      const ledger = join(repo, 'ledger.json');
      writeFileSync(ledger, '[]');
      expect(flowCost(repo)(0.9, ledger)).toBe('run');
      expect(flowCost(repo)(1.1, ledger)).toMatch(/^ask: /);
    } finally {
      Object.assign(process.env, Object.fromEntries(saved));
    }
  });

  it('reads the cost limits of a user file under the XDG_CONFIG_HOME of the caller', () => {
    const saved = Object.entries(process.env).filter(([name]) => name.startsWith('GIT_'));
    const xdg = process.env.XDG_CONFIG_HOME;
    for (const [name] of saved) delete process.env[name];
    try {
      const repo = join(root, 'repo');
      spawnSync('git', ['init', '--quiet', repo]);
      writeFileSync(join(repo, 'flow.config.json'), JSON.stringify(flowConfig));
      const ledger = join(repo, 'ledger.json');
      const id = `${new Date().toISOString().replace(/[-:.]/g, '')}-run`;
      writeFileSync(ledger, JSON.stringify([{ id, model: 'm', batch: false, reserved: 12, actual: 9.5 }]));
      expect(flowCost(repo)(0.9, ledger)).toMatch(/^wait: /);
      const home = join(root, 'home');
      mkdirSync(join(home, 'flow'), { recursive: true });
      writeFileSync(join(home, 'flow', 'config.json'), JSON.stringify({ cost: { dayLimit: 20 } }));
      process.env.XDG_CONFIG_HOME = home;
      expect(flowCost(repo)(0.9, ledger)).toBe('run');
    } finally {
      Object.assign(process.env, Object.fromEntries(saved));
      if (xdg === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = xdg;
    }
  });

  it('returns the cause when the flow CLI cannot start', () => {
    const error = new Error('spawnSync node ENOENT');
    expect(flowVerdict({ status: null, stdout: null as never, stderr: null as never, error })).toBe('spawnSync node ENOENT');
  });

  it('returns stdout on status 0 and stderr otherwise', () => {
    expect(flowVerdict({ status: 0, stdout: 'run\n', stderr: 'x' })).toBe('run');
    expect(flowVerdict({ status: 1, stdout: 'x', stderr: 'usage: y\n' })).toBe('usage: y');
  });
});
