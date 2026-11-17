export const ENTRY_ID = /^[A-Za-z0-9_-]{1,32}$/;
export const LESSON_ID = /^[LH]\d{2,}$/;

const inner = (pattern: RegExp): string => pattern.source.slice(1, -1);
const KEY = new RegExp(`^(?:(?<lessonId>${inner(LESSON_ID)}):(?<ex>ex:)?|own:)(?<id>${inner(ENTRY_ID)})$`);

type EntryKey =
  | { readonly kind: 'item' | 'exercise'; readonly lessonId: string; readonly id: string }
  | { readonly kind: 'own'; readonly id: string };

type Place =
  | { readonly collection: 'progress'; readonly doc: string; readonly map: 'items' | 'exercises'; readonly id: string }
  | { readonly collection: 'words'; readonly map: 'items'; readonly id: string };

const lessonPart = (lessonId: string): string => {
  if (!LESSON_ID.test(lessonId)) throw new Error(`${lessonId}: not a lesson id`);
  return lessonId;
};

const idPart = (id: string): string => {
  if (!ENTRY_ID.test(id)) throw new Error(`${id}: not an entry id`);
  return id;
};

export const itemKey = (lessonId: string, id: string): string => `${lessonPart(lessonId)}:${idPart(id)}`;

export const exerciseKey = (lessonId: string, id: string): string => `${lessonPart(lessonId)}:ex:${idPart(id)}`;

export const ownKey = (id: string): string => `own:${idPart(id)}`;

export const parseKey = (key: string): EntryKey => {
  const groups = KEY.exec(key)?.groups;
  if (groups?.id === undefined) throw new Error(`${key}: not an entry key`);
  const { lessonId, ex, id } = groups;
  if (lessonId === undefined) return { kind: 'own', id };
  return { kind: ex === undefined ? 'item' : 'exercise', lessonId, id };
};

export const placeOf = (key: string): Place => {
  const entry = parseKey(key);
  if (entry.kind === 'own') return { collection: 'words', map: 'items', id: entry.id };
  return { collection: 'progress', doc: entry.lessonId, map: entry.kind === 'item' ? 'items' : 'exercises', id: entry.id };
};
