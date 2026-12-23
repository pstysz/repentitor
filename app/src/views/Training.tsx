import { mulberry32 } from '@repentitor/core/hint/ladder';
import { lessonCards, type SessionCard } from '@repentitor/core/session/card';
import { withoutModelCards } from '@repentitor/core/session/mix';
import { withoutRemoved } from '@repentitor/core/session/removed';
import { lessonSet } from '@repentitor/core/session/sets';
import type { SessionMode } from '@repentitor/core/stats/telemetry';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { Fragment, type JSX, useId, useState } from 'react';
import { Link } from 'wouter';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { removedKeysOf } from '../learner/apply.ts';
import { useLearnerData, useTimeZone, useTraining } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { chip } from '../lessons/chip.css.ts';
import { formatLessonDate, sortedLessons } from '../lessons/lessons.ts';
import { Roundel } from '../lessons/Roundel.tsx';
import { useModel } from '../model/ModelCalls.tsx';
import { CheckIcon, ChevronIcon } from '../nav/icons.tsx';
import { Notice } from '../notices/Notice.tsx';
import { HomeScreenCard } from '../offline/HomeScreenCard.tsx';
import { SyncNote } from '../offline/SyncNote.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { primary, secondary } from '../theme/button.css.ts';
import { canAsk } from '../training/availability-note.ts';
import { cardsOf } from '../training/cards.ts';
import { countsOf } from '../training/counts.ts';
import { quickCards } from '../training/quick.ts';
import { hidden } from '../training/session.css.ts';
import { TrainingSession } from '../training/TrainingSession.tsx';
import { TrainingEmpty } from './TrainingEmpty.tsx';
import * as styles from './training.css.ts';

type Started = { cards: SessionCard[]; mode: Exclude<SessionMode, 'redo'> };

const LENGTHS = [5, 10, 15] as const;

type Length = (typeof LENGTHS)[number];

function Stats({ data }: { data: LearnerData }): JSX.Element {
  const t = useT();
  const counts = countsOf(data, Date.now(), useTimeZone());
  const parts = [
    ['due', t('training.stats.due', { count: counts.due })],
    ['new', t('training.stats.new', { count: counts.new })],
    ['mastered', t('training.stats.mastered', { mastered: counts.mastered, total: counts.total })],
    ['exercises', t('training.stats.exercises', { count: counts.exercises })],
    ['ownWords', t('training.stats.ownWords', { count: counts.ownWords })],
    ['tricky', t('training.stats.tricky', { count: counts.tricky })],
  ] as const;
  return (
    <p className={styles.stats}>
      {parts.map(([key, text], index) => (
        <Fragment key={key}>
          {index > 0 && <span aria-hidden="true">·</span>}
          <span className={styles.stat}>{text}</span>
        </Fragment>
      ))}
    </p>
  );
}

function QuickTraining({ data, available, onStart }: { data: LearnerData; available: boolean; onStart: (started: Started) => void }): JSX.Element {
  const t = useT();
  const trainer = useTraining();
  const id = useId();
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const [minutes, setMinutes] = useState<Length>(10);
  const build = (length: Length): SessionCard[] => quickCards(data, length, Date.now(), mulberry32(seed), available);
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
            <span className={styles.minutes}>
              {minutes === length && <CheckIcon />}
              {t('training.quick.minutes', { minutes: length })}
            </span>{' '}
            <span className={styles.cards}>{t('training.quick.cards', { count })}</span>
          </label>
        ))}
      </div>
      <button
        type="button"
        className={primary}
        disabled={trainer === null || empty}
        onClick={() => onStart({ cards: build(minutes), mode: 'quick' })}
      >
        {t('training.quick.start')}
      </button>
      <Stats data={data} />
      {!available && cardsOf(data).some((card) => card.type === 'translate') && <Notice tone="info" title={t('training.translations.notice')} />}
    </section>
  );
}

function LatestLesson({
  lesson,
  removed,
  available,
  onStart,
}: {
  lesson: LessonDoc;
  removed: ReadonlySet<string>;
  available: boolean;
  onStart: (started: Started) => void;
}): JSX.Element {
  const t = useT();
  const trainer = useTraining();
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const language = useLanguage();
  const native = useProfile().data.nativeLanguage;
  const date = formatLessonDate(lesson.date, lesson.dateApprox, language);
  const cards = lessonSet(withoutModelCards(withoutRemoved(lessonCards(lesson), removed), available), 'all', mulberry32(seed));
  const counts = [
    { key: 'corrections', count: lesson.items.filter((item) => item.kind === 'correction').length },
    { key: 'vocabulary', count: lesson.items.filter((item) => item.kind === 'vocab').length },
    { key: 'grammar', count: lesson.grammar.length },
    { key: 'exercises', count: lesson.exercises.length },
  ] as const;
  return (
    <section>
      <h2 className={styles.subhead}>{t('training.latest')}</h2>
      <article className={styles.latest}>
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
                <span className={styles.meta}>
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
          </span>
          <ul className={styles.counts}>
            {counts.map(({ key, count }) => (
              <li key={key}>
                <b className={styles.number}>{count}</b> {t(`training.count.${key}`, { count })}
              </li>
            ))}
          </ul>
        </Link>
        <button
          type="button"
          className={`${secondary} ${styles.practise}`}
          disabled={trainer === null || cards.length === 0}
          onClick={() => onStart({ cards, mode: 'lesson' })}
        >
          {t('training.latest.practise')} <span className={hidden}>{lesson.title}</span>
        </button>
      </article>
    </section>
  );
}

export function Training(): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const available = canAsk(useModel('check').availability);
  const [started, setStarted] = useState<Started | null>(null);
  const data = learner.status === 'loading' ? undefined : learner.data;
  const latest = sortedLessons(data?.lessons ?? {})[0];
  if (started !== null) return <TrainingSession cards={started.cards} mode={started.mode} onExit={() => setStarted(null)} />;
  return (
    <ViewFrame title={t('view.training.title')}>
      <HomeScreenCard />
      {data === undefined || (learner.status === 'cached' && latest === undefined) ? (
        <Loading />
      ) : latest === undefined ? (
        <TrainingEmpty />
      ) : (
        <>
          <QuickTraining data={data} available={available} onStart={setStarted} />
          <LatestLesson lesson={latest} removed={removedKeysOf(data)} available={available} onStart={setStarted} />
        </>
      )}
      <SyncNote />
    </ViewFrame>
  );
}
