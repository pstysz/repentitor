import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Lesson } from '@repentitor/core/lesson/schema';
import { describe, expect, test } from 'vitest';
import type { BatchReport } from './batch.ts';
import type { TokenUsage } from './client.ts';
import { estimateInactive, readSavingInputs } from './inactive.ts';
import { type Inputs, loadInputs } from './load.ts';
import { MODELS } from './plan.ts';
import { readPrices } from './prices.ts';
import { buildReport, renderReport } from './report.ts';
import { costOf } from './run.ts';
import { changedSectionCost, firstImportCost } from './shapes.ts';
import type { CallRecord } from './store.ts';

const BERLIN = 'Europe/Berlin';
const prices = readPrices();

const seed = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../seed/${name}`, import.meta.url), 'utf8')) as T;

const inputs: Inputs = (() => {
  const dir = mkdtempSync(join(tmpdir(), 'report-'));
  writeFileSync(join(dir, 'doc-export.json'), JSON.stringify(seed<{ doc: unknown }>('doc-flatten.json').doc));
  writeFileSync(join(dir, 'backup.json'), JSON.stringify(seed('legacy-export.json')));
  return loadInputs(dir);
})();

const legacyOf = (id: string): Lesson => {
  const lesson = inputs.legacy.get(id);
  if (lesson === undefined) throw new Error(`no legacy lesson ${id}`);
  return lesson;
};

const usage = (patch: Partial<TokenUsage> = {}): TokenUsage => ({
  input: 1000,
  output: 3000,
  cacheWrite: 4000,
  cacheRead: 0,
  thinking: 500,
  ...patch,
});

const sonnetCost = (value: TokenUsage): number => costOf(MODELS.sonnet, value, prices);

const record = (patch: Partial<CallRecord> & Pick<CallRecord, 'id'>): CallRecord => {
  const tokens = patch.usage === undefined ? usage() : patch.usage;
  return {
    run: 'full',
    sectionId: 'L01',
    kind: 'lesson',
    model: MODELS.sonnet,
    effort: 'high',
    usage: tokens,
    cost: tokens === null ? 0 : sonnetCost(tokens),
    outcome: { kind: 'lesson', lesson: legacyOf(patch.sectionId === 'H01' ? 'H01' : 'L01') },
    ...patch,
  };
};

const ledger = [{ id: 'a', model: MODELS.sonnet, batch: false, reserved: 1, actual: 0.5 }];

const build = (records: CallRecord[], batch: BatchReport | null = null) =>
  buildReport({ records, batch, inputs, prices, timeZone: BERLIN, promptVersion: 1, ledger });

const fullRecords = (): CallRecord[] => [
  record({ id: 'full-L01', sectionId: 'L01', kind: 'lesson', usage: usage({ input: 1000, output: 4000, cacheWrite: 4000, thinking: 1000 }) }),
  record({
    id: 'full-H01',
    sectionId: 'H01',
    kind: 'homework',
    usage: usage({ input: 2000, output: 6000, cacheWrite: 0, cacheRead: 4000, thinking: 3000 }),
  }),
];

const usagesOf = (records: CallRecord[]): TokenUsage[] => records.flatMap((entry) => (entry.usage === null ? [] : [entry.usage]));

describe('buildReport', () => {
  test('aggregates split lesson and homework', () => {
    const { aggregates } = build(fullRecords());
    const lesson = aggregates.find((group) => group.kind === 'lesson');
    const homework = aggregates.find((group) => group.kind === 'homework');
    expect(aggregates).toHaveLength(2);
    expect(lesson).toMatchObject({
      run: 'full',
      model: MODELS.sonnet,
      effort: 'high',
      calls: 1,
      meanInput: 5000,
      meanOutput: 4000,
      meanThinking: 1000,
    });
    expect(homework).toMatchObject({ calls: 1, meanInput: 6000, meanOutput: 6000, meanThinking: 3000 });
    expect(lesson?.meanCost).toBeCloseTo(sonnetCost(usage({ input: 1000, output: 4000, cacheWrite: 4000, thinking: 1000 })), 12);
    expect(lesson?.estimate).toEqual({ input: 5000, output: 4000, cost: 0.05 });
  });

  test('the estimate follows the model of the group and is absent for the judge', () => {
    const records = [
      record({ id: 'sweep-L01-haiku-low', run: 'sweep', model: MODELS.haiku, effort: 'low' }),
      record({ id: 'sweep-L01-opus-low', run: 'sweep', model: MODELS.opus, effort: 'low' }),
      record({ id: 'judge-sweep-L01-opus-low', run: 'judge', model: MODELS.opus, effort: 'medium', outcome: { kind: 'scores', scores: {} } }),
    ];
    const costs = build(records).aggregates.map((group) => [group.run, group.model, group.estimate?.cost ?? null]);
    expect(costs).toEqual([
      ['sweep', MODELS.haiku, 0.003],
      ['sweep', MODELS.opus, 0.1],
      ['judge', MODELS.opus, null],
    ]);
  });

  test('the changed section cost prices a cold cache write', () => {
    const previous = [
      record({ id: 'previous-L01', run: 'previous', sectionId: 'L01', usage: usage({ cacheWrite: 0, cacheRead: 4000 }) }),
      record({
        id: 'previous-H01',
        run: 'previous',
        sectionId: 'H01',
        kind: 'homework',
        usage: usage({ input: 2000, cacheWrite: 4000, cacheRead: 0 }),
      }),
    ];
    const expected = usagesOf(previous).map((value) => changedSectionCost(value, sonnetCost));
    const mean = expected.reduce((sum, value) => sum + value, 0) / expected.length;
    const { shapes } = build(previous);
    expect(shapes.changedSectionMean).toBeCloseTo(mean, 12);
    expect(shapes.changedSectionMean).toBeGreaterThan(previous.reduce((sum, entry) => sum + entry.cost, 0) / 2);
  });

  test('the first import prices the full run usages', () => {
    const records = fullRecords();
    expect(build(records).shapes.firstImport).toBeCloseTo(firstImportCost(usagesOf(records), sonnetCost), 12);
  });

  test('a failure class is counted and has no quality counts', () => {
    const records = [
      record({ id: 'full-L01', outcome: { kind: 'truncated', outputTokens: 16000, thinkingTokens: 9000 } }),
      record({ id: 'full-H01', sectionId: 'H01', kind: 'homework', outcome: { kind: 'schema', paths: ['items.0.id'] } }),
      record({ id: 'previous-L01', run: 'previous', outcome: { kind: 'truncated', outputTokens: 16000, thinkingTokens: null } }),
    ];
    const report = build(records);
    expect(report.failures).toEqual({ truncated: 2, schema: 1 });
    expect(report.rows.map((row) => row.failure)).toEqual(['truncated', 'schema', 'truncated']);
    expect(report.rows.every((row) => row.quality === null && row.kept === null)).toBe(true);
  });

  test('a lesson has quality counts against its legacy lesson and no failure class', () => {
    const legacy = legacyOf('L01');
    const candidate: Lesson = { ...legacy, items: legacy.items.slice(1) };
    const [row] = build([record({ id: 'full-L01', outcome: { kind: 'lesson', lesson: candidate } })]).rows;
    expect(row?.failure).toBeNull();
    expect(row?.quality?.legacy.items).toBe(legacy.items.length);
    expect(row?.quality?.candidate.items).toBe(legacy.items.length - 1);
    expect(row?.kept).toBeNull();
  });

  test('a previous lesson counts the kept ids', () => {
    const legacy = legacyOf('L01');
    const candidate: Lesson = { ...legacy, items: legacy.items.slice(1), exercises: [] };
    const [row] = build([record({ id: 'previous-L01', run: 'previous', outcome: { kind: 'lesson', lesson: candidate } })]).rows;
    expect(row?.kept).toEqual({
      items: { kept: legacy.items.length - 1, previous: legacy.items.length },
      exercises: { kept: 0, previous: legacy.exercises.length },
    });
  });

  test('judge scores attach to the sweep row without the reasons', () => {
    const records = [
      record({ id: 'sweep-L01-opus-low', run: 'sweep', model: MODELS.opus, effort: 'low' }),
      record({
        id: 'judge-sweep-L01-opus-low',
        run: 'judge',
        model: MODELS.opus,
        effort: 'medium',
        judged: 'sweep-L01-opus-low',
        outcome: { kind: 'scores', scores: { capitals: { reason: 'SECRET REASON', score: 4 }, noPersonalContent: { reason: 'x', score: 5 } } },
      }),
    ];
    const report = build(records);
    expect(report.rows.find((row) => row.id === 'sweep-L01-opus-low')?.scores).toEqual({ capitals: 4, noPersonalContent: 5 });
    expect(report.rows.find((row) => row.id === 'judge-sweep-L01-opus-low')?.failure).toBeNull();
    expect(renderReport(report)).not.toContain('SECRET REASON');
  });

  test('a failed judge call has a failure class', () => {
    const records = [record({ id: 'judge-x', run: 'judge', outcome: { kind: 'schema', paths: ['scores'] }, judged: 'sweep-x' })];
    expect(build(records).failures).toEqual({ schema: 1 });
  });

  test('the cache read total of the full run is flagged when it is zero', () => {
    expect(build(fullRecords()).cache).toEqual({ fullRecords: 2, fullCacheRead: 4000, cacheReadZero: false });
    const cold = [record({ id: 'full-L01', usage: usage({ cacheRead: 0 }) })];
    expect(build(cold).cache.cacheReadZero).toBe(true);
    expect(build([]).cache.cacheReadZero).toBe(false);
  });

  test('the largest output is the largest of the lesson calls', () => {
    const records = [
      ...fullRecords(),
      record({ id: 'judge-big', run: 'judge', usage: usage({ output: 9000, thinking: 100 }), outcome: { kind: 'scores', scores: {} } }),
    ];
    expect(build(records).largestOutput).toEqual({ id: 'full-H01', output: 6000, thinking: 3000 });
    expect(build([]).largestOutput).toBeNull();
  });

  test('the code field differences are counted per field', () => {
    const records = [
      record({ id: 'full-L01', differed: ['title', 'order'] }),
      record({ id: 'full-H01', sectionId: 'H01', kind: 'homework', differed: ['title'] }),
      record({ id: 'previous-L01', run: 'previous', differed: [] }),
      record({ id: 'sweep-x', run: 'sweep', outcome: { kind: 'schema', paths: [] } }),
    ];
    expect(build(records).codeFields).toEqual({ title: 2, order: 1 });
  });

  test('the batch figures and the spend come through', () => {
    const batch: BatchReport = { results: [], expired: ['L02'], runTimeMs: 120000, cost: 0.4, cacheWriteTokens: 10, cacheReadTokens: 20 };
    const report = build([], batch);
    expect(report.batch).toEqual({ cost: 0.4, runTimeMs: 120000, expired: ['L02'], cacheWriteTokens: 10, cacheReadTokens: 20 });
    expect(build([]).batch).toBeNull();
    expect(report.spend).toBe(0.5);
    expect(report.promptVersion).toBe(1);
  });

  test('the inactive estimate uses the mean changed section cost and is null without a Previous lesson', () => {
    const previous = [record({ id: 'previous-L01', run: 'previous' })];
    const mean = build(previous).shapes.changedSectionMean as number;
    expect(build(previous).inactive).toEqual(estimateInactive(inputs.backup, BERLIN, mean, readSavingInputs()));
    expect(build(fullRecords()).inactive).toBeNull();
    expect(build(fullRecords()).shapes.changedSectionMean).toBeNull();
  });

  test('the report names the judge bias', () => {
    expect(build([]).judgeBias).toContain('Opus judges Opus');
  });

  test('a record of a section outside the split is rejected', () => {
    expect(() => build([record({ id: 'full-L99', sectionId: 'L99' })])).toThrow('L99');
  });
});

describe('renderReport', () => {
  const rendered = (): string => {
    const records = [
      ...fullRecords(),
      record({ id: 'previous-L01', run: 'previous' }),
      record({ id: 'sweep-L01-opus-low', run: 'sweep', model: MODELS.opus, effort: 'low' }),
      record({ id: 'full-X', outcome: { kind: 'truncated', outputTokens: 16000, thinkingTokens: null } }),
      record({
        id: 'judge-sweep-L01-opus-low',
        run: 'judge',
        model: MODELS.opus,
        effort: 'medium',
        judged: 'sweep-L01-opus-low',
        outcome: { kind: 'scores', scores: { capitals: { reason: 'a reason', score: 3 } } },
      }),
    ];
    return renderReport(build(records, { results: [], expired: [], runTimeMs: 60000, cost: 0.3, cacheWriteTokens: 1, cacheReadTokens: 2 }));
  };

  test('the report holds no section text', () => {
    const text = rendered();
    for (const section of inputs.allSections) {
      for (const line of section.text.split('\n').filter((candidate) => candidate.trim().length >= 8)) expect(text).not.toContain(line);
    }
  });

  test('the report holds no lesson content or legacy text', () => {
    const text = rendered();
    const lesson = legacyOf('L01');
    expect(text).not.toContain(lesson.title);
    for (const item of lesson.items) if ('full' in item && typeof item.full === 'string') expect(text).not.toContain(item.full);
  });

  test('the report gives Markdown tables with the section ids', () => {
    const text = rendered();
    expect(text).toContain('| full-L01 |');
    expect(text).toContain('| id | run |');
    expect(text).toContain('Opus judges Opus');
    expect(text).toContain('USD');
  });
});
