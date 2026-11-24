import { readFileSync } from 'node:fs';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import type { ModelCall } from '@repentitor/pipeline/client';
import { type CallResult, classifyResponse } from '@repentitor/pipeline/failure';
import { describe, expect, test } from 'vitest';
import homeworkSeed from '../../seed/H01.json' with { type: 'json' };
import lessonSeed from '../../seed/L01.json' with { type: 'json' };
import legacyExport from '../../seed/legacy-export.json' with { type: 'json' };
import { buildJudgeRequest, CRITERIA, criteriaFor, type JudgeInput, runJudge, type Score, scoreResponse } from './judge.ts';

const rubric = readFileSync(new URL('./judge-rubric.md', import.meta.url), 'utf8');

const legacyOf = (id: string) => {
  const lesson = legacyExport.lessons.find((entry) => entry.id === id);
  if (lesson === undefined) throw new Error(`missing legacy ${id}`);
  return lesson;
};

const lessonInput: JudgeInput = {
  rubric,
  firstName: 'Learner',
  nativeLanguage: 'Polish',
  section: { kind: 'lesson', text: '# Lesson 1\nShe GO to work. → She GOES to work.' },
  legacy: legacyOf('L01'),
  candidate: lessonSchema.parse(lessonSeed),
};

const homeworkInput: JudgeInput = {
  ...lessonInput,
  section: { kind: 'homework', text: '# HOMEWORK 1\nI was born ___ May. in' },
  legacy: legacyOf('H01'),
  candidate: lessonSchema.parse(homeworkSeed),
};

const scoresOf = (ids: readonly string[], score: Score['score'] = 4) =>
  Object.fromEntries(ids.map((id): [string, Score] => [id, { reason: 'r', score }]));

const reply = (value: unknown, message: Partial<CallResult['message']> = {}): CallResult => ({
  message: {
    stop_reason: 'end_turn',
    stop_details: null,
    content: [{ type: 'thinking' }, { type: 'text', text: JSON.stringify(value) }],
    ...message,
  },
  usage: { output: 900, thinking: 400 },
});

const textBlocks = (content: ModelCall['system'] | ModelCall['messages'][number]['content']) =>
  typeof content === 'string' ? [content] : content.map((block) => (block.type === 'text' ? block.text : `<${block.type}>`));

const nodes = (value: unknown): Record<string, unknown>[] => {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (value === null || typeof value !== 'object') return [];
  const node = value as Record<string, unknown>;
  return [node, ...Object.values(node).flatMap(nodes)];
};

describe('rubric', () => {
  test('the rubric names every criterion', () => {
    for (const id of CRITERIA) expect(rubric).toMatch(new RegExp(`^## ${id}$`, 'm'));
  });
});

describe('criteriaFor', () => {
  test('criteriaFor drops the homework criterion for a lesson', () => {
    expect(criteriaFor('lesson')).toStrictEqual(CRITERIA.filter((id) => id !== 'homeworkAnswersChecked'));
    expect(criteriaFor('lesson')).toHaveLength(5);
    expect(criteriaFor('homework')).toStrictEqual([...CRITERIA]);
  });
});

