import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseKey } from '@repentitor/core/entry/key';
import { structuredSchemaIssues } from '@repentitor/core/lesson/json-schema';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { wordSchema } from '@repentitor/core/store/words';
import type { MessagesApi, ModelCall } from '@repentitor/pipeline/client';
import type { CallResult } from '@repentitor/pipeline/failure';
import type { ActualCost, CostGuard, ReserveCall } from '@repentitor/pipeline/guard';
import { MODEL_IDS } from '@repentitor/pipeline/models';
import { SETTLE_MARGIN_MS } from '@repentitor/pipeline/single';
import { CHECK_CARD_TYPES, checkInputSchema } from '@repentitor/pipeline/tasks/check';
import { explainInputSchema, profileSchema } from '@repentitor/pipeline/tasks/explain';
import { HINT_CARD_TYPES, hintInputSchema, hintJsonSchema, hintRequest, hintSchema } from '@repentitor/pipeline/tasks/hint';
import { type LevelLesson, pickLevelLessons } from '@repentitor/pipeline/tasks/level';
import { reportAnswerSchema, reportJsonSchema, reportRequest, snapshotCap } from '@repentitor/pipeline/tasks/report';
import { sentencesInputSchema } from '@repentitor/pipeline/tasks/sentences';
import { wordInputSchema } from '@repentitor/pipeline/tasks/word';
import { describe, expect, it, vi } from 'vitest';
import {
  CONFIGS,
  choose,
  configsOf,
  criteriaOf,
  judgeRequest,
  type MeasureDeps,
  measureClass,
  paidCall,
  type Row,
  reportCaseSchema,
  requestOf,
  scoreOf,
} from './measure.ts';

type Case = { id: string; input: unknown };

const casesOf = (taskClass: string): Case[] =>
  JSON.parse(readFileSync(join(import.meta.dirname, '../../seed/cases', `${taskClass}.json`), 'utf8')) as Case[];

const schemas: Record<string, { safeParse: (value: unknown) => unknown }> = {
  hint: hintInputSchema,
  check: checkInputSchema,
  explain: explainInputSchema,
  word: wordInputSchema,
  sentences: sentencesInputSchema,
};

type LevelInput = { profile: unknown; lessons: LevelLesson[] };

const levelInput = (): LevelInput => {
  const [first] = casesOf('level');
  if (first === undefined) throw new Error('no level case');
  return first.input as LevelInput;
};

