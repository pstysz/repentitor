import type { LessonDoc } from '@repentitor/core/store/lesson';
import { type JSX, useState } from 'react';
import { Link } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerData } from '../learner/LearnerData.tsx';
import { chip } from '../lessons/chip.css.ts';
import { useLastLesson } from '../lessons/LastLesson.tsx';
import { formatLessonDate, matchesLesson, sortedLessons } from '../lessons/lessons.ts';
import { Roundel } from '../lessons/Roundel.tsx';
import { ChevronIcon, SearchIcon } from '../nav/icons.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import * as styles from './library.css.ts';
import { TrainingEmpty } from './TrainingEmpty.tsx';

function LessonRow({ lesson, current }: { lesson: LessonDoc; current: boolean }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const native = useProfile().data.nativeLanguage;
  const date = formatLessonDate(lesson.date, lesson.dateApprox, language);
  return (
    <li>
      <Link href={`/lesson/${lesson.id}`} className={styles.row} aria-current={current ? 'true' : undefined}>
        <span className={styles.mark}>
          <Roundel lesson={lesson} />
        </span>
        <span>
          <span className={styles.title}>{lesson.title}</span>
          {lesson.kind === 'homework' ? (
            <span className={styles.sub}>
              <span className={chip.plain}>{t('library.homework')}</span>
              {date}
            </span>
          ) : (
            <span className={styles.sub}>
              <span>
                <span lang={native} dir="auto">
                  {lesson.topic}
                </span>
                {` · ${date}`}
              </span>
            </span>
          )}
        </span>
        <span className={styles.chevron}>
          <ChevronIcon />
        </span>
      </Link>
    </li>
  );
}

export function LibrarySwitch({ current }: { current: 'lessons' | 'words' | 'tricky' }): JSX.Element {
  const t = useT();
  const views = [
    { view: 'lessons', href: '/library', label: t('library.lessons') },
    { view: 'words', href: '/library/words', label: t('view.words.title') },
    { view: 'tricky', href: '/library/tricky', label: t('view.tricky.title') },
  ] as const;
  return (
    <nav aria-label={t('library.views')} className={styles.viewSwitch}>
      {views.map(({ view, href, label }) => (
        <Link key={view} href={href} className={styles.viewSwitchOption} aria-current={view === current ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function Library(): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const [lastLesson] = useLastLesson();
  const [query, setQuery] = useState('');
  const lessons = learner.status === 'loading' ? {} : learner.data.lessons;
  const loading = learner.status === 'loading' || (learner.status === 'cached' && Object.keys(lessons).length === 0);
  const shown = sortedLessons(lessons).filter((lesson) => matchesLesson(lesson, query));
  return (
    <ViewFrame title={t('view.library.title')}>
      <LibrarySwitch current="lessons" />
      {loading ? (
        <Loading />
      ) : Object.keys(lessons).length === 0 ? (
        <TrainingEmpty />
      ) : (
        <div>
          <div className={styles.searchBox}>
            <span className={styles.searchMark}>
              <SearchIcon />
            </span>
            <input
              type="search"
              className={styles.search}
              aria-label={t('library.search')}
              placeholder={t('library.search')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          {shown.length === 0 && query.trim() !== '' ? (
            <p role="status" className={styles.empty}>
              {t('library.noMatch', { query: query.trim() })}
            </p>
          ) : (
            <ul className={styles.list}>
              {shown.map((lesson) => (
                <LessonRow key={lesson.id} lesson={lesson} current={lesson.id === lastLesson} />
              ))}
            </ul>
          )}
        </div>
      )}
    </ViewFrame>
  );
}
