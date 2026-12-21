import { readFileSync } from 'node:fs';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { loadPrompt } from '@repentitor/pipeline/request';
import { describe, expect, it } from 'vitest';
import { applyNotes, checkAnswer, flaggedNotes, lessonNotes, notesAnswerSchema, notesRequest, sourceReferences } from './notes.ts';

const MARKER = 'Your answer:';
const TERMS = ['tutor', MARKER];

const vocab = {
  id: 'v01',
  kind: 'vocab',
  native: 'native one',
  en: 'to mince words',
  accept: ['to mince words'],
  alt: [],
  note: `${MARKER} mince the words. Use the idiom only in the negative.`,
  tags: [],
  source: 'homework',
};

const correction = {
  id: 'c01',
  kind: 'correction',
  native: 'native two',
  full: 'She has moved forward.',
  answer: 'moved forward',
  accept: ['moved forward'],
  alt: [],
  note: `${MARKER} moved on. Both phrases are common.`,
  tags: [],
  source: 'homework',
  cloze: 'She has ___.',
  strictPunct: true,
};

const plain = { ...vocab, id: 'v02', en: 'to wrap up', accept: ['to wrap up'], note: 'Means to finish.' };

const lesson = {
  schemaVersion: 1,
  id: 'H01',
  kind: 'homework',
  number: 1,
  title: 'Homework one',
  topic: 'Idioms',
  date: '2026-11-02',
  dateApprox: false,
  order: 1,
  items: [vocab, correction, plain],
  grammar: [],
  exercises: [],
  promptVersion: 1,
  updatedAt: 'server time',
};

describe('sourceReferences', () => {
  it('returns each term the note contains, ignoring case', () => {
    expect(sourceReferences('The Tutor fixed it. Your answer: x', TERMS)).toEqual(['tutor', MARKER]);
  });

  it('returns nothing for a clean note', () => {
    expect(sourceReferences('Means to finish.', TERMS)).toEqual([]);
  });

  it('returns nothing without terms', () => {
    expect(sourceReferences('The tutor fixed it.', [])).toEqual([]);
  });
});

describe('flaggedNotes', () => {
  it('returns the ids of the items whose note holds a term', () => {
    expect(flaggedNotes(lesson, TERMS)).toEqual(['v01', 'c01']);
  });

  it('reads a lesson that fails the schema', () => {
    const broken = { ...lesson, title: undefined };
    expect(flaggedNotes(broken, TERMS)).toEqual(['v01', 'c01']);
  });

  it('returns nothing from a deleted lesson', () => {
    expect(flaggedNotes({ ...lesson, deletedAt: 'server time' }, TERMS)).toEqual([]);
  });

  it('returns nothing when no note matches', () => {
    expect(flaggedNotes(lesson, ['no such text'])).toEqual([]);
  });
});

describe('lessonNotes', () => {
  it('returns every note with its card and the flag', () => {
    expect(lessonNotes(lesson, TERMS)).toEqual([
      { id: 'v01', note: vocab.note, card: { prompt: 'native one', cue: null, answer: 'to mince words', reveal: null }, flagged: true },
      {
        id: 'c01',
        note: correction.note,
        card: { prompt: 'She has ___.', cue: 'native two', answer: 'moved forward', reveal: 'She has moved forward.' },
        flagged: true,
      },
      { id: 'v02', note: 'Means to finish.', card: { prompt: 'native one', cue: null, answer: 'to wrap up', reveal: null }, flagged: false },
    ]);
  });

  it('skips an item with an empty note', () => {
    const entries = lessonNotes({ ...lesson, items: [vocab, { ...plain, note: '' }] }, TERMS);
    expect(entries?.map(({ id }) => id)).toEqual(['v01']);
  });

  it('returns nothing for a deleted lesson', () => {
    expect(lessonNotes({ ...lesson, deletedAt: 'server time' }, TERMS)).toEqual([]);
  });

  it('returns undefined for a lesson that fails the schema', () => {
    const broken = { ...lesson, title: undefined };
    expect(lessonNotes(broken, TERMS)).toBeUndefined();
  });
});

describe('notesRequest', () => {
  const entries = lessonNotes(lesson, TERMS) ?? [];
  const request = notesRequest('PROMPT', 'H01', entries);

  it('sends the prompt as the system text and every note with its card and flag', () => {
    expect(request.system).toBe('PROMPT');
    const sent = String(request.messages[0]?.content);
    expect(sent).toContain('H01');
    expect(sent).toContain('Use the idiom only in the negative.');
    expect(sent).toContain('Means to finish.');
    expect(sent).toContain('"flagged":false');
    expect(sent).toContain('She has moved forward.');
  });

  it('holds no model id', () => {
    expect(JSON.stringify(request)).not.toContain('claude-');
  });

  it('asks for a JSON object with a list of id and note', () => {
    expect(request.format.type).toBe('json_schema');
    expect(JSON.stringify(request.format.schema)).toContain('notes');
    expect(notesAnswerSchema.safeParse({ notes: [{ id: 'v01', note: 'x' }] }).success).toBe(true);
    expect(notesAnswerSchema.safeParse({ notes: [{ id: 'v01' }] }).success).toBe(false);
  });
});