describe('measurement cases', () => {
  for (const [taskClass, schema] of Object.entries(schemas)) {
    it(`parses every ${taskClass} case with its input schema`, () => {
      const cases = casesOf(taskClass);
      expect(cases.length).toBeGreaterThan(0);
      for (const { id, input } of cases) expect(schema.safeParse(input), id).toMatchObject({ success: true });
    });
  }

  it('holds one hint case and one check case per card type', () => {
    for (const [taskClass, cardTypes] of [
      ['hint', HINT_CARD_TYPES],
      ['check', CHECK_CARD_TYPES],
    ] as const) {
      const types = casesOf(taskClass).map(({ input }) => (input as { card: { type: string } }).card.type);
      expect(types.sort()).toEqual([...cardTypes].sort());
    }
  });

  it('covers the verdicts alt, typo and wrong in the check cases', () => {
    const verdicts = new Set(casesOf('check').map(({ input }) => (input as { card: { verdict: string } }).card.verdict));
    expect([...verdicts].sort()).toEqual(['alt', 'typo', 'wrong']);
  });

  it('covers a lesson entry and an own word, each with previous null and set', () => {
    const shapes = casesOf('explain').map(({ input }) => {
      const { target, previous } = input as { target: { page: string | null }; previous: unknown };
      return `${target.page === null ? 'lesson' : 'own'}:${previous === null ? 'null' : 'set'}`;
    });
    expect(shapes.sort()).toEqual(['lesson:null', 'lesson:set', 'own:null', 'own:set']);
  });

  it('holds a word case with only native set and one with fields filled', () => {
    const words = casesOf('word').map(
      ({ input }) => (input as { word: { native: string; en: string; example: string; note: string; accept: string[] } }).word,
    );
    expect(words).toHaveLength(2);
    expect(words.some(({ en, example, note, accept }) => en === '' && example === '' && note === '' && accept.length === 0)).toBe(true);
    expect(words.some(({ en, example, note, accept }) => en !== '' || example !== '' || note !== '' || accept.length > 0)).toBe(true);
  });

  it('holds a sentences case with 1 entry and one with 8 entries', () => {
    const sizes = casesOf('sentences').map(({ input }) => (input as { entries: unknown[] }).entries.length);
    expect(sizes.sort()).toEqual([1, 8]);
  });

  it('holds one level case that the profile schema and the lesson schema accept', () => {
    expect(casesOf('level')).toHaveLength(1);
    const { profile, lessons } = levelInput();
    expect(profileSchema.parse(profile)).toEqual({ nativeLanguage: 'pl', level: 'B1' });
    expect(lessons).toHaveLength(10);
    for (const lesson of lessons) expect(lessonSchema.safeParse(lesson), String(lesson.id)).toMatchObject({ success: true });
    expect(lessons.filter(({ kind }) => kind === 'lesson')).toHaveLength(5);
    expect(lessons.filter(({ kind }) => kind === 'homework')).toHaveLength(5);
    expect(new Set(lessons.map(({ id }) => id)).size).toBe(10);
    expect(new Set(lessons.map(({ order }) => order)).size).toBe(10);
  });

  it('lets pickLevelLessons return all 10 documents of the level case', () => {
    const picked = pickLevelLessons(levelInput().lessons, 5);
    expect(picked.lessons).toHaveLength(10);
    expect(picked.complete).toBe(true);
  });

  it('keeps case ids unique per class', () => {
    for (const taskClass of ['hint', 'check', 'explain', 'word', 'sentences', 'level', 'report']) {
      const ids = casesOf(taskClass).map(({ id }) => id);
      expect(new Set(ids).size, taskClass).toBe(ids.length);
    }
  });
});

type ReportCase = ReturnType<typeof reportCaseSchema.parse>;

const reportCases = (): { id: string; input: ReportCase }[] =>
  casesOf('report').map(({ id, input }) => ({ id, input: reportCaseSchema.parse(input) }));

const targetOf = ({ report, content }: ReportCase): string => {
  const key = parseKey(report.key);
  if (key.kind === 'own') return 'own';
  if (!('lesson' in content)) throw new Error(`${report.key}: a lesson key needs lesson content`);
  const lesson = lessonSchema.parse(content.lesson);
  expect(lesson.id).toBe(key.lessonId);
  const entry = key.kind === 'item' ? lesson.items.find(({ id }) => id === key.id) : lesson.exercises.find(({ id }) => id === key.id);
  if (entry === undefined) throw new Error(`${report.key}: no such entry`);
  return 'kind' in entry ? entry.kind : entry.type;
};

describe('report measurement cases', () => {
  it('parses every report case with the report case schema', () => {
    expect(reportCases().length).toBeGreaterThan(0);
  });

  it('covers the outcomes fix, no-change and needs-code', () => {
    expect(new Set(reportCases().map(({ input }) => input.expected))).toEqual(new Set(['fix', 'no-change', 'needs-code']));
  });

  it('covers both item kinds, the four exercise types and an own word', () => {
    expect([...new Set(reportCases().map(({ input }) => targetOf(input)))].sort()).toEqual([
      'choice',
      'correction',
      'fix',
      'gap',
      'own',
      'translate',
      'vocab',
    ]);
  });

  it('holds a lesson document that passes the lesson schema for every lesson case', () => {
    for (const { id, input } of reportCases()) {
      if ('lesson' in input.content) expect(lessonSchema.safeParse(input.content.lesson), id).toMatchObject({ success: true });
    }
  });

  it('holds an own word that passes the word schema for every word case', () => {
    for (const { id, input } of reportCases()) {
      if ('word' in input.content) expect(wordSchema.safeParse(input.content.word), id).toMatchObject({ success: true });
    }
  });

  it('pairs an own key with a word and a lesson key with a lesson', () => {
    for (const { id, input } of reportCases()) expect('word' in input.content, id).toBe(input.report.key.startsWith('own:'));
  });
});

