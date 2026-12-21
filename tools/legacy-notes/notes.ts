import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import { lessonCards, type SessionCard } from '@repentitor/core/session/card';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import type { ModelCall } from '@repentitor/pipeline/client';
import { z } from 'zod';

type Item = Record<string, unknown>;
type Doc = { items?: unknown; deletedAt?: unknown };

export type Entry = {
  id: string;
  note: string;
  card: { prompt: string; cue: string | null; answer: string; reveal: string | null };
  flagged: boolean;
};

export type Row = { id: string; old: string; new: string };

export const notesAnswerSchema = z.strictObject({ notes: z.array(z.strictObject({ id: z.string(), note: z.string() })) });

export type NotesAnswer = z.infer<typeof notesAnswerSchema>;

const FORMAT = { type: 'json_schema', schema: toStructuredSchema(notesAnswerSchema) } as const;

const itemsOf = (doc: Doc): Item[] => (Array.isArray(doc.items) ? (doc.items as Item[]) : []);

export const sourceReferences = (note: string, terms: readonly string[]): string[] => {
  const text = note.toLowerCase();
  return terms.filter((term) => text.includes(term.toLowerCase()));
};

export const flaggedNotes = (doc: Doc, terms: readonly string[]): string[] => {
  if (doc.deletedAt !== undefined) return [];
  return itemsOf(doc)
    .filter((item) => typeof item.note === 'string' && sourceReferences(item.note, terms).length > 0)
    .map((item) => String(item.id));
};

export const lessonNotes = (doc: Doc, terms: readonly string[]): Entry[] | undefined => {
  if (doc.deletedAt !== undefined) return [];
  const parsed = lessonDocSchema.safeParse(doc);
  if (!parsed.success) return undefined;
  const cards = lessonCards(parsed.data);
  return parsed.data.items.flatMap(({ id, note }, index) => {
    const { prompt, cue, answer, reveal } = cards[index] as SessionCard;
    return note === '' ? [] : [{ id, note, card: { prompt, cue, answer, reveal }, flagged: sourceReferences(note, terms).length > 0 }];
  });
};

export const notesRequest = (
  prompt: string,
  lessonId: string,
  entries: readonly Entry[],
): Pick<ModelCall, 'system' | 'messages'> & { format: NonNullable<ModelCall['format']> } => ({
  system: prompt,
  messages: [{ role: 'user', content: `Lesson: ${lessonId}\nNotes:\n${JSON.stringify(entries)}` }],
  format: FORMAT,
});

type Refusal = { id: string; reason: 'unknown id' | 'duplicate id' | 'empty note' | 'reference kept' | 'missing' };

const reasonOf = (known: boolean, count: number, note: string, terms: readonly string[]): Refusal['reason'] | undefined => {
  if (!known) return 'unknown id';
  if (count > 1) return 'duplicate id';
  if (note.trim() === '') return 'empty note';
  return sourceReferences(note, terms).length > 0 ? 'reference kept' : undefined;
};

export const checkAnswer = (
  answer: NotesAnswer,
  entries: readonly Entry[],
  terms: readonly string[],
): { rows: { id: string; note: string }[]; refused: Refusal[] } => {
  const sent = new Map(entries.map(({ id, note }) => [id, note]));
  const counts = new Map<string, number>();
  for (const { id } of answer.notes) counts.set(id, (counts.get(id) ?? 0) + 1);
  const rows: { id: string; note: string }[] = [];
  const refused: Refusal[] = [];
  for (const [id, count] of counts) {
    const note = answer.notes.find((entry) => entry.id === id)?.note ?? '';
    const reason = reasonOf(sent.has(id), count, note, terms);
    if (reason !== undefined) refused.push({ id, reason });
    else if (note !== sent.get(id)) rows.push({ id, note });
  }
  for (const { id, flagged } of entries) if (flagged && !counts.has(id)) refused.push({ id, reason: 'missing' });
  return { rows, refused };
};

export const applyNotes = (doc: Doc, rows: readonly Row[]): { items: Item[]; changed: string[]; newer: string[] } => {
  const items = itemsOf(doc).map((item) => ({ ...item }));
  const changed: string[] = [];
  const newer: string[] = [];
  for (const row of rows) {
    const item = items.find(({ id }) => id === row.id);
    if (item === undefined || (item.note !== row.old && item.note !== row.new)) newer.push(row.id);
    else if (item.note === row.old) {
      item.note = row.new;
      changed.push(row.id);
    }
  }
  return { items, changed, newer };
};
