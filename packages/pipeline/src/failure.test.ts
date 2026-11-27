import { cleanStructuredLesson } from '@repentitor/core/lesson/json-schema';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { describe, expect, expectTypeOf, test } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import type { CallOutcome } from './client.ts';
import { apiFailure, type CallResult, checkResponse, classifyResponse, countChecks } from './failure.ts';

const text = (value: unknown) => ({ type: 'text', text: JSON.stringify(value) });

const result = (message: Partial<CallResult['message']> = {}, usage: Partial<CallResult['usage']> = {}): CallResult => ({
  message: { stop_reason: 'end_turn', stop_details: null, content: [{ type: 'thinking' }, text(lessonSeed)], ...message },
  usage: { output: 900, thinking: 400, ...usage },
});

describe('classifyResponse', () => {
  test('classifyResponse returns the lesson after a thinking block', () => {
    expect(classifyResponse(result()).outcome).toStrictEqual({ kind: 'lesson', lesson: lessonSchema.parse(lessonSeed), cleaned: false });
  });

  test('classifyResponse reports a refusal with its category and no lesson', () => {
    expect(classifyResponse(result({ stop_reason: 'refusal', stop_details: { category: 'cyber' } })).outcome).toStrictEqual({
      kind: 'refusal',
      category: 'cyber',
    });
  });

  test('classifyResponse reports a refusal without stop details as category null', () => {
    expect(classifyResponse(result({ stop_reason: 'refusal', stop_details: null })).outcome).toStrictEqual({ kind: 'refusal', category: null });
    expect(classifyResponse(result({ stop_reason: 'refusal', stop_details: { category: null } })).outcome).toStrictEqual({
      kind: 'refusal',
      category: null,
    });
  });

  test('classifyResponse reports max_tokens as truncated with its tokens', () => {
    expect(classifyResponse(result({ stop_reason: 'max_tokens' })).outcome).toStrictEqual({
      kind: 'truncated',
      outputTokens: 900,
      thinkingTokens: 400,
    });
    expect(classifyResponse(result({ stop_reason: 'max_tokens' }, { thinking: null })).outcome).toStrictEqual({
      kind: 'truncated',
      outputTokens: 900,
      thinkingTokens: null,
    });
  });

  test('classifyResponse reports another stop reason as stopped', () => {
    expect(classifyResponse(result({ stop_reason: 'pause_turn' })).outcome).toStrictEqual({ kind: 'stopped', stopReason: 'pause_turn' });
    expect(classifyResponse(result({ stop_reason: null })).outcome).toStrictEqual({ kind: 'stopped', stopReason: null });
  });

  test('classifyResponse reports the zod issue paths of a broken lesson', () => {
    const broken = { ...lessonSeed, items: lessonSeed.items.map((item, index) => (index === 0 ? { ...item, kind: 'nope' } : item)) };
    const { outcome } = classifyResponse(result({ content: [{ type: 'thinking' }, text(broken)] }));
    expect(outcome.kind).toBe('schema');
    expect(outcome.kind === 'schema' && outcome.paths).toContain('items.0.kind');
  });

  const at = lessonSeed.items.findIndex((item) => item.kind === 'correction');

  const withCorrection = (patch: Record<string, unknown>) => ({
    ...lessonSeed,
    items: lessonSeed.items.map((item, index) => (index === at ? { ...item, ...patch } : item)),
  });

  const pathsOf = (value: unknown): string[] => lessonSchema.safeParse(value).error?.issues.map((issue) => issue.path.join('.')) ?? [];

  test('a response that passes only after cleanup is a cleaned lesson', () => {
    const raw = withCorrection({ en: '', context: '', wrong: '' });
    expect(lessonSchema.safeParse(raw).success).toBe(false);
    expect(classifyResponse(result({ content: [text(raw)] })).outcome).toStrictEqual({
      kind: 'lesson',
      lesson: lessonSchema.parse(cleanStructuredLesson(raw)),
      cleaned: true,
    });
  });

  test('a schema failure keeps the raw paths', () => {
    const raw = withCorrection({ answer: '', wrong: '', en: '' });
    const { outcome } = classifyResponse(result({ content: [text(raw)] }));
    expect(outcome).toStrictEqual({ kind: 'schema', paths: [`items.${at}.answer`], rawPaths: pathsOf(raw) });
    expect(pathsOf(raw)).toContain(`items.${at}.answer`);
    expect(pathsOf(raw).length).toBeGreaterThan(1);
  });

  test('classifyResponse reports non-JSON text as a root schema issue', () => {
    expect(classifyResponse(result({ content: [{ type: 'text', text: 'not json' }] })).outcome).toStrictEqual({
      kind: 'schema',
      paths: [''],
      rawPaths: [''],
    });
  });

  const fields = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 } as const;

  test('a wrong model order passes once code fields are applied', () => {
    const wrong = { ...lessonSeed, order: 0 };
    expect(classifyResponse(result({ content: [text(wrong)] })).outcome.kind).toBe('schema');
    expect(classifyResponse(result({ content: [text(wrong)] }), fields)).toStrictEqual({
      outcome: { kind: 'lesson', lesson: lessonSchema.parse(lessonSeed), cleaned: false },
      differed: ['order'],
    });
  });

  test('differed is recorded on a schema failure', () => {
    const broken = { ...withCorrection({ answer: '' }), title: 'Lesson One' };
    const { outcome, differed } = classifyResponse(result({ content: [text(broken)] }), fields);
    expect(outcome.kind).toBe('schema');
    expect(differed).toStrictEqual(['title']);
  });

  test('a non-object response with code fields stays a root schema issue and differs in every field', () => {
    expect(classifyResponse(result({ content: [{ type: 'text', text: 'not json' }] }), fields)).toStrictEqual({
      outcome: { kind: 'schema', paths: [''], rawPaths: [''] },
      differed: ['id', 'kind', 'number', 'title', 'order'],
    });
  });

  test('classifyResponse without code fields records no differed', () => {
    expect(classifyResponse(result())).not.toHaveProperty('differed');
    expect(classifyResponse(result({ stop_reason: 'max_tokens' }), fields)).not.toHaveProperty('differed');
  });

  test('classifyResponse reports a text block without text as a root schema issue', () => {
    expect(classifyResponse(result({ content: [{ type: 'text' }] })).outcome).toStrictEqual({ kind: 'schema', paths: [''], rawPaths: [''] });
  });

  test('classifyResponse reports a response without text as a root schema issue', () => {
    expect(classifyResponse(result({ content: [{ type: 'thinking' }] })).outcome).toStrictEqual({ kind: 'schema', paths: [''], rawPaths: [''] });
  });
});