const CLASSES = ['hint', 'check', 'explain', 'word', 'sentences', 'level'];

const rubricOf = (taskClass: string): string => readFileSync(join(import.meta.dirname, 'rubrics', `${taskClass}.md`), 'utf8');

const okResult = (text: string): CallResult => ({
  message: { stop_reason: 'end_turn', stop_details: null, content: [{ type: 'text', text }] },
  usage: { output: 10, thinking: null },
});

describe('judge rubrics', () => {
  it('lists the criteria of every class rubric', () => {
    for (const taskClass of CLASSES) {
      const criteria = criteriaOf(rubricOf(taskClass));
      expect(criteria.length, taskClass).toBeGreaterThan(1);
      expect(new Set(criteria).size, taskClass).toBe(criteria.length);
      expect(criteria, taskClass).toContain('noPersonalContent');
    }
  });

  it('holds nativeExplanations in every class rubric except hint', () => {
    for (const taskClass of CLASSES) {
      expect(criteriaOf(rubricOf(taskClass)).includes('nativeExplanations'), taskClass).toBe(taskClass !== 'hint');
    }
  });

  it('lists the outcome, change and nativeExplanations criteria of the report rubric', () => {
    expect(criteriaOf(rubricOf('report'))).toEqual(['outcome', 'change', 'nativeExplanations']);
  });

  it('gives every criterion of the report rubric a 5 anchor and a 1 anchor', () => {
    const sections = rubricOf('report').split(/^## /m).slice(1);
    for (const section of sections.filter((entry) => /^[a-z]/.test(entry))) {
      expect(section, section.split('\n')[0]).toMatch(/^- 5:/m);
      expect(section, section.split('\n')[0]).toMatch(/^- 1:/m);
    }
  });

  it('reads only criterion headings and no Scale or Input section', () => {
    expect(criteriaOf('## Input\n\n## Scale\n\n## alpha\n\ntext\n\n## beta\n')).toEqual(['alpha', 'beta']);
  });

  it('gives every criterion of every rubric a 5 anchor and a 1 anchor', () => {
    for (const taskClass of CLASSES) {
      const sections = rubricOf(taskClass).split(/^## /m).slice(1);
      for (const section of sections.filter((entry) => /^[a-z]/.test(entry))) {
        expect(section, `${taskClass}: ${section.split('\n')[0]}`).toMatch(/^- 5:/m);
        expect(section, `${taskClass}: ${section.split('\n')[0]}`).toMatch(/^- 1:/m);
      }
    }
  });
});

describe('judge request', () => {
  const request = judgeRequest({ rubric: rubricOf('check'), nativeLanguage: 'pl', input: { card: { type: 'gap' } }, output: { verdict: 'wrong' } });

  it('uses Opus 5.5 at effort medium with 16,000 tokens', () => {
    expect(request.model).toBe('claude-opus-5-5');
    expect(request.effort).toBe('medium');
    expect(request.maxTokens).toBe(16000);
  });

  it('holds the rubric and the native language in the system', () => {
    const system = JSON.stringify(request.system);
    expect(system).toContain('nativeExplanations');
    expect(system).toContain('Native language: pl');
  });

  it('holds the case input before the candidate output in the user message', () => {
    const [message] = request.messages;
    const blocks = (message?.content ?? []) as { text: string }[];
    expect(request.messages).toHaveLength(1);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.text).toContain('"card"');
    expect(blocks[1]?.text).toContain('"verdict"');
  });

  it('never holds the model id or the effort of the candidate', () => {
    expect(JSON.stringify([request.system, request.messages])).not.toMatch(/claude-|haiku|sonnet|effort/i);
  });

  it('asks for the scores of the rubric criteria in a structured schema', () => {
    const schema = JSON.stringify(request.format?.schema);
    for (const criterion of criteriaOf(rubricOf('check'))) expect(schema).toContain(criterion);
    expect(structuredSchemaIssues(request.format?.schema)).toEqual([]);
  });
});

describe('judge score', () => {
  const criteria = ['alpha', 'beta'];
  const entry = (score: number) => ({ reason: 'Because.', score });

  it('parses a valid score', () => {
    const outcome = scoreOf(okResult(JSON.stringify({ scores: { alpha: entry(5), beta: entry(2) } })), criteria);
    expect(outcome).toEqual({ kind: 'scores', scores: { alpha: entry(5), beta: entry(2) } });
  });

  it('returns schema for a missing criterion', () => {
    const outcome = scoreOf(okResult(JSON.stringify({ scores: { alpha: entry(5) } })), criteria);
    expect(outcome).toEqual({ kind: 'schema', paths: ['scores.beta'] });
  });

  it('returns schema for a score outside 1 to 5 and for an extra criterion', () => {
    expect(scoreOf(okResult(JSON.stringify({ scores: { alpha: entry(6), beta: entry(2) } })), criteria).kind).toBe('schema');
    expect(scoreOf(okResult(JSON.stringify({ scores: { alpha: entry(5), beta: entry(2), gamma: entry(1) } })), criteria).kind).toBe('schema');
  });

  it('returns the stop failure before the schema check', () => {
    const truncated: CallResult = { ...okResult('{'), message: { stop_reason: 'max_tokens', stop_details: null, content: [] } };
    expect(scoreOf(truncated, criteria)).toEqual({ kind: 'truncated', outputTokens: 10, thinkingTokens: null });
  });
});

const HAIKU = MODEL_IDS['Claude Haiku 5.5'] ?? '';
const SONNET = MODEL_IDS['Claude Sonnet 5.5'] ?? '';
const RUN_ID = '20261207T090000000Z';
const PRICES = { input: 1, output: 5, cacheWrite5m: 1.25, cacheRead: 0.1 };

type Params = { model: string; max_tokens: number; output_config: { effort: string } };
type Reply = { text: string; stop?: string; input?: number; output?: number; thinking?: number };

const reply = ({ text, stop = 'end_turn', input = 100, output = 50, thinking = 20 }: Reply) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'stub',
  stop_reason: stop,
  stop_details: null,
  stop_sequence: null,
  content: [{ type: 'text', text }],
  usage: {
    input_tokens: input,
    output_tokens: output,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens_details: { thinking_tokens: thinking },
  },
});

