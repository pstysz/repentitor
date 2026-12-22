import { readFileSync } from 'node:fs';
import { lessonJsonSchema, structuredSchemaIssues } from '@repentitor/core/lesson/json-schema';
import { describe, expect, test } from 'vitest';
import lessonSeed from '../../../../seed/L01.json' with { type: 'json' };
import { loadPrompt } from '../request.ts';
import {
  applyLessonPatch,
  applyWordPatch,
  blocksPatch,
  patchEntryCap,
  type ReportAnswer,
  reportAnswerSchema,
  reportFailureLimit,
  reportIssueCap,
  reportIssueWindowDays,
  reportJsonSchema,
  reportRequest,
  reportRetrySchedule,
  snapshotCap,
} from './report.ts';

const parameters = readFileSync(new URL('../../../../docs/parameters.md', import.meta.url), 'utf8');

const texts = (blocks: unknown): string[] => (Array.isArray(blocks) ? (blocks as { text: string }[]).map((block) => block.text) : [String(blocks)]);

const stored = { ...structuredClone(lessonSeed), updatedAt: 1 } as Record<string, unknown> & {
  items: Record<string, unknown>[];
  exercises: Record<string, unknown>[];
};

const gapFiller = {
  id: 'L01-e01',
  type: 'gap',
  prompt: 'Fill in the sentence.',
  sentence: 'He ___ his coffee every morning.',
  answer: 'drinks',
  accept: ['drinks'],
  alt: [],
  explain: 'After he/she/it we add -s.',
  itemId: '',
  options: [],
  native: '',
  strictPunct: false,
};

const vocabFiller = {
  id: 'L01-v01',
  kind: 'vocab',
  native: 'NATIVE: to wake up',
  en: 'wake up',
  accept: ['wake up'],
  alt: [],
  context: 'I wake up at seven every day.',
  note: 'Phrasal verb: wake up (to stop sleeping).',
  tags: ['vocab'],
  source: 'tutor',
  cloze: '',
  wrong: '',
  full: '',
  answer: '',
};

const fixAnswer = (patch: Partial<ReportAnswer> = {}): ReportAnswer => ({
  outcome: 'fix',
  note: 'NATIVE: fixed',
  diagnosis: 'The sentence lacked a word.',
  items: [],
  exercises: [gapFiller],
  word: null,
  ...patch,
});

const word = { native: 'NATIVE: apple', en: 'apple', example: 'An apple a day.', note: '', accept: ['an apple'], at: 1 };

const wordFix = { en: 'apple', example: 'I eat an apple every day.', note: 'NATIVE: a fruit', accept: ['an apple', 'apples'] };

const requiredOf = (path: 'items' | 'exercises'): string[] => {
  const property = lessonJsonSchema.properties as Record<string, { items: { required: string[] } }>;
  return property[path]?.items.required ?? [];
};

