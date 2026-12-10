import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { SectionState } from '@repentitor/pipeline/run';

type Sections = Record<string, SectionState>;
type Explanations = NonNullable<LessonDoc['explanations']>;

const holds = (state: SectionState | undefined): boolean => state !== undefined && state.missing !== true && state.inOtherSource !== true;

const stateOf = (id: string, own: SectionState | undefined, inDoc: boolean, others: readonly Sections[]): SectionState | undefined => {
  const heldElsewhere = others.some((sections) => holds(sections[id]));
  if (!inDoc) return own?.inOtherSource === true || (own?.missing === true && heldElsewhere) ? undefined : own;
  if (holds(own)) return own;
  if (heldElsewhere) return { inOtherSource: true };
  const copied = others.map((sections) => sections[id]).find((state) => state?.missing === true);
  if (copied !== undefined) {
    const { missing: _returned, ...state } = copied;
    return state;
  }
  return own?.inOtherSource === true ? undefined : own;
};

export const prepareState = (own: Sections, others: readonly Sections[], docIds: readonly string[]): Sections => {
  const inDoc = new Set(docIds);
  const next: Sections = {};
  for (const id of new Set([...Object.keys(own), ...docIds])) {
    const state = stateOf(id, own[id], inDoc.has(id), others);
    if (state !== undefined) next[id] = state;
  }
  return next;
};

const kept = (stored: Explanations['items'], entries: readonly { id: string }[]): Explanations['items'] => {
  const ids = new Set(entries.map(({ id }) => id));
  const entriesKept = Object.entries(stored ?? {}).filter(([id]) => ids.has(id));
  return entriesKept.length === 0 ? undefined : Object.fromEntries(entriesKept);
};

export const keepExplanations = (
  stored: Explanations | undefined,
  lesson: { items: readonly { id: string }[]; exercises: readonly { id: string }[] },
): Explanations | undefined => {
  const items = kept(stored?.items, lesson.items);
  const exercises = kept(stored?.exercises, lesson.exercises);
  if (items === undefined && exercises === undefined) return undefined;
  return { ...(items === undefined ? {} : { items }), ...(exercises === undefined ? {} : { exercises }) };
};