const stubApi = (answer: (params: Params, signal: AbortSignal | undefined) => Promise<Reply>) => {
  const countTokens = vi.fn(async (_params: unknown) => ({ input_tokens: 1000 }));
  const stream = vi.fn((params: Params, options?: { signal?: AbortSignal }) => ({
    on: () => undefined,
    currentMessage: undefined,
    finalMessage: async () => reply(await answer(params, options?.signal)),
  }));
  return { countTokens, stream, messages: { countTokens, stream } as unknown as MessagesApi };
};

const stubGuard = (refuseAt?: number, callTimeoutMs = 60_000) => {
  const reserves: ReserveCall[] = [];
  const settles: ActualCost[] = [];
  const guard: CostGuard = {
    callTimeoutMs,
    reserve: async (call) => {
      reserves.push(call);
      return reserves.length === refuseAt ? { ok: false, remaining: 0.25 } : { ok: true };
    },
    settle: async ({ costs }) => {
      settles.push(...costs);
    },
  };
  return { guard, reserves, settles };
};

const depsOf = (messages: MessagesApi, guard: CostGuard): MeasureDeps => ({
  messages,
  guard,
  pricesOf: () => PRICES,
  batchFactor: 0.5,
  runId: RUN_ID,
});

const haikuCall: ModelCall = { model: HAIKU, effort: 'low', maxTokens: 16000, system: 'S', messages: [{ role: 'user', content: 'U' }] };

describe('configurations', () => {
  it('measures Haiku 5.5 and Sonnet 5.5, each at effort low and medium', () => {
    expect(CONFIGS).toEqual([
      { model: 'claude-haiku-5-5', effort: 'low' },
      { model: 'claude-haiku-5-5', effort: 'medium' },
      { model: 'claude-sonnet-5-5', effort: 'low' },
      { model: 'claude-sonnet-5-5', effort: 'medium' },
    ]);
  });

  it('measures report on the lesson pipeline model at effort low and medium', () => {
    expect(configsOf('report')).toEqual([
      { model: 'claude-sonnet-5-5', effort: 'low' },
      { model: 'claude-sonnet-5-5', effort: 'medium' },
    ]);
  });

  it('measures every interactive class on CONFIGS', () => {
    expect(configsOf('hint')).toEqual(CONFIGS);
  });
});

