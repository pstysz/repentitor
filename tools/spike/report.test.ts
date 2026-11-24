import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Lesson } from '@repentitor/core/lesson/schema';
import type { BatchReport } from '@repentitor/pipeline/batch';
import type { TokenUsage } from '@repentitor/pipeline/client';
import { readPrices } from '@repentitor/pipeline/prices';
import { describe, expect, test } from 'vitest';
import { estimateInactive, readSavingInputs } from './inactive.ts';
import { type Inputs, type loadEdits, loadInputs } from './load.ts';
import { MODELS } from './plan.ts';
import { buildReport, parseFirstImportSections, readFirstImportSections, renderReport } from './report.ts';
import { costOf } from './run.ts';
import { changedSectionCost, cold, firstImportCost } from './shapes.ts';
import type { CallRecord, ErrorRecord } from './store.ts';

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
    promptVersion: 1,
    usage: tokens,
    cost: tokens === null ? 0 : sonnetCost(tokens),
    outcome: { kind: 'lesson', lesson: legacyOf(patch.sectionId === 'H01' ? 'H01' : 'L01'), cleaned: false },
    ...patch,
  };
};

const ledger = [{ id: 'a', model: MODELS.sonnet, batch: false, reserved: 1, actual: 0.5 }];

const build = (
  records: CallRecord[],
  batch: BatchReport | null = null,
  patch: { errors?: ErrorRecord[]; inputs?: Inputs; edits?: Pick<ReturnType<typeof loadEdits>, 'previous'> } = {},
) => buildReport({ records, batch, inputs, prices, timeZone: BERLIN, ledger, errors: [], previousPlanned: 2, ...patch });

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
    const { shapes } = build(records);
    expect(shapes.firstImport).toBeCloseTo(firstImportCost([...usagesOf(records)].reverse(), sonnetCost), 12);
    expect(shapes.firstImportSections).toBe(2);
  });

  test('the first import prices every billed full record of the 20 sections with the highest order', () => {
    const sections = Array.from({ length: 12 }, (_, index) => index + 1).flatMap((number) =>
      (['lesson', 'homework'] as const).map((kind) => ({ id: `${kind === 'lesson' ? 'L' : 'H'}${number}`, kind, number, text: 'x', chars: 1 })),
    );
    const many: Inputs = { ...inputs, sections, allSections: sections };
    const records = sections.map((section, index) =>
      record({
        id: `full-${section.id}`,
        sectionId: section.id,
        kind: section.kind,
        usage: section.id === 'L11' ? null : usage({ input: 100 * (index + 1), cacheWrite: 0, cacheRead: 4000 + 100 * index }),
        ...(section.id === 'H12' ? { outcome: { kind: 'truncated', outputTokens: 16000, thinkingTokens: null } as const } : {}),
        ...(section.id === 'L11' ? { outcome: { kind: 'api', type: 'overloaded_error' } as const } : {}),
      }),
    );
    const expected = [...records]
      .reverse()
      .slice(0, 20)
      .filter((entry) => entry.usage !== null);
    const report = build(records, null, { inputs: many });
    expect(expected.map((entry) => entry.sectionId).slice(0, 3)).toEqual(['H12', 'L12', 'H11']);
    expect(expected.map((entry) => entry.sectionId)).not.toContain('H2');
    expect(report.shapes.firstImportSections).toBe(19);
    expect(report.shapes.firstImport).toBeCloseTo(firstImportCost(usagesOf(expected), sonnetCost), 12);
    expect(renderReport(report)).toContain('measured on 19 of 20 sections');
  });

  test('the full run gives its total and its uncached cost', () => {
    const records = [...fullRecords(), record({ id: 'full-X', outcome: { kind: 'api', type: 'expired' }, usage: null })];
    const uncached = usagesOf(records)
      .map((value) => sonnetCost({ ...value, input: value.input + value.cacheWrite + value.cacheRead, cacheWrite: 0, cacheRead: 0 }))
      .reduce((sum, value) => sum + value, 0);
    const { cache } = build(records);
    expect(cache.fullCost).toBeCloseTo(
      records.reduce((sum, entry) => sum + entry.cost, 0),
      12,
    );
    expect(cache.fullUncachedCost).toBeCloseTo(uncached, 12);
    expect(cache.fullUncachedCost).not.toBeCloseTo(cache.fullCost, 6);
    const text = renderReport(build(records));
    expect(text).toContain(`Full run cost: ${cache.fullCost.toFixed(4)} USD. Without cache: ${cache.fullUncachedCost.toFixed(4)} USD.`);
  });

  test('a sweep group gives the mean judge score per criterion and the scored count', () => {
    const judge = (judged: string, capitals: 1 | 2 | 3 | 4 | 5, extra = {}): CallRecord =>
      record({
        id: `judge-${judged}`,
        run: 'judge',
        model: MODELS.opus,
        effort: 'medium',
        judged,
        outcome: { kind: 'scores', scores: { capitals: { reason: 'r', score: capitals }, ...extra } },
      });
    const records = [
      record({ id: 'sweep-L01-opus-low', run: 'sweep', model: MODELS.opus, effort: 'low' }),
      record({ id: 'sweep-L01b-opus-low', run: 'sweep', model: MODELS.opus, effort: 'low' }),
      record({ id: 'sweep-L01c-opus-low', run: 'sweep', model: MODELS.opus, effort: 'low' }),
      record({ id: 'sweep-L01-haiku-low', run: 'sweep', model: MODELS.haiku, effort: 'low' }),
      judge('sweep-L01-opus-low', 4, { noPersonalContent: { reason: 'r', score: 5 } }),
      judge('sweep-L01b-opus-low', 2),
    ];
    const groups = build(records).aggregates;
    const opus = groups.find((group) => group.run === 'sweep' && group.model === MODELS.opus);
    expect(opus?.judge).toEqual({ scored: 2, means: { capitals: 3, noPersonalContent: 5 } });
    expect(groups.find((group) => group.run === 'sweep' && group.model === MODELS.haiku)?.judge).toEqual({ scored: 0, means: {} });
    expect(groups.find((group) => group.run === 'judge')?.judge).toBeNull();
    const text = renderReport(build(records));
    expect(text).toContain(`| lesson | ${MODELS.opus} | low | 2 | 3.0 | - | - | - | - | 5.0 |`);
  });

  test('sweep and previous groups price a cold cache, full and batch keep the actual cost', () => {
    const warm = usage({ cacheWrite: 0, cacheRead: 4000 });
    const records = [
      record({ id: 'sweep-L01-sonnet-low', run: 'sweep', effort: 'low', usage: warm }),
      record({ id: 'previous-L01', run: 'previous', usage: warm }),
      record({ id: 'full-L01', usage: warm, cost: 0.123 }),
      record({ id: 'batch-L01', run: 'batch', usage: warm, cost: 0.045 }),
    ];
    const groups = build(records).aggregates;
    const of = (run: string) => groups.find((group) => group.run === run);
    expect(of('sweep')).toMatchObject({ meanCost: expect.closeTo(sonnetCost(cold(warm)), 12), coldCache: true });
    expect(of('previous')).toMatchObject({ meanCost: expect.closeTo(sonnetCost(cold(warm)), 12), coldCache: true });
    expect(of('full')).toMatchObject({ meanCost: 0.123, coldCache: false });
    expect(of('batch')).toMatchObject({ meanCost: 0.045, coldCache: false });
    const text = renderReport(build(records));
    expect(text).toContain('| mean cost | mean cost (cold cache) |');
    expect(text).toContain(`| batch | lesson | ${MODELS.sonnet} | high | 1 | 5000 | 3000 | 500 | 0.0450 USD | - |`);
    expect(text).toContain(`| sweep | lesson | ${MODELS.sonnet} | low | 1 | 5000 | 3000 | 500 | - | ${sonnetCost(cold(warm)).toFixed(4)} USD |`);
  });

  test('the changed section mean and the inactive estimate use every billed Previous record', () => {
    const truncated = { kind: 'truncated', outputTokens: 16000, thinkingTokens: null } as const;
    const previous = [
      record({ id: 'previous-L01', run: 'previous' }),
      record({ id: 'previous-H01', run: 'previous', sectionId: 'H01', usage: usage({ output: 16000 }), outcome: truncated }),
      record({ id: 'previous-L02', run: 'previous', outcome: { kind: 'api', type: 'overloaded_error' }, usage: null }),
    ];
    const report = build(previous);
    const costs = usagesOf(previous).map((value) => changedSectionCost(value, sonnetCost));
    expect(report.shapes).toMatchObject({ previousRecords: 2, previousPlanned: 2 });
    expect(report.shapes.changedSectionMean).toBeCloseTo(costs.reduce((sum, value) => sum + value, 0) / 2, 12);
    const text = renderReport(report);
    expect(text).toMatch(/One changed section on a cold cache at Sonnet prices: [\d.]+ USD, from 2 of 2 Previous records\./);
    expect(text).toContain('The estimate uses 2 of 2 Previous records.');
  });

  test('the report lists the prompt versions and warns on more than one', () => {
    const one = build(fullRecords());
    expect(one.promptVersions).toEqual([1]);
    expect(renderReport(one)).toContain('Prompt versions: 1.');
    expect(renderReport(one)).not.toContain('Warning');
    const mixed = build([...fullRecords(), record({ id: 'previous-L01', run: 'previous', promptVersion: 2 })]);
    expect(mixed.promptVersions).toEqual([1, 2]);
    expect(renderReport(mixed)).toContain('Prompt versions: 1, 2. Warning: the records come from more than one prompt version.');
  });

  test('a failure row gives its cause and the failures table lists it', () => {
    const records = [
      record({ id: 'full-L01', outcome: { kind: 'refusal', category: 'cyber' } }),
      record({ id: 'full-L02', outcome: { kind: 'stopped', stopReason: 'pause_turn' } }),
      record({ id: 'full-L03', outcome: { kind: 'schema', paths: ['items.0.id', 'title'] } }),
      record({ id: 'full-L04', outcome: { kind: 'truncated', outputTokens: 16000, thinkingTokens: 9000 } }),
      record({ id: 'full-L05', outcome: { kind: 'api', type: 'overloaded_error' }, usage: null }),
      record({ id: 'full-L06', outcome: { kind: 'refusal', category: null } }),
      record({ id: 'full-L07' }),
    ];
    const report = build(records);
    expect(report.rows.map((row) => row.cause)).toEqual([
      'category cyber',
      'stop reason pause_turn',
      'paths items.0.id, title',
      'output 16000, thinking 9000',
      'type overloaded_error',
      'category -',
      null,
    ]);
    const text = renderReport(report);
    expect(text).toContain('| id | class | cause |');
    expect(text).toContain('| full-L03 | schema | paths items.0.id, title |');
    expect(text).toContain('| full-L04 | truncated | output 16000, thinking 9000 |');
  });

  test('a schema cause gives the paths and the raw paths', () => {
    const report = build([
      record({ id: 'full-L01', outcome: { kind: 'schema', paths: ['items.0.answer'], rawPaths: ['items.0.en', 'items.0.answer'] } }),
    ]);
    expect(report.rows[0]?.cause).toBe('paths items.0.answer. raw paths items.0.en, items.0.answer');
    expect(renderReport(report)).toContain('| full-L01 | schema | paths items.0.answer. raw paths items.0.en, items.0.answer |');
  });

  test('the API errors are listed without their message', () => {
    const errors: ErrorRecord[] = [
      {
        id: 'full-L01',
        attempt: 1,
        status: 400,
        type: 'invalid_request_error',
        message: 'SECRET MESSAGE',
        reserved: false,
        at: '2026-11-19T09:00:00.000Z',
      },
      {
        id: 'full-L02',
        attempt: 2,
        status: null,
        type: 'APIConnectionError',
        message: 'SECRET MESSAGE',
        reserved: true,
        at: '2026-11-19T09:01:00.000Z',
      },
    ];
    const report = build([], null, { errors });
    expect(report.apiErrors).toEqual([
      { id: 'full-L01', attempt: 1, status: 400, type: 'invalid_request_error', reserved: false },
      { id: 'full-L02', attempt: 2, status: null, type: 'APIConnectionError', reserved: true },
    ]);
    const text = renderReport(report);
    expect(text).toContain('| id | attempt | status | type | reserved |');
    expect(text).toContain('| full-L01 | 1 | 400 | invalid_request_error | no |');
    expect(text).toContain('| full-L02 | 2 | - | APIConnectionError | yes |');
    expect(text).not.toContain('SECRET MESSAGE');
    expect(JSON.stringify(report)).not.toContain('SECRET MESSAGE');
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

  test('the report counts cleaned lessons apart', () => {
    const cleaned = { kind: 'lesson', lesson: legacyOf('L01'), cleaned: true } as const;
    const records = [
      record({ id: 'full-A' }),
      record({ id: 'full-B', outcome: cleaned }),
      record({ id: 'full-C', outcome: { kind: 'schema', paths: ['items.0.answer'], rawPaths: ['items.0', 'items.0.answer'] } }),
      record({ id: 'full-D', outcome: { kind: 'api', type: 'expired' }, usage: null }),
      record({ id: 'previous-L01', run: 'previous', outcome: cleaned }),
      record({ id: 'judge-x', run: 'judge', judged: 'full-A', outcome: { kind: 'scores', scores: {} } }),
    ];
    const report = build(records);
    expect(report.passes).toEqual([
      { run: 'full', raw: 1, cleaned: 1, failed: 2 },
      { run: 'previous', raw: 0, cleaned: 1, failed: 0 },
    ]);
    expect(report.rows.find((row) => row.id === 'full-B')).toMatchObject({ failure: null, quality: expect.any(Object) });
    expect(report.aggregates.map((group) => [group.run, group.cleaned])).toEqual([
      ['full', 1],
      ['previous', 1],
      ['judge', 0],
    ]);
    const text = renderReport(report);
    expect(text).toContain('| run | raw pass | pass after cleanup | fail |');
    expect(text).toContain('| full | 1 | 1 | 2 |');
    expect(text).toContain('| previous | 0 | 1 | 0 |');
    expect(text).toContain('| mean cost (cold cache) | ADR 0005 cost | cleaned |');
  });

  test('a lesson has quality counts against its legacy lesson and no failure class', () => {
    const legacy = legacyOf('L01');
    const candidate: Lesson = { ...legacy, items: legacy.items.slice(1) };
    const [row] = build([record({ id: 'full-L01', outcome: { kind: 'lesson', lesson: candidate, cleaned: false } })]).rows;
    expect(row?.failure).toBeNull();
    expect(row?.quality?.legacy.items).toBe(legacy.items.length);
    expect(row?.quality?.candidate.items).toBe(legacy.items.length - 1);
    expect(row?.kept).toBeNull();
  });

  test('a previous lesson counts the kept ids', () => {
    const legacy = legacyOf('L01');
    const candidate: Lesson = { ...legacy, items: legacy.items.slice(1), exercises: [] };
    const [row] = build([record({ id: 'previous-L01', run: 'previous', outcome: { kind: 'lesson', lesson: candidate, cleaned: false } })]).rows;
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
    expect(build(fullRecords()).cache).toMatchObject({ fullRecords: 2, fullCacheRead: 4000, cacheReadZero: false });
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

describe('first import size', () => {
  test('the first import size is read from parameters.md', () => {
    expect(readFirstImportSections()).toBe(20);
    expect(parseFirstImportSections('| First import size | the 7 most recent sections | 2026-11-05 |')).toBe(7);
  });

  test('a missing or unreadable first import row throws', () => {
    expect(() => parseFirstImportSections('| Other row | the 7 most recent sections |')).toThrow('First import size');
    expect(() => parseFirstImportSections('| First import size | every section |')).toThrow('First import size');
  });
});

describe('renderReport', () => {
  const rendered = (): string => {
    const records = [
      ...fullRecords(),
      record({ id: 'previous-L01', run: 'previous' }),
      record({ id: 'sweep-L01-opus-low', run: 'sweep', model: MODELS.opus, effort: 'low' }),
      record({ id: 'full-X', outcome: { kind: 'truncated', outputTokens: 16000, thinkingTokens: null } }),
      record({ id: 'full-R', outcome: { kind: 'refusal', category: 'cyber' } }),
      record({ id: 'full-S', outcome: { kind: 'stopped', stopReason: 'pause_turn' } }),
      record({ id: 'full-P', outcome: { kind: 'schema', paths: ['items.0.id'] } }),
      record({ id: 'full-A', outcome: { kind: 'api', type: 'expired' }, usage: null }),
      record({
        id: 'judge-sweep-L01-opus-low',
        run: 'judge',
        model: MODELS.opus,
        effort: 'medium',
        judged: 'sweep-L01-opus-low',
        outcome: { kind: 'scores', scores: { capitals: { reason: 'a reason', score: 3 } } },
      }),
    ];
    const errors: ErrorRecord[] = [
      { id: 'full-L01', attempt: 1, status: 400, type: 'invalid_request_error', message: 'stub', reserved: false, at: '2026-11-19T09:00:00.000Z' },
    ];
    return renderReport(
      build(records, { results: [], expired: [], runTimeMs: 60000, cost: 0.3, cacheWriteTokens: 1, cacheReadTokens: 2 }, { errors }),
    );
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
    expect(text).toContain('The ADR 0005 estimate is 5000 input and 4000 output tokens a lesson section.');
    expect(text).toContain('## API errors');
  });
});

describe('edits records', () => {
  const previous = legacyOf('L01');
  const renumbered: Lesson = {
    ...previous,
    items: previous.items.map((item) => ({ ...item, id: `n-${item.id}` })),
    exercises: previous.exercises.map((exercise) => ({
      ...exercise,
      id: `n-${exercise.id}`,
      ...(exercise.itemId === undefined ? {} : { itemId: `n-${exercise.itemId}` }),
    })),
  };
  const edits = { previous: new Map([['legacy' as const, new Map([['L01', previous]])]]) };
  const records = [record({ id: 'edits-L01-legacy-1', run: 'edits', outcome: { kind: 'lesson', lesson: renumbered, cleaned: false } })];

  test('the report shows retention before and after keepEntryIds for edits records', () => {
    const { rows } = build(records, null, { edits });
    const items = previous.items.length;
    const exercises = previous.exercises.length;
    expect(rows[0]?.retention).toEqual({
      raw: {
        items: { previous: items, same: 0, renamed: items, reused: 0, gone: items },
        exercises: { previous: exercises, same: 0, renamed: exercises, reused: 0, gone: exercises },
      },
      kept: {
        items: { previous: items, same: items, renamed: 0, reused: 0, gone: 0 },
        exercises: { previous: exercises, same: exercises, renamed: 0, reused: 0, gone: 0 },
      },
    });
    const text = renderReport(build(records, null, { edits }));
    expect(text).toContain('| id | items before | items after | exercises before | exercises after |');
    expect(text).toContain(
      `| edits-L01-legacy-1 | same 0, renamed ${items}, reused 0, gone ${items} of ${items} | same ${items}, renamed 0, reused 0, gone 0 of ${items} |`,
    );
  });

  test('a record that is not an edits record has no retention', () => {
    expect(build(fullRecords(), null, { edits }).rows.map((row) => row.retention)).toEqual([null, null]);
  });
});
