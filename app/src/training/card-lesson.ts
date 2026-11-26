import { parseKey } from '@repentitor/core/entry/key';
import type { SessionCard } from '@repentitor/core/session/card';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { useLearnerData } from '../learner/LearnerData.tsx';

export function useCardLesson(card: SessionCard): { line: 'items' | 'grammar'; lesson: LessonDoc | undefined } {
  const learner = useLearnerData();
  const entry = parseKey(card.key);
  const lesson = entry.kind === 'own' || learner.status === 'loading' ? undefined : learner.data.lessons[entry.lessonId];
  return { line: entry.kind === 'exercise' ? 'grammar' : 'items', lesson };
}