describe('request of a class', () => {
  it('maps report to its builder with the snapshot cap, output schema and JSON schema', () => {
    const [first] = casesOf('report');
    const { profile, report, content } = reportCaseSchema.parse(first?.input);
    const parameters = readFileSync(join(import.meta.dirname, '../../docs/parameters.md'), 'utf8');
    const { request, output } = requestOf('report', 'PROMPT', first?.input);
    expect(request).toEqual({
      ...reportRequest('PROMPT', { profile, report, content }, snapshotCap(parameters)),
      format: { type: 'json_schema', schema: reportJsonSchema },
    });
    expect(output).toBe(reportAnswerSchema);
  });

  it('never sends the expected outcome of a report case to the candidate', () => {
    for (const { id, input } of casesOf('report')) {
      expect(JSON.stringify(requestOf('report', 'PROMPT', input).request), id).not.toContain('expected');
    }
  });

  it('maps hint to its builder, output schema and JSON schema', () => {
    const [first] = casesOf('hint');
    const { request, output } = requestOf('hint', 'PROMPT', first?.input);
    expect(request).toEqual({
      ...hintRequest('PROMPT', hintInputSchema.parse(first?.input)),
      format: { type: 'json_schema', schema: hintJsonSchema },
    });
    expect(output).toBe(hintSchema);
  });

  it('builds a request for the first case of every class', () => {
    for (const taskClass of CLASSES) {
      const [first] = casesOf(taskClass);
      const { request } = requestOf(taskClass as Parameters<typeof requestOf>[0], 'PROMPT', first?.input);
      expect(request.messages.length, taskClass).toBe(1);
      expect(request.format?.type, taskClass).toBe('json_schema');
    }
  });

  it('passes the level lessons oldest first, as pickLevelLessons returns them', () => {
    const { request } = requestOf('level', 'PROMPT', levelInput());
    const blocks = (request.messages[0]?.content ?? []) as { text: string }[];
    expect(blocks).toHaveLength(10);
    expect(blocks[0]?.text).toContain('"id":"L01"');
    expect(blocks[9]?.text).toContain('"id":"H05"');
    expect((request.system as { text: string }[])[1]?.text).toBe('{"nativeLanguage":"pl","level":"B1"}');
  });

  it('rejects an input its class schema refuses', () => {
    expect(() => requestOf('hint', 'PROMPT', {})).toThrow();
  });
});