describe('reportAnswerSchema', () => {
  test('the structured schema has no issue', () => {
    expect(structuredSchemaIssues(reportJsonSchema)).toEqual([]);
  });

  test('every property is required', () => {
    expect(reportJsonSchema.required).toEqual(['outcome', 'note', 'diagnosis', 'items', 'exercises', 'word']);
    expect(Object.keys(reportJsonSchema.properties ?? {})).toEqual(['outcome', 'note', 'diagnosis', 'items', 'exercises', 'word']);
  });

  test('items and exercises take the entry schemas of the lesson', () => {
    const properties = (lessonJsonSchema.properties ?? {}) as Record<string, unknown>;
    expect(reportJsonSchema.properties?.items).toEqual(properties.items);
    expect(reportJsonSchema.properties?.exercises).toEqual(properties.exercises);
  });

  test('the schema holds no reference', () => {
    expect(JSON.stringify(reportJsonSchema)).not.toContain('$ref');
  });

  test('the filler entries hold exactly the required properties of the schema', () => {
    expect(Object.keys(gapFiller).sort()).toEqual([...requiredOf('exercises')].sort());
    expect(Object.keys(vocabFiller).sort()).toEqual([...requiredOf('items')].sort());
  });

  test('it parses a filler-laden fix', () => {
    expect(reportAnswerSchema.safeParse(fixAnswer({ items: [vocabFiller] })).success).toBe(true);
  });

  test.each([
    ['no-change', { outcome: 'no-change' as const, items: [], exercises: [] }],
    ['needs-code', { outcome: 'needs-code' as const, items: [], exercises: [] }],
    ['an own word fix', { items: [], exercises: [], word: wordFix }],
  ])('it parses %s', (_name, patch) => {
    expect(reportAnswerSchema.safeParse(fixAnswer(patch)).success).toBe(true);
  });

  test.each([
    ['an unknown outcome', { outcome: 'fixed' }],
    ['an extra key', { extra: 1 }],
    ['an entry without an id', { exercises: [{ prompt: 'x' }] }],
    ['an entry that is not an object', { exercises: ['L01-e01'] }],
    ['items that are not a list', { items: {} }],
    ['a word with an extra field', { word: { ...wordFix, native: 'x' } }],
    ['a word with four accepted variants', { word: { ...wordFix, accept: ['a', 'b', 'c', 'd'] } }],
  ])('it rejects %s', (_name, patch) => {
    expect(reportAnswerSchema.safeParse({ ...fixAnswer(), ...patch }).success).toBe(false);
  });

  test.each(['outcome', 'note', 'diagnosis', 'items', 'exercises', 'word'])('it rejects an answer without %s', (key) => {
    const { [key as keyof ReportAnswer]: _removed, ...rest } = fixAnswer();
    expect(reportAnswerSchema.safeParse(rest).success).toBe(false);
  });
});

describe('the parameters rows', () => {
  test('the report retry schedule is 0 4 * * *', () => {
    expect(reportRetrySchedule(parameters)).toBe('0 4 * * *');
  });

  test('the report retry schedule throws on an unreadable row', () => {
    const row = '| Report retry time | daily at 04:00 UTC';
    expect(parameters).toContain(row);
    expect(() => reportRetrySchedule(parameters.replace(row, '| Report retry time | daily at 4 am'))).toThrow(
      'cannot read the "Report retry time" row',
    );
  });

  test('the snapshot cap is 4000', () => {
    expect(snapshotCap(parameters)).toBe(4000);
  });

  test('the patch entry cap is 5', () => {
    expect(patchEntryCap(parameters)).toBe(5);
  });

  test('the report failure limit is 1', () => {
    expect(reportFailureLimit(parameters)).toBe(1);
  });

  test('the report issue cap is 10 a day', () => {
    expect(reportIssueCap(parameters)).toBe(10);
  });

  test('the report issue link window is 3 days', () => {
    expect(reportIssueWindowDays(parameters)).toBe(3);
  });

  test.each([
    ['snapshotCap', snapshotCap, '| Report snapshot cap | 4,000 UTF-16 units', '| Report snapshot cap | many', 'Report snapshot cap'],
    [
      'reportIssueCap',
      reportIssueCap,
      '| Report issues per day | at most 10 new issues',
      '| Report issues per day | ten new issues',
      'Report issues per day',
    ],
    [
      'reportIssueWindowDays',
      reportIssueWindowDays,
      '| Report issue link window | 3 days after',
      '| Report issue link window | three days after',
      'Report issue link window',
    ],
    ['patchEntryCap', patchEntryCap, '| Patch entry cap | at most 5 replaced', '| Patch entry cap | five replaced', 'Patch entry cap'],
    ['reportFailureLimit', reportFailureLimit, '| Report failure limit | 1 paid', '| Report failure limit | one paid', 'Report failure limit'],
  ])('%s throws on an unreadable row', (_name, read, row, changed, label) => {
    expect(parameters).toContain(row);
    expect(() => read(parameters.replace(row, changed))).toThrow(`cannot read the "${label}" row`);
  });

  test('a missing row throws', () => {
    expect(() => snapshotCap('| Other | 1 |')).toThrow('docs/parameters.md has no "Report snapshot cap" row');
  });
});

