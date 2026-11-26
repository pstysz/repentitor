import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { JSX } from 'react';
import { Link } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerData } from '../learner/LearnerData.tsx';
import { chip } from '../lessons/chip.css.ts';
import { formatLessonDate, sortedLessons } from '../lessons/lessons.ts';
import { Roundel } from '../lessons/Roundel.tsx';
import { ChevronIcon } from '../nav/icons.tsx';
import { HomeScreenCard } from '../offline/HomeScreenCard.tsx';
import { SyncNote } from '../offline/SyncNote.tsx';
import { TrainingEmpty } from './TrainingEmpty.tsx';
import * as styles from './training.css.ts';

function LatestLesson({ lesson }: { lesson: LessonDoc }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const date = formatLessonDate(lesson.date, lesson.dateApprox, language);
  const counts = [
    { key: 'corrections', count: lesson.items.filter((item) => item.kind === 'correction').length },
    { key: 'vocabulary', count: lesson.items.filter((item) => item.kind === 'vocab').length },
    { key: 'grammar', count: lesson.grammar.length },
    { key: 'exercises', count: lesson.exercises.length },
  ] as const;
  return (
    <section>
      <h2 className={styles.subhead}>{t('training.latest')}</h2>
      <Link href={`/lesson/${lesson.id}`} className={styles.card}>
        <span className={styles.head}>
          <Roundel lesson={lesson} />
          <span>
            <span className={styles.title}>{lesson.title}</span>
            {lesson.kind === 'homework' ? (
              <span className={styles.meta}>
                <span className={chip.plain}>{t('library.homework')}</span>
                {date}
              </span>
            ) : (
              <span className={styles.meta}>{`${lesson.topic} · ${date}`}</span>
            )}
          </span>
          <span className={styles.chevron}>
            <ChevronIcon />
          </span>
        </span>
        <ul className={styles.counts}>
          {counts.map(({ key, count }) => (
            <li key={key}>
              <b className={styles.number}>{count}</b> {t(`training.count.${key}`, { count })}
            </li>
          ))}
        </ul>
      </Link>
    </section>
  );
}

export function Training(): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const lessons = learner.status === 'loading' ? {} : learner.data.lessons;
  const latest = sortedLessons(lessons)[0];
  const loading = learner.status === 'loading' || (learner.status === 'cached' && latest === undefined);
  return (
    <ViewFrame title={t('view.training.title')}>
      <HomeScreenCard />
      {loading ? <Loading /> : latest === undefined ? <TrainingEmpty /> : <LatestLesson lesson={latest} />}
      <SyncNote />
    </ViewFrame>
  );
}
