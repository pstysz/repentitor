import { toStructuredSchema } from '@repentitor/core/lesson/json-schema';
import type { ModelCall } from '@repentitor/pipeline/client';
import { z } from 'zod';

type Item = Record<string, unknown>;
type Doc = { items?: unknown; deletedAt?: unknown };

export type Match = { id: string; note: string; target: { answer: string; full: string } | { en: string } };

export type Row = { id: string; old: string; new: string };

export const notesAnswerSchema = z.strictObject({ notes: z.array(z.strictObject({ id: z.string(), note: z.string() })) });

export type NotesAnswer = z.infer<typeof notesAnswerSchema>;

const FORMAT = { type: 'json_schema', schema: toStructuredSchema(notesAnswerSchema) } as const;

const itemsOf = (doc: Doc): Item[] => (Array.isArray(doc.items) ? (doc.items as Item[]) : []);

const targetOf = (item: Item): Match['target'] =>
  item.kind === 'correction' ? { answer: String(item.answer), full: String(item.full) } : { en: String(item.en) };

export const matchingNotes = (doc: Doc, match: string): Match[] => {
  if (doc.deletedAt !== undefined) return [];
  return itemsOf(doc)
    .filter((item) => typeof item.note === 'string' && item.note.includes(match))
    .map((item) => ({ id: String(item.id), note: String(item.note), target: targetOf(item) }));
};

export const notesRequest = (
  prompt: string,
  lessonId: string,
  matches: readonly Match[],
): Pick<ModelCall, 'system' | 'messages'> & { format: NonNullable<ModelCall['format']> } => ({
  system: prompt,
  messages: [{ role: 'user', content: `Lesson: ${lessonId}\nNotes:\n${JSON.stringify(matches)}` }],
  format: FORMAT,
});

type Refusal = { id: string; reason: 'unknown id' | 'duplicate id' | 'empty note' | 'quote kept' | 'missing' };

const reasonOf = (known: boolean, count: number, note: string, match: string): Refusal['reason'] | undefined => {
  if (!known) return 'unknown id';
  if (count > 1) return 'duplicate id';
  if (note.trim() === '') return 'empty note';
  return note.includes(match) ? 'quote kept' : undefined;
};

export const checkAnswer = (
  answer: NotesAnswer,
  matches: readonly Match[],
  match: string,
): { rows: { id: string; note: string }[]; refused: Refusal[] } => {
  const sent = new Set(matches.map(({ id }) => id));
  const counts = new Map<string, number>();
  for (const { id } of answer.notes) counts.set(id, (counts.get(id) ?? 0) + 1);
  const rows: { id: string; note: string }[] = [];
  const refused: Refusal[] = [];
  for (const [id, count] of counts) {
    const note = answer.notes.find((entry) => entry.id === id)?.note ?? '';
    const reason = reasonOf(sent.has(id), count, note, match);
    if (reason === undefined) rows.push({ id, note });
    else refused.push({ id, reason });
  }
  for (const { id } of matches) if (!counts.has(id)) refused.push({ id, reason: 'missing' });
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