describe('paid call', () => {
  it('reserves the maximum cost under an id that starts with the run id and settles the actual cost', async () => {
    const api = stubApi(async () => ({ text: '{"hint":"h"}' }));
    const { guard, reserves, settles } = stubGuard();
    const paid = await paidCall(depsOf(api.messages, guard), 'hint-vocab', haikuCall);
    const id = `${RUN_ID}-hint-vocab`;
    expect(reserves).toEqual([
      {
        learner: 'measure',
        budget: 'interactive',
        entries: [{ id, model: HAIKU, batch: false, maxCost: (1000 * 1.25 + 16000 * 5) / 1e6 }],
        counts: { daily: 1, burst: 1 },
      },
    ]);
    expect(settles).toEqual([{ id, actual: (100 * 1 + 50 * 5) / 1e6 }]);
    expect(paid).toMatchObject({ kind: 'done', cost: (100 * 1 + 50 * 5) / 1e6, usage: { input: 100, output: 50, thinking: 20 } });
  });

  it('returns an api failure without a reservation when the token count fails', async () => {
    const api = stubApi(async () => ({ text: '{}' }));
    api.countTokens.mockRejectedValueOnce(new Error('offline'));
    const { guard, reserves } = stubGuard();
    expect(await paidCall(depsOf(api.messages, guard), 'x', haikuCall)).toEqual({
      kind: 'failed',
      outcome: { kind: 'api', type: 'Error' },
      usage: null,
      cost: 0,
    });
    expect(reserves).toEqual([]);
    expect(api.stream).not.toHaveBeenCalled();
  });

  it('settles a failed stream without usage at 0', async () => {
    const api = stubApi(async () => {
      throw new Error('reset');
    });
    const { guard, settles } = stubGuard();
    expect(await paidCall(depsOf(api.messages, guard), 'x', haikuCall)).toEqual({
      kind: 'failed',
      outcome: { kind: 'api', type: 'Error' },
      usage: null,
      cost: 0,
    });
    expect(settles).toEqual([{ id: `${RUN_ID}-x`, actual: 0 }]);
  });

  it('settles a failed stream with usage at the reserved maximum cost', async () => {
    const api = stubApi(async () => ({ text: '{}' }));
    api.stream.mockImplementationOnce(() => ({
      on: () => undefined,
      currentMessage: reply({ text: '' }) as never,
      finalMessage: async () => {
        throw new Error('reset');
      },
    }));
    const { guard, settles } = stubGuard();
    const maximum = (1000 * 1.25 + 16000 * 5) / 1e6;
    expect(await paidCall(depsOf(api.messages, guard), 'x', haikuCall)).toMatchObject({
      kind: 'failed',
      outcome: { kind: 'api', type: 'Error' },
      usage: { input: 100, output: 50 },
      cost: maximum,
    });
    expect(settles).toEqual([{ id: `${RUN_ID}-x`, actual: maximum }]);
  });

  it('aborts the stream at the call timeout minus the settle margin and reports a timeout', async () => {
    const api = stubApi(
      (_params, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const { guard } = stubGuard(undefined, SETTLE_MARGIN_MS + 1);
    expect(await paidCall(depsOf(api.messages, guard), 'x', haikuCall)).toMatchObject({ kind: 'failed', outcome: { kind: 'api', type: 'timeout' } });
  });

  it('returns the remaining budget of a refused reservation without a stream', async () => {
    const api = stubApi(async () => ({ text: '{}' }));
    const { guard, settles } = stubGuard(1);
    expect(await paidCall(depsOf(api.messages, guard), 'x', haikuCall)).toEqual({ kind: 'refused', remaining: 0.25 });
    expect(api.stream).not.toHaveBeenCalled();
    expect(settles).toEqual([]);
  });
});

describe('measure a class', () => {
  const rubric = rubricOf('hint');
  const judged = JSON.stringify({ scores: Object.fromEntries(criteriaOf(rubric).map((criterion) => [criterion, { reason: 'Fine.', score: 5 }])) });
  const cases = casesOf('hint').slice(0, 2);
  const answers = async ({ model }: Params): Promise<Reply> => {
    if (model === 'claude-opus-5-5') return { text: judged };
    if (model === SONNET) return { text: '{}' };
    return { text: '{"hint":"Think of the morning."}' };
  };
  const plan = { taskClass: 'hint' as const, prompt: 'PROMPT', cases, rubric, nativeLanguage: 'pl' };

  it('runs 4 calls per case and one judge call per ok output', async () => {
    const api = stubApi(answers);
    const { guard, reserves } = stubGuard();
    const { rows, remaining } = await measureClass(depsOf(api.messages, guard), plan);
    const models = api.stream.mock.calls.map(([params]) => params.model);
    expect(models.filter((model) => model === 'claude-opus-5-5')).toHaveLength(4);
    expect(models).toHaveLength(2 * 4 + 4);
    expect(api.stream.mock.calls.every(([params]) => params.max_tokens === 16000)).toBe(true);
    expect(remaining).toBeNull();
    expect(rows).toHaveLength(8);
    const ids = reserves.map(({ entries }) => entries[0]?.id ?? '');
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id.startsWith(`${RUN_ID}-hint-`))).toBe(true);
  });

  it('keeps the output, token counts, cost and scores of each row', async () => {
    const api = stubApi(answers);
    const { rows } = await measureClass(depsOf(api.messages, stubGuard().guard), plan);
    const haiku = rows.find((row) => row.model === HAIKU && row.effort === 'low' && row.caseId === 'vocab');
    expect(haiku).toMatchObject({
      outcome: { kind: 'ok' },
      answer: { hint: 'Think of the morning.' },
      input: 100,
      output: 50,
      thinking: 20,
      cost: (100 * 1 + 50 * 5) / 1e6,
    });
    expect(Object.keys(haiku?.scores ?? {})).toEqual(criteriaOf(rubric));
    const sonnet = rows.find((row) => row.model === SONNET);
    expect(sonnet).toMatchObject({ outcome: { kind: 'schema' }, answer: null, scores: null });
  });

  it('stops on a refused reservation and keeps the rows', async () => {
    const api = stubApi(answers);
    const { rows, remaining } = await measureClass(depsOf(api.messages, stubGuard(3).guard), plan);
    expect(remaining).toBe(0.25);
    expect(rows).toHaveLength(1);
    expect(api.stream).toHaveBeenCalledTimes(2);
  });

  it('keeps the measured row without scores when the judge reservation is refused', async () => {
    const api = stubApi(answers);
    const { rows, remaining } = await measureClass(depsOf(api.messages, stubGuard(2).guard), plan);
    expect(remaining).toBe(0.25);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: { kind: 'ok' }, scores: null });
  });
});

