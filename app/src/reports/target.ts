import { parseKey } from '@repentitor/core/entry/key';
import { pageOfWord } from '../learner/apply.ts';
import type { LearnerData } from '../learner/port.ts';

type Place = { lessonId: string } | { pageId: string };

export type ReportTarget = Place & {
  kind: 'item' | 'exercise' | 'own';
  targetId: string;
  snapshot: Record<string, unknown> | null;
};

export const targetOf = (key: string, data: LearnerData): ReportTarget | null => {
  const entry = parseKey(key);
  if (entry.kind === 'own') {
    const pageId = pageOfWord(data, entry.id);
    if (pageId === undefined) return null;
    return { pageId, kind: 'own', targetId: entry.id, snapshot: data.words[pageId]?.words?.[entry.id] ?? null };
  }
  const lesson = data.lessons[entry.lessonId];
  const entries = entry.kind === 'item' ? lesson?.items : lesson?.exercises;
  const snapshot = entries?.find((each) => each.id === entry.id) ?? null;
  return { lessonId: entry.lessonId, kind: entry.kind, targetId: entry.id, snapshot };
};