describe('checkResponse', () => {
  const fields = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 } as const;
  const previous = lessonSchema.parse(lessonSeed);
  const renamed = {
    ...lessonSeed,
    items: lessonSeed.items.map((item, index) => (index === 0 ? { ...item, id: 'L01-v09' } : item)),
    exercises: lessonSeed.exercises.map((exercise) =>
      'itemId' in exercise && exercise.itemId === 'L01-v01' ? { ...exercise, itemId: 'L01-v09' } : exercise,
    ),
  };

  test('checkResponse gives an unchanged entry of a changed section its previous id', () => {
    const { outcome } = checkResponse(result({ content: [text(renamed)] }), { fields, previous });
    expect(outcome.kind === 'lesson' && outcome.lesson.items[0]?.id).toBe('L01-v01');
  });

  test('checkResponse keeps the model ids of a new section', () => {
    const { outcome } = checkResponse(result({ content: [text(renamed)] }), { fields, previous: null });
    expect(outcome.kind === 'lesson' && outcome.lesson.items[0]?.id).toBe('L01-v09');
  });

  test('checkResponse keeps ids on a lesson that passes only after cleanup', () => {
    const at = renamed.items.findIndex((item) => item.kind === 'correction');
    const raw = { ...renamed, items: renamed.items.map((item, index) => (index === at ? { ...item, en: '', context: '', wrong: '' } : item)) };
    const { outcome } = checkResponse(result({ content: [text(raw)] }), { fields, previous });
    expect(outcome.kind === 'lesson' && outcome.cleaned).toBe(true);
    expect(outcome.kind === 'lesson' && outcome.lesson.items[0]?.id).toBe('L01-v01');
  });

  test('checkResponse returns a stop failure unchanged', () => {
    expect(checkResponse(result({ stop_reason: 'refusal' }), { fields, previous })).toStrictEqual({ outcome: { kind: 'refusal', category: null } });
  });

  test('checkResponse returns a schema failure unchanged', () => {
    const broken = {
      ...lessonSeed,
      items: lessonSeed.items.map((item, index) => (index === 0 ? { ...item, kind: 'nope' } : item)),
      title: 'Lesson One',
    };
    const response = result({ content: [text(broken)] });
    expect(checkResponse(response, { fields, previous })).toStrictEqual(classifyResponse(response, fields));
  });

  test('checkResponse records the code fields the model changed', () => {
    expect(checkResponse(result({ content: [text({ ...lessonSeed, order: 0 })] }), { fields, previous }).differed).toStrictEqual(['order']);
  });
});

describe('countChecks', () => {
  const lesson = { kind: 'lesson', lesson: lessonSchema.parse(lessonSeed) } as const;

  test('countChecks counts each differed code field and each cleaned lesson', () => {
    expect(
      countChecks([
        { outcome: { ...lesson, cleaned: true }, differed: ['order'] },
        { outcome: { ...lesson, cleaned: false }, differed: ['order', 'title'] },
        { outcome: { kind: 'schema', paths: [''] }, differed: ['title'] },
        { outcome: { kind: 'refusal', category: null } },
      ]),
    ).toStrictEqual({ codeFields: { id: 0, kind: 0, number: 0, title: 2, order: 2 }, cleaned: 1 });
  });

  test('countChecks of no checks counts zero', () => {
    expect(countChecks([])).toStrictEqual({ codeFields: { id: 0, kind: 0, number: 0, title: 0, order: 0 }, cleaned: 0 });
  });
});

describe('apiFailure', () => {
  test('apiFailure uses the error type, else the error name', () => {
    expect(apiFailure({ name: 'RateLimitError', type: 'rate_limit_error' })).toStrictEqual({ kind: 'api', type: 'rate_limit_error' });
    expect(apiFailure({ name: 'APIConnectionError', type: null })).toStrictEqual({ kind: 'api', type: 'APIConnectionError' });
  });
});

describe('CallResult', () => {
  test('the ok outcome of streamCall assigns to CallResult', () => {
    expectTypeOf<Extract<CallOutcome, { ok: true }>>().toExtend<CallResult>();
  });
});