describe('reportRequest', () => {
  const profile = { nativeLanguage: 'pl', level: 'B1' as const };
  const report = {
    key: 'L01:L01-e01',
    kind: 'gap',
    targetId: 'L01-e01',
    reason: 'wrong-answer',
    comment: 'NATIVE: it should be drinks',
    userAnswer: 'drank',
    verdict: 'wrong' as const,
    snapshot: { sentence: 'He ___ coffee' } as Record<string, unknown> | null,
  };
  const doc = { ...stored, explanations: { exercises: { 'L01-e01': 'x' } }, promptVersion: 5, deletedAt: undefined };
  const requestOf = (changes: Partial<typeof report> = {}, cap = 4000) =>
    reportRequest('PROMPT', { profile, report: { ...report, ...changes }, content: { lesson: doc } }, cap);
  const userTexts = (changes: Partial<typeof report> = {}, cap = 4000) => texts(requestOf(changes, cap).messages[0]?.content);

  test('the system holds the prompt and the profile', () => {
    expect(texts(requestOf().system)).toEqual(['PROMPT', JSON.stringify(profile)]);
  });

  test('the profile holds only the native language and the level', () => {
    const request = reportRequest(
      'PROMPT',
      { profile: { ...profile, displayName: 'Ann', interests: ['x'] } as typeof profile, report, content: { lesson: doc } },
      4000,
    );
    expect(texts(request.system)[1]).toBe(JSON.stringify(profile));
  });

  test('the user message holds the report fields, the target and the lesson content', () => {
    const [reportText, targetText, lessonText] = userTexts();
    expect(JSON.parse(String(reportText).replace('Report:\n', ''))).toEqual({
      reason: report.reason,
      comment: report.comment,
      userAnswer: report.userAnswer,
      verdict: report.verdict,
      snapshot: report.snapshot,
    });
    expect(JSON.parse(String(targetText).replace('Target:\n', ''))).toEqual({ key: report.key });
    const lesson = JSON.parse(String(lessonText).replace('Lesson JSON:\n', '')) as Record<string, unknown>;
    expect(Object.keys(lesson).sort()).toEqual(Object.keys(lessonSeed).sort());
  });

  test('the lesson content drops the explanations, the times and the prompt version', () => {
    const text = userTexts().join('\n');
    for (const key of ['explanations', 'updatedAt', 'deletedAt', 'promptVersion']) expect(text).not.toContain(key);
  });

  test('no other report field or id reaches the model', () => {
    const noisy = {
      ...report,
      kind: 'KIND-TEXT',
      targetId: 'TARGET-TEXT',
      status: 'open',
      handling: { claimedAt: 1 },
      createdAt: 2,
      uid: 'U1',
      email: 'a@b.c',
    };
    const request = reportRequest('PROMPT', { profile, report: noisy, content: { lesson: doc } }, 4000);
    const all = [...texts(request.system), ...texts(request.messages[0]?.content)].join('\n');
    for (const leaked of ['KIND-TEXT', 'TARGET-TEXT', 'open', 'claimedAt', 'createdAt', 'U1', 'a@b.c']) expect(all).not.toContain(leaked);
  });

  test('an own word is sent in place of the lesson', () => {
    const request = reportRequest('PROMPT', { profile, report, content: { word } }, 4000);
    const [, , content] = texts(request.messages[0]?.content);
    expect(content).toBe(`Word JSON:\n${JSON.stringify(word)}`);
    expect(texts(request.messages[0]?.content)).toHaveLength(3);
  });

  test('a snapshot at the cap is sent', () => {
    const size = JSON.stringify(report.snapshot).length;
    expect(userTexts({}, size)[0]).toContain(JSON.stringify(report.snapshot));
  });

  test('a snapshot one unit over the cap is sent as null', () => {
    const size = JSON.stringify(report.snapshot).length;
    expect(userTexts({}, size - 1)[0]).toContain('"snapshot":null');
  });

  test('a null snapshot stays null', () => {
    expect(userTexts({ snapshot: null })[0]).toContain('"snapshot":null');
  });
});