describe('buildJudgeRequest', () => {
  test('buildJudgeRequest uses Opus at medium effort', () => {
    const request = buildJudgeRequest(lessonInput);
    expect(request.model).toBe('claude-opus-5-5');
    expect(request.effort).toBe('medium');
  });

  test('buildJudgeRequest orders rubric, language, section, legacy, candidate', () => {
    const request = buildJudgeRequest(lessonInput);
    expect(textBlocks(request.system)).toStrictEqual([rubric, 'Learner first name: Learner\nNative language: Polish']);
    expect(request.messages).toHaveLength(1);
    expect(request.messages[0]?.role).toBe('user');
    expect(textBlocks(request.messages[0]?.content ?? [])).toStrictEqual([
      `Section:\n${lessonInput.section.text}`,
      `Reference lesson:\n${JSON.stringify(lessonInput.legacy)}`,
      `Candidate lesson:\n${JSON.stringify(lessonInput.candidate)}`,
    ]);
  });

  test('buildJudgeRequest puts the only cache breakpoint on the reference lesson', () => {
    const request = buildJudgeRequest(lessonInput);
    const cached = nodes({ system: request.system, messages: request.messages }).filter((node) => 'cache_control' in node);
    expect(cached).toHaveLength(1);
    expect(cached[0]?.cache_control).toStrictEqual({ type: 'ephemeral' });
    expect(String(cached[0]?.text)).toMatch(/^Reference lesson:\n/);
  });

  test('buildJudgeRequest hides the candidate model and effort', () => {
    for (const input of [lessonInput, homeworkInput]) {
      const { system, messages } = buildJudgeRequest(input);
      const sent = JSON.stringify({ system, messages });
      expect(sent).not.toMatch(/claude-(haiku|sonnet|opus)/);
      expect(sent).not.toMatch(/effort/i);
    }
  });

  test('buildJudgeRequest format lists only the criteria of the kind', () => {
    const lesson = buildJudgeRequest(lessonInput).format?.schema as { properties: { scores: { required: string[] } } };
    expect(lesson.properties.scores.required).toStrictEqual(criteriaFor('lesson'));
    const homework = buildJudgeRequest(homeworkInput).format?.schema as { properties: { scores: { required: string[] } } };
    expect(homework.properties.scores.required).toStrictEqual(criteriaFor('homework'));
  });

  test('buildJudgeRequest format makes every score an enum of 1 to 5 in a closed object', () => {
    const format = buildJudgeRequest(homeworkInput).format;
    expect(format?.type).toBe('json_schema');
    const all = nodes(format?.schema);
    const objects = all.filter((node) => node.type === 'object');
    for (const node of objects) expect(node.additionalProperties).toBe(false);
    expect(objects.length).toBeGreaterThan(2);
    const scores = all.flatMap((node) =>
      node.properties !== null && typeof node.properties === 'object' && 'score' in node.properties ? [node.properties.score] : [],
    );
    expect(scores).toHaveLength(CRITERIA.length);
    for (const score of scores) expect(score).toHaveProperty('enum', [1, 2, 3, 4, 5]);
  });
});

describe('scoreResponse', () => {
  test('scoreResponse returns the scores of a valid reply', () => {
    expect(scoreResponse(reply({ scores: scoresOf(CRITERIA) }), 'homework')).toStrictEqual({ kind: 'scores', scores: scoresOf(CRITERIA) });
    const lessonScores = scoresOf(criteriaFor('lesson'));
    expect(scoreResponse(reply({ scores: lessonScores }), 'lesson')).toStrictEqual({ kind: 'scores', scores: lessonScores });
  });

  test('scoreResponse passes stop failures through', () => {
    const valid = { scores: scoresOf(CRITERIA) };
    const cases: [Partial<CallResult['message']>, string][] = [
      [{ stop_reason: 'refusal', stop_details: { category: 'cyber' } }, 'refusal'],
      [{ stop_reason: 'max_tokens' }, 'truncated'],
      [{ stop_reason: 'pause_turn' }, 'stopped'],
    ];
    for (const [message, kind] of cases) {
      const result = reply(valid, message);
      const outcome = scoreResponse(result, 'homework');
      expect(outcome.kind).toBe(kind);
      expect(outcome).toStrictEqual(classifyResponse(result).outcome);
    }
    expect(scoreResponse(reply(valid, { stop_reason: 'refusal', stop_details: { category: 'cyber' } }), 'homework')).toStrictEqual({
      kind: 'refusal',
      category: 'cyber',
    });
  });

  test('scoreResponse reports a score outside 1..5 as schema', () => {
    const scores = { ...scoresOf(criteriaFor('lesson')), capitals: { reason: 'r', score: 6 } };
    expect(scoreResponse(reply({ scores }), 'lesson')).toStrictEqual({ kind: 'schema', paths: ['scores.capitals.score'] });
  });

  test('scoreResponse reports the homework criterion on a lesson as schema', () => {
    expect(scoreResponse(reply({ scores: scoresOf(CRITERIA) }), 'lesson')).toStrictEqual({ kind: 'schema', paths: ['scores'] });
  });

  test('scoreResponse reports a reply that is not JSON as schema', () => {
    expect(scoreResponse(reply(null, { content: [{ type: 'text', text: 'not json' }] }), 'lesson')).toStrictEqual({
      kind: 'schema',
      paths: [''],
    });
  });
});

describe('runJudge', () => {
  test('runJudge sends the built request and scores the reply', async () => {
    const sent: ModelCall[] = [];
    const call = async (request: ModelCall) => {
      sent.push(request);
      return reply({ scores: scoresOf(criteriaFor('lesson'), 5) });
    };
    const outcome = await runJudge(lessonInput, call);
    expect(sent).toStrictEqual([buildJudgeRequest(lessonInput)]);
    expect(outcome).toStrictEqual({ kind: 'scores', scores: scoresOf(criteriaFor('lesson'), 5) });
  });
});