describe('checkAnswer', () => {
  const entries = lessonNotes(lesson, TERMS) ?? [];

  it('keeps a note that dropped the reference and does not require an unflagged one', () => {
    const answer = {
      notes: [
        { id: 'v01', note: 'Use the idiom only in the negative.' },
        { id: 'c01', note: 'Both phrases are common.' },
      ],
    };
    expect(checkAnswer(answer, entries, TERMS)).toEqual({
      rows: [
        { id: 'v01', note: 'Use the idiom only in the negative.' },
        { id: 'c01', note: 'Both phrases are common.' },
      ],
      refused: [],
    });
  });

  it('keeps a returned note of an unflagged entry', () => {
    const answer = {
      notes: [
        { id: 'v01', note: 'A.' },
        { id: 'c01', note: 'B.' },
        { id: 'v02', note: 'Means to end.' },
      ],
    };
    expect(checkAnswer(answer, entries, TERMS).rows.map(({ id }) => id)).toEqual(['v01', 'c01', 'v02']);
  });

  it('drops a returned note that equals the sent note', () => {
    const answer = {
      notes: [
        { id: 'v01', note: 'A.' },
        { id: 'c01', note: 'B.' },
        { id: 'v02', note: 'Means to finish.' },
      ],
    };
    expect(checkAnswer(answer, entries, TERMS)).toEqual({
      rows: [
        { id: 'v01', note: 'A.' },
        { id: 'c01', note: 'B.' },
      ],
      refused: [],
    });
  });

  it('refuses a note that still holds a term', () => {
    const answer = {
      notes: [
        { id: 'v01', note: `${MARKER} again` },
        { id: 'c01', note: 'Ask the Tutor.' },
      ],
    };
    expect(checkAnswer(answer, entries, TERMS)).toEqual({
      rows: [],
      refused: [
        { id: 'v01', reason: 'reference kept' },
        { id: 'c01', reason: 'reference kept' },
      ],
    });
  });

  it('refuses an id that was not sent', () => {
    const answer = {
      notes: [
        { id: 'v01', note: 'A.' },
        { id: 'c01', note: 'B.' },
        { id: 'zz', note: 'C.' },
      ],
    };
    expect(checkAnswer(answer, entries, TERMS).refused).toEqual([{ id: 'zz', reason: 'unknown id' }]);
  });

  it('refuses an empty note', () => {
    const answer = {
      notes: [
        { id: 'v01', note: '  ' },
        { id: 'c01', note: 'B.' },
      ],
    };
    expect(checkAnswer(answer, entries, TERMS)).toEqual({ rows: [{ id: 'c01', note: 'B.' }], refused: [{ id: 'v01', reason: 'empty note' }] });
  });

  it('refuses an id that is returned twice', () => {
    const answer = {
      notes: [
        { id: 'v01', note: 'A.' },
        { id: 'v01', note: 'B.' },
        { id: 'c01', note: 'C.' },
      ],
    };
    expect(checkAnswer(answer, entries, TERMS)).toEqual({ rows: [{ id: 'c01', note: 'C.' }], refused: [{ id: 'v01', reason: 'duplicate id' }] });
  });

  it('refuses a flagged id that was not returned', () => {
    const answer = { notes: [{ id: 'v01', note: 'A.' }] };
    expect(checkAnswer(answer, entries, TERMS)).toEqual({ rows: [{ id: 'v01', note: 'A.' }], refused: [{ id: 'c01', reason: 'missing' }] });
  });
});

describe('applyNotes', () => {
  const rows = [
    { id: 'v01', old: vocab.note, new: 'Use the idiom only in the negative.' },
    { id: 'c01', old: correction.note, new: 'Both phrases are common.' },
  ];

  it('replaces the stored notes and reports them as changed', () => {
    const result = applyNotes(lesson, rows);
    expect(result.changed).toEqual(['v01', 'c01']);
    expect(result.newer).toEqual([]);
    expect(result.items.map((item) => item.note)).toEqual(['Use the idiom only in the negative.', 'Both phrases are common.', 'Means to finish.']);
  });

  it('keeps a note that changed since the proposal and reports it as newer', () => {
    const edited = { ...lesson, items: [{ ...vocab, note: 'Edited later.' }, correction, plain] };
    const result = applyNotes(edited, rows);
    expect(result.changed).toEqual(['c01']);
    expect(result.newer).toEqual(['v01']);
    expect(result.items[0]?.note).toBe('Edited later.');
  });

  it('reports a row for an item that is gone as newer', () => {
    const result = applyNotes({ ...lesson, items: [correction, plain] }, rows);
    expect(result.changed).toEqual(['c01']);
    expect(result.newer).toEqual(['v01']);
  });

  it('counts a note that already holds the new text as neither', () => {
    const done = applyNotes(lesson, rows);
    const again = applyNotes({ ...lesson, items: done.items }, rows);
    expect(again.changed).toEqual([]);
    expect(again.newer).toEqual([]);
  });

  it('changes no field except note', () => {
    const { items } = applyNotes(lesson, rows);
    expect(items.map(({ note: _note, ...rest }) => rest)).toEqual(lesson.items.map(({ note: _note, ...rest }) => rest));
  });

  it('leaves a lesson document that passes the schema', () => {
    const { items } = applyNotes(lesson, rows);
    expect(lessonDocSchema.safeParse({ ...lesson, items }).success).toBe(true);
  });
});

describe('prompt', () => {
  const text = readFileSync(new URL('./prompt.md', import.meta.url), 'utf8');

  it('loads at version 2', () => {
    expect(loadPrompt(text).version).toBe(2);
  });

  it('is in English and names no legacy marker', () => {
    expect(text).not.toMatch(/[^\n -~]/);
  });
});