describe('applyLessonPatch', () => {
  const patched = (answer: ReportAnswer, cap = 5, doc: Record<string, unknown> = stored) => applyLessonPatch(doc, answer, cap);

  test('it replaces the entry and returns the changed ids', () => {
    const result = patched(fixAnswer());
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.changed).toEqual(['L01-e01']);
    expect(result.exercises[0]).toEqual({
      id: 'L01-e01',
      type: 'gap',
      prompt: 'Fill in the sentence.',
      sentence: 'He ___ his coffee every morning.',
      answer: 'drinks',
      accept: ['drinks'],
      alt: [],
      explain: 'After he/she/it we add -s.',
      itemId: 'L01-c01',
    });
    expect(result.exercises.slice(1)).toEqual(stored.exercises.slice(1));
    expect(result.items).toEqual(stored.items);
  });

  test('it replaces an item and keeps the cleaned optional fields out', () => {
    const result = patched(fixAnswer({ items: [vocabFiller], exercises: [] }));
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.changed).toEqual(['L01-v01']);
    expect(result.items[0]).toEqual({ ...stored.items[0], note: vocabFiller.note });
    expect(result.items[1]).toEqual(stored.items[1]);
  });

  test('it keeps the kind, the type, the item id and the omitted fields of the stored entry', () => {
    const flagged = {
      ...stored,
      items: [{ ...stored.items[0], strictPunct: true, strictSpelling: true }, stored.items[1]],
      exercises: stored.exercises.map((entry) => ({ ...entry, strictPunct: true, strictSpelling: true })),
    };
    const result = patched(
      fixAnswer({
        items: [{ ...vocabFiller, kind: 'correction', cloze: 'x ___' }],
        exercises: [{ ...gapFiller, type: 'choice', itemId: 'L01-v01' }],
      }),
      5,
      flagged,
    );
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.items[0]).toMatchObject({ id: 'L01-v01', kind: 'vocab', strictPunct: true, strictSpelling: true });
    expect(result.exercises[0]).toMatchObject({ id: 'L01-e01', type: 'gap', itemId: 'L01-c01', strictPunct: false, strictSpelling: true });
  });

  test('an exercise takes strictPunct false from the answer', () => {
    const strict = { ...stored, exercises: stored.exercises.map((entry, index) => (index === 0 ? { ...entry, strictPunct: true } : entry)) };
    const same = { ...gapFiller, sentence: 'He ___ coffee every morning.', strictPunct: false };
    const result = patched(fixAnswer({ exercises: [same] }), 5, strict);
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.changed).toEqual(['L01-e01']);
    expect(result.exercises[0]?.strictPunct).toBe(false);
  });

  test('an exercise stored without strictPunct takes true from the answer', () => {
    const same = { ...gapFiller, sentence: 'He ___ coffee every morning.', strictPunct: true };
    const result = patched(fixAnswer({ exercises: [same] }));
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.changed).toEqual(['L01-e01']);
    expect(result.exercises[0]?.strictPunct).toBe(true);
  });

  test('an entry that the stored one lacks a key for gets no such key', () => {
    const choice = {
      id: 'L01-e02',
      type: 'choice',
      prompt: 'Choose the correct option.',
      sentence: 'My sister ___ near the station.',
      options: ['live', 'lives'],
      answer: 'lives',
      accept: ['lives'],
      alt: [],
      explain: 'A third-person singular subject needs -s.',
      itemId: 'L01-v01',
      native: '',
      strictPunct: false,
    };
    const result = patched(fixAnswer({ exercises: [choice] }));
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(Object.hasOwn(result.exercises[1] ?? {}, 'itemId')).toBe(false);
    expect(Object.hasOwn(result.items[0] ?? {}, 'strictPunct')).toBe(false);
  });

  test('it counts only the entries that differ from the stored ones', () => {
    const same = { ...gapFiller, sentence: 'He ___ coffee every morning.', explain: 'After he/she/it we add -s.' };
    const result = patched(fixAnswer({ exercises: [same, { ...gapFiller, id: 'L01-e03', type: 'fix' }] }));
    expect(result.kind === 'ok' ? result.changed : null).toEqual(['L01-e03']);
  });

  test('a fix that returns the stored entry unchanged fails', () => {
    const same = { ...gapFiller, sentence: 'He ___ coffee every morning.' };
    expect(patched(fixAnswer({ exercises: [same] })).kind).toBe('schema');
  });

  test('a fix with no entry fails', () => {
    expect(patched(fixAnswer({ exercises: [] })).kind).toBe('schema');
  });

  test('it refuses an unknown id', () => {
    const result = patched(fixAnswer({ exercises: [{ ...gapFiller, id: 'L01-e99' }] }));
    expect(result).toEqual({ kind: 'schema', paths: ['exercises.0.id'] });
  });

  test('it refuses an id that sits in the other list', () => {
    expect(patched(fixAnswer({ items: [{ ...vocabFiller, id: 'L01-e01' }], exercises: [] })).kind).toBe('schema');
  });

  test('it refuses a repeated id', () => {
    const result = patched(fixAnswer({ exercises: [gapFiller, gapFiller] }));
    expect(result).toEqual({ kind: 'schema', paths: ['exercises.1.id'] });
  });

  test('it refuses more entries than the cap, items and exercises together', () => {
    const answer = fixAnswer({ items: [vocabFiller], exercises: [gapFiller] });
    expect(patched(answer, 2).kind).toBe('ok');
    expect(patched(answer, 1).kind).toBe('schema');
  });

  test('it refuses a lesson that fails lessonDocSchema', () => {
    const result = patched(fixAnswer({ exercises: [{ ...gapFiller, sentence: 'He drinks coffee every morning.' }] }));
    expect(result).toEqual({ kind: 'schema', paths: ['exercises.0.sentence'] });
  });

  test('a document without entry lists has no known id', () => {
    const { items: _items, exercises: _exercises, ...rest } = stored;
    expect(patched(fixAnswer(), 5, rest)).toEqual({ kind: 'schema', paths: ['exercises.0.id'] });
  });

  test('it does not change the stored document', () => {
    const before = structuredClone(stored);
    patched(fixAnswer());
    expect(stored).toEqual(before);
  });
});

