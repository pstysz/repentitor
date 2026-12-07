import { cleanStructuredLesson } from '@repentitor/core/lesson/json-schema';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { describe, expect, expectTypeOf, test, vi } from 'vitest';
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import type { CallOutcome } from './client.ts';
import { apiFailure, type CallResult, checkResponse, checkTaskResponse, classifyResponse, countChecks } from './failure.ts';
import { sentencesSchema } from './tasks/sentences.ts';

const text = (value: unknown) => ({ type: 'text', text: JSON.stringify(value) });

const result = (message: Partial<CallResult['message']> = {}, usage: Partial<CallResult['usage']> = {}): CallResult => ({
  message: { stop_reason: 'end_turn', stop_details: null, content: [{ type: 'thinking' }, text(lessonSeed)], ...message },
  usage: { output: 900, thinking: 400, ...usage },
});

describe('classifyResponse', () => {
  const fields = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 } as const;

  test('classifyResponse returns the lesson after a thinking block', () => {
    expect(classifyResponse(result(), fields).outcome).toStrictEqual({ kind: 'lesson', lesson: lessonSchema.parse(lessonSeed), cleaned: false });
  });

  test('classifyResponse reports a refusal with its category and no lesson', () => {
    expect(classifyResponse(result({ stop_reason: 'refusal', stop_details: { category: 'cyber' } }), fields).outcome).toStrictEqual({
      kind: 'refusal',
      category: 'cyber',
    });
  });

  test('classifyResponse reports a refusal without stop details as category null', () => {
    expect(classifyResponse(result({ stop_reason: 'refusal', stop_details: null }), fields).outcome).toStrictEqual({
      kind: 'refusal',
      category: null,
    });
    expect(classifyResponse(result({ stop_reason: 'refusal', stop_details: { category: null } }), fields).outcome).toStrictEqual({
      kind: 'refusal',
      category: null,
    });
  });

  test('classifyResponse reports max_tokens as truncated with its tokens', () => {
    expect(classifyResponse(result({ stop_reason: 'max_tokens' }), fields).outcome).toStrictEqual({
      kind: 'truncated',
      outputTokens: 900,
      thinkingTokens: 400,
    });
    expect(classifyResponse(result({ stop_reason: 'max_tokens' }, { thinking: null }), fields).outcome).toStrictEqual({
      kind: 'truncated',
      outputTokens: 900,
      thinkingTokens: null,
    });
  });

  test('classifyResponse reports another stop reason as stopped', () => {
    expect(classifyResponse(result({ stop_reason: 'pause_turn' }), fields).outcome).toStrictEqual({ kind: 'stopped', stopReason: 'pause_turn' });
    expect(classifyResponse(result({ stop_reason: null }), fields).outcome).toStrictEqual({ kind: 'stopped', stopReason: null });
  });

  test('classifyResponse reports the zod issue paths of a broken lesson', () => {
    const broken = { ...lessonSeed, items: lessonSeed.items.map((item, index) => (index === 0 ? { ...item, kind: 'nope' } : item)) };
    const { outcome } = classifyResponse(result({ content: [{ type: 'thinking' }, text(broken)] }), fields);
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
    expect(classifyResponse(result({ content: [text(raw)] }), fields).outcome).toStrictEqual({
      kind: 'lesson',
      lesson: lessonSchema.parse(cleanStructuredLesson(raw)),
      cleaned: true,
    });
  });

  test('a schema failure keeps the raw paths', () => {
    const raw = withCorrection({ answer: '', wrong: '', en: '' });
    const { outcome } = classifyResponse(result({ content: [text(raw)] }), fields);
    expect(outcome).toStrictEqual({ kind: 'schema', paths: [`items.${at}.answer`], rawPaths: pathsOf(raw) });
    expect(pathsOf(raw)).toContain(`items.${at}.answer`);
    expect(pathsOf(raw).length).toBeGreaterThan(1);
  });

  test('classifyResponse reports non-JSON text as a root schema issue', () => {
    expect(classifyResponse(result({ content: [{ type: 'text', text: 'not json' }] }), fields).outcome).toStrictEqual({
      kind: 'schema',
      paths: [''],
      rawPaths: [''],
    });
  });

  test('a wrong model order passes once code fields are applied', () => {
    const wrong = { ...lessonSeed, order: 0 };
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

  test('classifyResponse records no differed on a stop failure', () => {
    expect(classifyResponse(result({ stop_reason: 'max_tokens' }), fields)).not.toHaveProperty('differed');
  });

  test('classifyResponse reports a text block without text as a root schema issue', () => {
    expect(classifyResponse(result({ content: [{ type: 'text' }] }), fields).outcome).toStrictEqual({ kind: 'schema', paths: [''], rawPaths: [''] });
  });

  test('classifyResponse reports a response without text as a root schema issue', () => {
    expect(classifyResponse(result({ content: [{ type: 'thinking' }] }), fields).outcome).toStrictEqual({
      kind: 'schema',
      paths: [''],
      rawPaths: [''],
    });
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

describe('checkTaskResponse', () => {
  const answer = {
    items: [{ key: 'v01', sentence: 'I ___ tea.', answer: 'drink', accept: [], native: 'Pije herbatę.', explain: 'Present simple.' }],
  };
  const reply = (value: unknown, message: Partial<CallResult['message']> = {}) =>
    result({ content: [{ type: 'thinking' }, text(value)], ...message });

  test('checkTaskResponse returns the parsed answer of an end_turn JSON response', () => {
    expect(checkTaskResponse(sentencesSchema, reply(answer))).toStrictEqual({ kind: 'ok', answer });
  });

  test('checkTaskResponse returns a stop failure before it parses', () => {
    const safeParse = vi.fn();
    expect(checkTaskResponse({ safeParse }, reply(answer, { stop_reason: 'refusal', stop_details: { category: 'cyber' } }))).toStrictEqual({
      kind: 'refusal',
      category: 'cyber',
    });
    expect(checkTaskResponse({ safeParse }, reply(answer, { stop_reason: 'max_tokens' }))).toStrictEqual({
      kind: 'truncated',
      outputTokens: 900,
      thinkingTokens: 400,
    });
    expect(checkTaskResponse({ safeParse }, reply(answer, { stop_reason: 'pause_turn' }))).toStrictEqual({
      kind: 'stopped',
      stopReason: 'pause_turn',
    });
    expect(safeParse).not.toHaveBeenCalled();
  });

  test('checkTaskResponse reports the issue paths of a schema failure', () => {
    expect(checkTaskResponse(sentencesSchema, reply({ items: [{ key: 'v01' }] }))).toStrictEqual({
      kind: 'schema',
      paths: ['items.0.sentence', 'items.0.answer', 'items.0.accept', 'items.0.native', 'items.0.explain'],
    });
  });

  test('checkTaskResponse reports a parser failure without an error as a schema failure with no paths', () => {
    expect(checkTaskResponse({ safeParse: () => ({ success: false }) }, reply(answer))).toStrictEqual({ kind: 'schema', paths: [] });
  });

  test('checkTaskResponse drops a sentences item without a blank', () => {
    const [kept] = answer.items;
    const dropped = { ...answer.items[0], key: 'v02', sentence: 'I drink tea.' };
    expect(checkTaskResponse(sentencesSchema, reply({ items: [dropped, kept] }))).toStrictEqual({ kind: 'ok', answer });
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
