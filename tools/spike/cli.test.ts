import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { APIError } from '@anthropic-ai/sdk';
import type { BatchesApi } from '@repentitor/pipeline/batch';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { readLedger } from '@repentitor/pipeline/ledger';
import { describe, expect, test, vi } from 'vitest';
import lessonSeed from '../../seed/L01.json' with { type: 'json' };
import { main } from './cli.ts';
import { loadInputs } from './load.ts';
import { MODELS } from './plan.ts';
import { readRecords, writeRecord } from './store.ts';

const PROMPT_TOKENS = 5000;
const USAGE = { input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 3000, cache_read_input_tokens: 4000 };
const NOW = () => new Date('2026-11-19T23:30:00Z');

const seed = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../seed/${name}`, import.meta.url), 'utf8'));

const seedDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'cli-'));
  writeFileSync(join(dir, 'doc-export.json'), JSON.stringify((seed('doc-flatten.json') as { doc: unknown }).doc));
  writeFileSync(join(dir, 'backup.json'), JSON.stringify(seed('legacy-export.json')));
  return dir;
};

const message = (): Anthropic.Message =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: MODELS.sonnet,
    content: [{ type: 'text', text: JSON.stringify({ ...lessonSeed, title: 'Lesson One' }) }],
    stop_reason: 'end_turn',
    stop_details: null,
    stop_sequence: null,
    usage: { ...USAGE, output_tokens_details: { thinking_tokens: 700 } },
  }) as unknown as Anthropic.Message;

const stub = (create: (...args: unknown[]) => Promise<Anthropic.Message> = async () => message()) => {
  const createMock = vi.fn(create);
  const countTokens = vi.fn(async () => ({ input_tokens: PROMPT_TOKENS }));
  return {
    api: {
      stream: (...args: unknown[]) => ({ finalMessage: () => (createMock as (...a: unknown[]) => Promise<Anthropic.Message>)(...args) }),
      countTokens,
    } as unknown as MessagesApi,
    create: createMock,
    countTokens,
  };
};

const stubBatches = () => {
  const create = vi.fn(async () => ({ id: 'msgbatch_1' }));
  const list = vi.fn(async () => ({
    data: [{ id: 'msgbatch_2', created_at: '2026-11-19T11:00:00Z', processing_status: 'in_progress' }],
  }));
  return { batches: { create, list } as unknown as BatchesApi, create, list };
};

const run = async (args: string[], deps: { api?: MessagesApi; batches?: BatchesApi } = {}) => {
  const lines: string[] = [];
  const code = await main(args, { ...deps, log: (line) => lines.push(line), now: NOW });
  return { code, out: lines.join('\n') };
};

const KEY = ['--key-file', '/nonexistent/key'];

describe('main', () => {
  test('check exits 0 on the seed export', async () => {
    const { code, out } = await run(['check', '--dir', seedDir()]);
    expect(code).toBe(0);
    expect(out).toContain('ok');
  });

  test('check exits 1 when a lesson of the backup has no section', async () => {
    const dir = seedDir();
    const backup = seed('legacy-export.json') as { lessons: { id: string }[] };
    writeFileSync(join(dir, 'backup.json'), JSON.stringify({ ...backup, lessons: [...backup.lessons, { ...backup.lessons[0], id: 'L99' }] }));
    const { code, out } = await run(['check', '--dir', dir]);
    expect(code).toBe(1);
    expect(out).toContain('L99');
  });

  test('check exits 1 and names a backup lesson that fails the schema', async () => {
    const dir = seedDir();
    const backup = seed('legacy-export.json') as { lessons: { id: string }[] };
    const [first, ...rest] = backup.lessons;
    writeFileSync(join(dir, 'backup.json'), JSON.stringify({ ...backup, lessons: [{ ...first, items: 'broken' }, ...rest] }));
    const { code, out } = await run(['check', '--dir', dir]);
    expect(code).toBe(1);
    expect(out).toContain('legacy failures: L01');
    expect(out).toContain('missing: -');
  });

  test('a paid command without --key-file exits 1 before any call', async () => {
    const { api, create, countTokens } = stub();
    const { code, out } = await run(['full', '--dir', seedDir()], { api });
    expect(code).toBe(1);
    expect(out).toContain('--key-file');
    expect(create).not.toHaveBeenCalled();
    expect(countTokens).not.toHaveBeenCalled();
  });

  test('an unknown command and a missing --dir exit 1', async () => {
    expect((await run(['bogus', '--dir', seedDir()])).code).toBe(1);
    expect((await run(['check'])).code).toBe(1);
    expect((await run([])).code).toBe(1);
    expect((await run(['check', '--dir', seedDir(), '--nope'])).code).toBe(1);
  });

  test('a ceiling that is not a number exits 1', async () => {
    const { api, create } = stub();
    expect((await run(['full', '--dir', seedDir(), ...KEY, '--ceiling', 'x'], { api })).code).toBe(1);
    expect(create).not.toHaveBeenCalled();
  });

  test('a ceiling above 22 exits 1 before any call', async () => {
    const { api, create, countTokens } = stub();
    const { code, out } = await run(['full', '--dir', seedDir(), ...KEY, '--ceiling', '23'], { api });
    expect(code).toBe(1);
    expect(out).toContain('the ceiling is at most 22 USD per docs/specs/pipeline-spike.md');
    expect(create).not.toHaveBeenCalled();
    expect(countTokens).not.toHaveBeenCalled();
  });

  test('a thrown value that is not an Error is logged as text', async () => {
    const lines: string[] = [];
    const now = (): Date => {
      throw 'plain text';
    };
    const code = await main(['check', '--dir', seedDir()], { log: (line) => lines.push(line), now });
    expect(code).toBe(1);
    expect(lines).toEqual(['plain text']);
  });

  test('full on the seed export with a stub api writes one record per section', async () => {
    const dir = seedDir();
    const { api, create } = stub();
    const { code } = await run(['full', '--dir', dir, ...KEY], { api });
    expect(code).toBe(0);
    expect(create).toHaveBeenCalledTimes(2);
    expect(
      readRecords(dir)
        .map((record) => record.id)
        .sort(),
    ).toEqual(['full-H01', 'full-L01']);
  });

  test('full and batch-collect fill the prompt version of the lesson prompt', async () => {
    const dir = seedDir();
    const { api } = stub();
    await run(['full', '--dir', dir, ...KEY], { api });
    const items = ['L01', 'H01'].map((custom_id) => ({ custom_id, result: { type: 'succeeded', message: message() } }));
    const batches = {
      ...stubBatches().batches,
      retrieve: vi.fn(async () => ({ id: 'msgbatch_1', processing_status: 'ended', created_at: NOW().toISOString(), ended_at: NOW().toISOString() })),
      results: vi.fn(async () =>
        (async function* () {
          yield* items;
        })(),
      ),
    } as unknown as BatchesApi;
    expect((await run(['batch-submit', '--dir', dir, ...KEY], { api, batches })).code).toBe(0);
    expect((await run(['batch-collect', '--dir', dir, ...KEY], { api, batches })).code).toBe(0);
    const { version } = loadInputs(dir).prompt;
    expect(readRecords(dir).map(({ id, promptVersion }) => [id, promptVersion])).toEqual([
      ['batch-H01', version],
      ['batch-L01', version],
      ['full-H01', version],
      ['full-L01', version],
    ]);
  });

  test('full exits 2 when the ceiling stops the run', async () => {
    const dir = seedDir();
    const { api, create } = stub();
    const { code, out } = await run(['full', '--dir', dir, ...KEY, '--ceiling', '0.0001'], { api });
    expect(code).toBe(2);
    expect(out).toContain('ceiling');
    expect(create).not.toHaveBeenCalled();
  });

  test('an unbilled-unknown error exits 1 with the reserved message', async () => {
    const { api } = stub(async () => {
      throw new Error('boom');
    });
    const { code, out } = await run(['full', '--dir', seedDir(), ...KEY], { api });
    expect(code).toBe(1);
    expect(out).toContain('stays reserved');
  });

  test('sweep runs the 18 planned calls', async () => {
    const dir = seedDir();
    const { api, create } = stub();
    expect((await run(['sweep', '--dir', dir, ...KEY], { api })).code).toBe(0);
    expect(create).toHaveBeenCalledTimes(18);
  });

  test('previous runs the sample sections that have a legacy lesson', async () => {
    const dir = seedDir();
    const { api, create } = stub();
    expect((await run(['previous', '--dir', dir, ...KEY], { api })).code).toBe(0);
    expect(create).toHaveBeenCalledTimes(2);
  });

  test('edits runs the planned calls of a stubbed api', async () => {
    const dir = seedDir();
    const { doc } = seed('doc-flatten.json') as { doc: unknown };
    writeFileSync(join(dir, 'previous-export.json'), JSON.stringify(doc).replace('Good morning', 'Good evening'));
    const { api, create } = stub();
    expect((await run(['edits', '--dir', dir, ...KEY], { api })).code).toBe(0);
    expect(create).toHaveBeenCalledTimes(3);
    expect(create.mock.calls[0]?.[0]).toMatchObject({ max_tokens: 32000 });
    expect(
      readRecords(dir)
        .map((record) => record.id)
        .sort(),
    ).toEqual(['edits-L01-legacy-1', 'edits-L01-legacy-2', 'edits-L01-legacy-3']);
  });

  test('judge plans from the stored sweep lesson records', async () => {
    const dir = seedDir();
    writeRecord(dir, {
      id: 'sweep-L01-haiku-low',
      run: 'sweep',
      sectionId: 'L01',
      kind: 'lesson',
      model: MODELS.haiku,
      effort: 'low',
      promptVersion: 1,
      usage: null,
      cost: 0,
      outcome: { kind: 'lesson', lesson: { ...lessonSeed, title: 'Lesson One' } as never, cleaned: false },
    });
    const { api, create } = stub();
    expect((await run(['judge', '--dir', dir, ...KEY], { api })).code).toBe(0);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toMatchObject({ model: MODELS.opus });
    expect(readRecords(dir).find((record) => record.id === 'judge-sweep-L01-haiku-low')?.judged).toBe('sweep-L01-haiku-low');
  });

  test('probe runs 3 low sweep calls of the shortest lesson and prints both projections', async () => {
    const dir = seedDir();
    const { api, create, countTokens } = stub();
    const { code, out } = await run(['probe', '--dir', dir, ...KEY], { api });
    expect(code).toBe(0);
    expect(create).toHaveBeenCalledTimes(3);
    expect(create.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
      expect.objectContaining({ model: MODELS.haiku }),
      expect.objectContaining({ model: MODELS.sonnet }),
      expect.objectContaining({ model: MODELS.opus }),
    ]);
    expect(
      readRecords(dir)
        .map((record) => record.id)
        .sort(),
    ).toEqual(['sweep-L01-haiku-low', 'sweep-L01-opus-low', 'sweep-L01-sonnet-low']);
    expect(out).toContain('schema accepted');
    expect(out).toMatch(/bound: \d+\.\d{4} USD/);
    expect(out).toMatch(/estimate \(floor: low effort, shortest lesson\): \d+\.\d{4} USD/);
    expect(out).toContain('Run project after full for a projection from measured outputs.');
    for (const name of ['full', 'batch', 'sweep', 'previous', 'judge', 'total']) expect(out).toContain(`${name} `);
    expect(countTokens.mock.calls.length).toBeGreaterThanOrEqual(2 + 2 + 18 + 2 + 18);
    expect(readLedger(join(dir, 'ledger.json')).length).toBe(3);
  });

  test('probe reports a rejected schema and exits 1', async () => {
    const { api } = stub(async () => {
      throw new APIError(
        400,
        { type: 'error', error: { type: 'invalid_request_error', message: 'pattern is not supported' } },
        undefined,
        new Headers(),
      );
    });
    const { code, out } = await run(['probe', '--dir', seedDir(), ...KEY], { api });
    expect(code).toBe(1);
    expect(out).toContain('rejected');
  });

  test('project makes no paid call and counts a stored call at its stored cost', async () => {
    const dir = seedDir();
    const { api, create } = stub();
    await run(['full', '--dir', dir, ...KEY], { api });
    create.mockClear();
    const { code, out } = await run(['project', '--dir', dir, ...KEY], { api });
    expect(code).toBe(0);
    expect(create).not.toHaveBeenCalled();
    const stored = readRecords(dir).reduce((total, record) => total + record.cost, 0);
    expect(out).toContain(`spent(ledger): ${stored.toFixed(4)} USD`);
    expect(out).toMatch(/full .*bound: [\d.]+ USD/);
    const full = /full .*bound: ([\d.]+) USD, estimate: ([\d.]+) USD/.exec(out);
    expect(Number(full?.[1])).toBeCloseTo(stored, 4);
    expect(Number(full?.[2])).toBeCloseTo(stored, 4);
  });

  test('project without --key-file exits 1', async () => {
    expect((await run(['project', '--dir', seedDir()])).code).toBe(1);
  });

  test('batch-submit creates the batch and batch-list prints batches', async () => {
    const dir = seedDir();
    const { api, create: createMessage } = stub();
    const { batches, create, list } = stubBatches();
    const submitted = await run(['batch-submit', '--dir', dir, ...KEY], { api, batches });
    expect(submitted.code).toBe(0);
    expect(create).toHaveBeenCalledTimes(1);
    expect(createMessage).not.toHaveBeenCalled();
    expect(existsSync(join(dir, 'batch.json'))).toBe(true);
    const listed = await run(['batch-list', '--dir', dir, ...KEY], { api, batches });
    expect(listed.code).toBe(0);
    expect(list).toHaveBeenCalledTimes(1);
    expect(listed.out).toContain('msgbatch_2');
  });

  test('batch-submit exits 2 when the ceiling stops it', async () => {
    const { api } = stub();
    const { batches, create } = stubBatches();
    const { code } = await run(['batch-submit', '--dir', seedDir(), ...KEY, '--ceiling', '0.0001'], { api, batches });
    expect(code).toBe(2);
    expect(create).not.toHaveBeenCalled();
  });

  test('batch-collect without a submitted batch exits 1', async () => {
    const { api } = stub();
    const { batches } = stubBatches();
    const { code, out } = await run(['batch-collect', '--dir', seedDir(), ...KEY], { api, batches });
    expect(code).toBe(1);
    expect(out).toContain('no batch is submitted');
  });

  test('report writes report.md and report.json', async () => {
    const dir = seedDir();
    const { api } = stub();
    await run(['full', '--dir', dir, ...KEY], { api });
    const failing = stub(async () => {
      throw new APIError(400, { type: 'error', error: { type: 'invalid_request_error', message: 'bad' } }, undefined, new Headers());
    });
    expect((await run(['previous', '--dir', dir, ...KEY], { api: failing.api })).code).toBe(1);
    const { code } = await run(['report', '--dir', dir, '--time-zone', 'Europe/Berlin']);
    expect(code).toBe(0);
    const text = readFileSync(join(dir, 'report.md'), 'utf8');
    expect(text).toContain('# Pipeline spike report');
    expect(text).toMatch(/\| previous-\w+ \| 1 \| 400 \| invalid_request_error \| no \|/);
    expect(text).toContain('from 0 of 2 Previous records');
    expect(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))).toHaveProperty('rows');
  });

  test('report without --time-zone exits 1', async () => {
    const dir = seedDir();
    expect((await run(['report', '--dir', dir])).code).toBe(1);
    expect(existsSync(join(dir, 'report.md'))).toBe(false);
  });
});