describe('measure the report class', () => {
  const rubric = rubricOf('report');
  const judged = JSON.stringify({ scores: Object.fromEntries(criteriaOf(rubric).map((criterion) => [criterion, { reason: 'Fine.', score: 5 }])) });
  const answer = JSON.stringify({
    outcome: 'no-change',
    note: 'NATIVE: The entry is correct.',
    diagnosis: 'The entry is correct.',
    items: [],
    exercises: [],
    word: null,
  });
  const plan = { taskClass: 'report' as const, prompt: 'PROMPT', cases: casesOf('report').slice(0, 2), rubric, nativeLanguage: 'pl' };

  it('makes 2 candidate calls and 2 judge calls per case on the lesson pipeline model', async () => {
    const api = stubApi(async ({ model }) => ({ text: model === 'claude-opus-5-5' ? judged : answer }));
    const { rows, remaining } = await measureClass(depsOf(api.messages, stubGuard().guard), plan);
    const models = api.stream.mock.calls.map(([params]) => params.model);
    expect(models.filter((model) => model === 'claude-opus-5-5')).toHaveLength(4);
    expect(models.filter((model) => model === SONNET)).toHaveLength(4);
    expect(models).toHaveLength(8);
    expect(api.stream.mock.calls.filter(([params]) => params.model === SONNET).map(([params]) => params.output_config.effort)).toEqual([
      'low',
      'medium',
      'low',
      'medium',
    ]);
    expect(remaining).toBeNull();
    expect(rows).toHaveLength(4);
    expect(Object.keys(rows[0]?.scores ?? {})).toEqual(['outcome', 'change', 'nativeExplanations']);
  });
});

