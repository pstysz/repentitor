import { readFileSync } from 'node:fs';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { loadPrompt } from '@repentitor/pipeline/request';
import { describe, expect, it } from 'vitest';
import { applyNotes, checkAnswer, matchingNotes, notesAnswerSchema, notesRequest } from './notes.ts';

const MARKER = 'Your answer:';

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

describe('matchingNotes', () => {
  it('selects only the items whose note holds the text', () => {
    expect(matchingNotes(lesson, MARKER)).toEqual([
      { id: 'v01', note: vocab.note, target: { en: 'to mince words' } },
      { id: 'c01', note: correction.note, target: { answer: 'moved forward', full: 'She has moved forward.' } },
    ]);
  });

  it('selects nothing from a deleted lesson', () => {
    expect(matchingNotes({ ...lesson, deletedAt: 'server time' }, MARKER)).toEqual([]);
  });

  it('selects nothing when no note matches', () => {
    expect(matchingNotes(lesson, 'no such text')).toEqual([]);
  });
});

describe('notesRequest', () => {
  const matches = matchingNotes(lesson, MARKER);
  const request = notesRequest('PROMPT', 'H01', matches);

  it('sends the prompt as the system text and only the matching notes', () => {
    expect(request.system).toBe('PROMPT');
    const sent = JSON.stringify(request.messages);
    expect(sent).toContain('H01');
    expect(sent).toContain('Use the idiom only in the negative.');
    expect(sent).not.toContain('Means to finish.');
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
  const matches = matchingNotes(lesson, MARKER);

  it('keeps a note that dropped the quote', () => {
    const answer = {
      notes: [
        { id: 'v01', note: 'Use the idiom only in the negative.' },
        { id: 'c01', note: 'Both phrases are common.' },
      ],
    };
    expect(checkAnswer(answer, matches, MARKER)).toEqual({
      rows: [
        { id: 'v01', note: 'Use the idiom only in the negative.' },
        { id: 'c01', note: 'Both phrases are common.' },
      ],
      refused: [],
    });
  });

  it('refuses a note that still holds the text', () => {
    const answer = {
      notes: [
        { id: 'v01', note: `${MARKER} again` },
        { id: 'c01', note: 'Both phrases are common.' },
      ],
    };
    expect(checkAnswer(answer, matches, MARKER)).toEqual({
      rows: [{ id: 'c01', note: 'Both phrases are common.' }],
      refused: [{ id: 'v01', reason: 'quote kept' }],
    });
  });

  it('refuses an id that was not sent', () => {
    const answer = {
      notes: [
        { id: 'v01', note: 'A.' },
        { id: 'c01', note: 'B.' },
        { id: 'v02', note: 'C.' },
      ],
    };
    expect(checkAnswer(answer, matches, MARKER).refused).toEqual([{ id: 'v02', reason: 'unknown id' }]);
  });

  it('refuses an empty note', () => {
    const answer = {
      notes: [
        { id: 'v01', note: '  ' },
        { id: 'c01', note: 'B.' },
      ],
    };
    expect(checkAnswer(answer, matches, MARKER)).toEqual({ rows: [{ id: 'c01', note: 'B.' }], refused: [{ id: 'v01', reason: 'empty note' }] });
  });

  it('refuses an id that is returned twice', () => {
    const answer = {
      notes: [
        { id: 'v01', note: 'A.' },
        { id: 'v01', note: 'B.' },
        { id: 'c01', note: 'C.' },
      ],
    };
    expect(checkAnswer(answer, matches, MARKER)).toEqual({ rows: [{ id: 'c01', note: 'C.' }], refused: [{ id: 'v01', reason: 'duplicate id' }] });
  });

  it('refuses an id that was sent and not returned', () => {
    const answer = { notes: [{ id: 'v01', note: 'A.' }] };
    expect(checkAnswer(answer, matches, MARKER)).toEqual({ rows: [{ id: 'v01', note: 'A.' }], refused: [{ id: 'c01', reason: 'missing' }] });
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

  it('loads at version 1', () => {
    expect(loadPrompt(text).version).toBe(1);
  });

  it('is in English and names no legacy marker', () => {
    expect(text).not.toMatch(/[^\n -~]/);
  });
});
