import { mulberry32 } from '@repentitor/core/hint/ladder';
import type { SessionCard } from '@repentitor/core/session/card';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { type JSX, useId, useState } from 'react';
import { Link } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerData, useTraining } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { chip } from '../lessons/chip.css.ts';
import { formatLessonDate, sortedLessons } from '../lessons/lessons.ts';
import { Roundel } from '../lessons/Roundel.tsx';
import { ChevronIcon } from '../nav/icons.tsx';
import { HomeScreenCard } from '../offline/HomeScreenCard.tsx';
import { SyncNote } from '../offline/SyncNote.tsx';
import { primary } from '../theme/button.css.ts';
import { quickCards } from '../training/quick.ts';
import { TrainingSession } from '../training/TrainingSession.tsx';
import { TrainingEmpty } from './TrainingEmpty.tsx';
import * as styles from './training.css.ts';

const LENGTHS = [5, 10, 15] as const;

type Length = (typeof LENGTHS)[number];

function QuickTraining({ data, onStart }: { data: LearnerData; onStart: (cards: SessionCard[]) => void }): JSX.Element {
  const t = useT();
  const trainer = useTraining();
  const id = useId();
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const [minutes, setMinutes] = useState<Length>(10);
  const build = (length: Length): SessionCard[] => quickCards(data, length, Date.now(), mulberry32(seed));
  const lengths = LENGTHS.map((length) => ({ length, count: build(length).length }));
  const empty = lengths.find(({ length }) => length === minutes)?.count === 0;
  return (
    <section className={styles.quick}>
      <h2 id={id} className={styles.subhead}>
        {t('training.quick.title')}
      </h2>
      <div role="radiogroup" aria-labelledby={id} className={styles.lengths}>
        {lengths.map(({ length, count }) => (
          <label key={length} className={styles.length}>
            <input type="radio" name={id} className={styles.lengthInput} checked={minutes === length} onChange={() => setMinutes(length)} />
            <span className={styles.minutes}>{t('training.quick.minutes', { minutes: length })}</span>{' '}
            <span className={styles.cards}>{t('training.quick.cards', { count })}</span>
          </label>
        ))}
      </div>
      <button type="button" className={primary} disabled={trainer === null || empty} onClick={() => onStart(build(minutes))}>
        {t('training.quick.start')}
      </button>
    </section>
  );
}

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
  const [cards, setCards] = useState<SessionCard[] | null>(null);
  const data = learner.status === 'loading' ? undefined : learner.data;
  const latest = sortedLessons(data?.lessons ?? {})[0];
  if (cards !== null) return <TrainingSession cards={cards} onExit={() => setCards(null)} />;
  return (
    <ViewFrame title={t('view.training.title')}>
      <HomeScreenCard />
      {data === undefined || (learner.status === 'cached' && latest === undefined) ? (
        <Loading />
      ) : latest === undefined ? (
        <TrainingEmpty />
      ) : (
        <>
          <QuickTraining data={data} onStart={setCards} />
          <LatestLesson lesson={latest} />
        </>
      )}
      <SyncNote />
    </ViewFrame>
  );
}