describe('choose', () => {
  const criteria = ['alpha', 'beta'];
  const scores = (alpha: number, beta = 5) => ({ alpha: { reason: 'r', score: alpha }, beta: { reason: 'r', score: beta } }) as Row['scores'];
  const row = (model: string, effort: ModelCall['effort'], caseId: string, extra: Partial<Row> = {}): Row => ({
    caseId,
    model,
    effort,
    outcome: { kind: 'ok' },
    answer: {},
    input: 1000,
    output: 400,
    thinking: 100,
    cost: model === HAIKU ? 0.0004 : 0.008,
    scores: scores(5),
    ...extra,
  });
  const configRows = (model: string, effort: ModelCall['effort'], extra: Partial<Row> = {}): Row[] => [
    row(model, effort, 'c1', extra),
    row(model, effort, 'c2', extra),
  ];
  const allPassing = (): Row[] =>
    CONFIGS.flatMap(({ model, effort }) => configRows(model, effort, { cost: model === HAIKU ? (effort === 'low' ? 0.0004 : 0.0006) : 0.008 }));

  it('picks Haiku low when it passes, with its cap, mean cost and mean input tokens', () => {
    const rows = allPassing().map((entry) =>
      entry.model === HAIKU && entry.effort === 'low' && entry.caseId === 'c2' ? { ...entry, output: 700, input: 1200, cost: 0.0006 } : entry,
    );
    expect(choose(rows, criteria, 'hint')).toEqual({
      model: HAIKU,
      effort: 'low',
      maxTokens: 2000,
      meanCost: 0.0005,
      largestOutput: 700,
      meanInputTokens: 1100,
    });
  });

  it('skips a configuration with one schema failure', () => {
    const rows = allPassing().map((entry, index) =>
      index === 1 ? { ...entry, outcome: { kind: 'schema' as const, paths: ['hint'] }, scores: null } : entry,
    );
    expect(choose(rows, criteria, 'hint')).toMatchObject({ model: HAIKU, effort: 'medium' });
  });

  it('skips a configuration with a criterion mean of 3.9 and keeps one with a mean of 4', () => {
    const tenCases = (effort: ModelCall['effort'], low: number) =>
      Array.from({ length: 10 }, (_, index) =>
        row(HAIKU, effort, `c${index}`, { scores: scores(index === 0 ? low : 4), cost: effort === 'low' ? 0.0004 : 0.0006 }),
      );
    const rows = [...tenCases('low', 3), ...tenCases('medium', 4), ...configRows(SONNET, 'low')];
    expect(choose(rows, criteria, 'hint')).toMatchObject({ model: HAIKU, effort: 'medium' });
  });

  it('returns null when no configuration passes', () => {
    const rows = allPassing().map((entry) =>
      entry.caseId === 'c1' ? { ...entry, outcome: { kind: 'truncated' as const, outputTokens: 16000, thinkingTokens: 9000 }, scores: null } : entry,
    );
    expect(choose(rows, criteria, 'hint')).toBeNull();
  });

  it('returns incomplete for one api outcome and does not fall through to Sonnet', () => {
    const rows = allPassing().map((entry, index) =>
      index === 0 ? { ...entry, outcome: { kind: 'api' as const, type: 'overloaded_error' }, answer: null, scores: null } : entry,
    );
    expect(choose(rows, criteria, 'hint')).toBe('incomplete');
  });

  it('returns incomplete for an ok output without judge scores', () => {
    const rows = allPassing().map((entry, index) => (index === 3 ? { ...entry, scores: null } : entry));
    expect(choose(rows, criteria, 'hint')).toBe('incomplete');
  });

  it('caps a largest output of 1,001 tokens at 3,000 and of 1,000 tokens at 2,000', () => {
    const withLargest = (output: number) => allPassing().map((entry, index) => (index === 0 ? { ...entry, output } : entry));
    expect(choose(withLargest(1001), criteria, 'hint')).toMatchObject({ maxTokens: 3000, largestOutput: 1001 });
    expect(choose(withLargest(1000), criteria, 'hint')).toMatchObject({ maxTokens: 2000, largestOutput: 1000 });
  });

  describe('for report', () => {
    const reportRows = (low: Partial<Row>, medium: Partial<Row>): Row[] => [
      ...configRows(SONNET, 'low', low),
      ...configRows(SONNET, 'medium', medium),
    ];

    it('picks low when both efforts pass, even when medium costs less', () => {
      expect(choose(reportRows({ cost: 0.01 }, { cost: 0.005 }), criteria, 'report')).toMatchObject({ model: SONNET, effort: 'low', meanCost: 0.01 });
    });

    it('picks medium when low has a schema failure', () => {
      const failed = { outcome: { kind: 'schema' as const, paths: ['note'] }, scores: null };
      expect(choose(reportRows(failed, {}), criteria, 'report')).toMatchObject({ model: SONNET, effort: 'medium' });
    });

    it('returns null when neither effort passes', () => {
      const failed = { outcome: { kind: 'truncated' as const, outputTokens: 16000, thinkingTokens: 9000 }, scores: null };
      expect(choose(reportRows(failed, failed), criteria, 'report')).toBeNull();
    });

    it('returns incomplete for an api outcome', () => {
      const failed = { outcome: { kind: 'api' as const, type: 'overloaded_error' }, answer: null, scores: null };
      expect(choose(reportRows({}, failed), criteria, 'report')).toBe('incomplete');
    });

    it('caps twice the largest output, thinking included, rounded up to 1,000 tokens', () => {
      expect(choose(reportRows({ output: 1700 }, {}), criteria, 'report')).toMatchObject({ maxTokens: 4000, largestOutput: 1700 });
    });
  });
});
