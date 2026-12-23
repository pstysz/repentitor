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
import { type LessonTask, tasksOf } from '../lessons/tasks.ts';
import { useProfile } from '../profile/ProfileGate.tsx';
import { textButton } from '../theme/button.css.ts';
import { hidden } from '../training/session.css.ts';
import * as library from './library.css.ts';
import * as styles from './removed.css.ts';

type Entry = LessonTask & { at: number };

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
  const { data: profile } = useProfile();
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
                    <span className={library.title} lang={entry.nativeTitle ? profile.nativeLanguage : 'en'} dir="auto">
                      {entry.type === 'correction' ? <CapsText text={entry.title} ok /> : entry.title}
                    </span>
                    {entry.native !== undefined && (
                      <span className={library.sub} lang={profile.nativeLanguage} dir="auto">
                        {entry.native}
                      </span>
                    )}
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
                    {t('lesson.restore')}{' '}
                    <span className={hidden} lang={entry.nativeTitle ? profile.nativeLanguage : 'en'} dir="auto">
                      {entry.title}
                    </span>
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