describe('applyWordPatch', () => {
  test('it returns only the four patched fields', () => {
    const result = applyWordPatch(word, wordFix);
    expect(result).toEqual({ kind: 'ok', fields: wordFix });
  });

  test('a null word fails', () => {
    expect(applyWordPatch(word, null).kind).toBe('schema');
  });

  test('a word equal to the stored one fails', () => {
    expect(applyWordPatch(word, { en: word.en, example: word.example, note: word.note, accept: word.accept }).kind).toBe('schema');
  });

  test('a word that fails the word shape fails', () => {
    expect(applyWordPatch(word, { ...wordFix, accept: ['a', 'b', 'c', 'd'] })).toEqual({ kind: 'schema', paths: ['accept'] });
  });

  test('a stored value that is not a word fails', () => {
    expect(applyWordPatch(undefined, wordFix).kind).toBe('schema');
  });

  test('a stored word that fails the word shape fails', () => {
    expect(applyWordPatch({ ...word, at: -1 }, wordFix).kind).toBe('schema');
  });
});

describe('blocksPatch', () => {
  test('a source with a lease blocks', () => {
    expect(blocksPatch({ lease: { runId: 'r1', at: 1 } }, 'L01')).toBe(true);
  });

  test('a batch that holds the lesson id blocks', () => {
    expect(blocksPatch({ batch: { sections: { L01: {} } } }, 'L01')).toBe(true);
  });

  test.each([
    ['an empty source', {}],
    ['a null lease', { lease: null }],
    ['a batch of other sections', { batch: { sections: { L02: {} } } }],
    ['a batch with no sections', { batch: {} }],
    ['a section state', { sections: { L01: { hash: 'x' } } }],
  ])('%s does not block', (_name, source) => {
    expect(blocksPatch(source, 'L01')).toBe(false);
  });

  test('an inherited property is not a section id', () => {
    expect(blocksPatch({ batch: { sections: {} } }, 'toString')).toBe(false);
  });
});

describe('report prompt', () => {
  const prompt = loadPrompt(readFileSync(new URL('../../prompts/report.md', import.meta.url), 'utf8'));

  test('it is version 1', () => {
    expect(prompt.version).toBe(1);
  });

  test('it states the patch entry cap of docs/parameters.md', () => {
    expect(prompt.body).toContain(`at most ${patchEntryCap(parameters)} entries`);
  });

  test('it keeps the rule of generated names of ADR 0011', () => {
    expect(prompt.body).toContain("Generated content names nobody outside a language point, except the learner's own first name.");
  });

  test('it names the native field and no fixed language', () => {
    expect(prompt.body).toContain('nativeLanguage');
    expect(prompt.body).not.toContain('Polish');
    expect(prompt.body).not.toContain('"pl"');
  });
});
