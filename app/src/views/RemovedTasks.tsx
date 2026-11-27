import { exerciseKey, itemKey } from '@repentitor/core/entry/key';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { type JSX, useRef } from 'react';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { removalsOf } from '../learner/apply.ts';
import { useLearnerData, useTimeZone, useTraining } from '../learner/LearnerData.tsx';
import { CapsText } from '../lessons/CapsText.tsx';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { Roundel } from '../lessons/Roundel.tsx';
import { textButton } from '../theme/button.css.ts';
import { hidden } from '../training/session.css.ts';
import * as library from './library.css.ts';
import * as styles from './removed.css.ts';

type Entry = {
  key: string;
  at: number;
  lesson: LessonDoc;
  type: 'correction' | 'vocab' | 'exercise';
  title: string;
  native?: string;
};

const tasksOf = (lesson: LessonDoc): Omit<Entry, 'at'>[] => [
  ...lesson.items.map((item) =>
    item.kind === 'vocab'
      ? { key: itemKey(lesson.id, item.id), lesson, type: 'vocab' as const, title: item.en, native: item.native }
      : { key: itemKey(lesson.id, item.id), lesson, type: 'correction' as const, title: item.full },
  ),
  ...lesson.exercises.map((exercise) => ({
    key: exerciseKey(lesson.id, exercise.id),
    lesson,
    type: 'exercise' as const,
    title: exercise.type === 'translate' ? exercise.native : exercise.sentence,
  })),
];

const entriesOf = (lessons: Record<string, LessonDoc>, removals: Record<string, number>): Entry[] =>
  Object.values(lessons)
    .flatMap(tasksOf)
    .flatMap((task) => {
      const at = removals[task.key];
      return at === undefined ? [] : [{ ...task, at }];
    })
    .sort((a, b) => b.at - a.at);

export function RemovedTasks(): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const leadRef = useRef<HTMLParagraphElement>(null);
  const learner = useLearnerData();
  const trainer = useTraining();
  const entries = learner.status === 'loading' ? null : entriesOf(learner.data.lessons, removalsOf(learner.data));
  return (
    <ViewFrame title={t('view.removed.title')} back="/profile">
      {entries === null ? (
        <Loading />
      ) : (
        <>
          <p ref={leadRef} tabIndex={-1} className={styles.lead}>
            {t('removed.lead')}
          </p>
          {entries.length === 0 ? (
            <p role="status" className={library.empty}>
              {t('removed.empty')}
            </p>
          ) : (
            <ul className={library.list}>
              {entries.map((entry) => (
                <li key={entry.key} className={styles.removedRow}>
                  <span className={library.mark}>
                    <Roundel lesson={entry.lesson} />
                  </span>
                  <span>
                    <span className={library.title}>{entry.type === 'correction' ? <CapsText text={entry.title} ok /> : entry.title}</span>
                    {entry.native !== undefined && <span className={library.sub}>{entry.native}</span>}
                    <span className={styles.meta}>
                      {t('removed.place', { kind: entry.lesson.kind, number: entry.lesson.number, type: entry.type })}
                    </span>
                    <span className={styles.meta}>{t('removed.at', { date: formatRemovalDate(entry.at, timeZone, language) })}</span>
                  </span>
                  <button
                    type="button"
                    className={`${textButton} ${styles.action}`}
                    disabled={trainer === null}
                    onClick={() => {
                      trainer?.restore(entry.key);
                      leadRef.current?.focus();
                    }}
                  >
                    {t('lesson.restore')} <span className={hidden}>{entry.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </ViewFrame>
  );
}
