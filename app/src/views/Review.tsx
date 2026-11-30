import { mulberry32 } from '@repentitor/core/hint/ladder';
import type { SessionCard } from '@repentitor/core/session/card';
import { RANDOM_LIMIT, REVIEW_LIMIT, randomSet, reviewSet } from '@repentitor/core/session/sets';
import { dayKey } from '@repentitor/core/stats/flush';
import type { SessionMode } from '@repentitor/core/stats/telemetry';
import { type JSX, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { statesOf } from '../learner/apply.ts';
import { useLearnerData, useTimeZone, useTraining } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { formatLessonDate } from '../lessons/lessons.ts';
import { SyncNote } from '../offline/SyncNote.tsx';
import { primary, secondary } from '../theme/button.css.ts';
import { barMaxHeight } from '../theme/constants.ts';
import { cardsOf } from '../training/cards.ts';
import { countsOf } from '../training/counts.ts';
import { hidden } from '../training/session.css.ts';
import { TrainingSession } from '../training/TrainingSession.tsx';
import * as styles from './review.css.ts';
import { TrainingEmpty } from './TrainingEmpty.tsx';

type Started = { cards: SessionCard[]; mode: Extract<SessionMode, 'review' | 'random'> };

const RANGES: readonly MessageKey[] = [
  'review.range.0',
  'review.range.1',
  'review.range.2',
  'review.range.3',
  'review.range.4',
  'review.range.5',
  'review.range.6',
];

const LABELS: readonly MessageKey[] = [
  'review.label.0',
  'review.label.1',
  'review.label.2',
  'review.label.3',
  'review.label.4',
  'review.label.5',
  'review.label.6',
];

function Histogram({ buckets, mastered, total }: { buckets: readonly number[]; mastered: number; total: number }): JSX.Element {
  const t = useT();
  const max = Math.max(...buckets);
  return (
    <section className={styles.intervals}>
      <h2 className={styles.subhead}>{t('review.intervals.title')}</h2>
      <figure className={styles.figure}>
        <ol className={styles.bars}>
          {buckets.map((count, index) => (
            <li key={LABELS[index]} className={styles.column}>
              <span className={styles.value}>
                {count}
                <span className={hidden}>{` ${t('review.cards', { count })}, ${t(RANGES[index] as MessageKey)}`}</span>
              </span>
              <span className={styles.bar} style={{ height: max === 0 ? 0 : (count / max) * barMaxHeight }} />
            </li>
          ))}
        </ol>
        <div className={styles.labels} aria-hidden="true">
          {LABELS.map((label) => (
            <span key={label}>{t(label)}</span>
          ))}
        </div>
        <div className={styles.masteredRow} aria-hidden="true">
          <span className={styles.masteredSpan}>{t('review.mastered')}</span>
        </div>
        <figcaption className={styles.caption}>{t('review.caption', { mastered, total })}</figcaption>
      </figure>
    </section>
  );
}

function Content({ data, onStart }: { data: LearnerData; onStart: (started: Started) => void }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const trainer = useTraining();
  const timeZone = useTimeZone();
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const now = Date.now();
  const counts = countsOf(data, now, timeZone);
  const cards = cardsOf(data);
  const states = statesOf(data);
  const buildReview = (at: number): SessionCard[] => reviewSet(cards, states, at, mulberry32(seed));
  const buildRandom = (): SessionCard[] => randomSet(cards, mulberry32(seed));
  const waiting = counts.due + counts.new;
  const today = dayKey(now, timeZone);
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const tomorrow = next.toISOString().slice(0, 10);
  const when = (day: string): string =>
    day === today ? t('review.when.today') : day === tomorrow ? t('review.when.tomorrow') : formatLessonDate(day, false, language);
  const lead =
    counts.new > 0
      ? t(counts.due > 0 ? 'review.lead.new' : 'review.lead.wait', { count: counts.new, limit: REVIEW_LIMIT })
      : counts.due === 0 && counts.next !== null
        ? t('review.lead.next', { count: counts.next.count, when: when(counts.next.day) })
        : null;
  return (
    <>
      <section className={styles.section}>
        <h2 className={styles.heading}>{counts.due > 0 ? t('review.due', { count: counts.due }) : t('review.nothingDue')}</h2>
        {lead !== null && <p className={styles.lead}>{lead}</p>}
        <div className={styles.actions}>
          {waiting > 0 && (
            <button
              type="button"
              className={primary}
              disabled={trainer === null || buildReview(now).length === 0}
              onClick={() => onStart({ cards: buildReview(Date.now()), mode: 'review' })}
            >
              {t('review.start')}
            </button>
          )}
          <button
            type="button"
            className={secondary}
            disabled={trainer === null || buildRandom().length === 0}
            onClick={() => onStart({ cards: buildRandom(), mode: 'random' })}
          >
            {t('review.random', { count: RANDOM_LIMIT })}
          </button>
        </div>
      </section>
      <Histogram buckets={counts.buckets} mastered={counts.mastered} total={counts.total} />
    </>
  );
}

export function Review(): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const [started, setStarted] = useState<Started | null>(null);
  const data = learner.status === 'loading' ? undefined : learner.data;
  const empty = data !== undefined && Object.keys(data.lessons).length === 0;
  if (started !== null) return <TrainingSession cards={started.cards} mode={started.mode} onExit={() => setStarted(null)} />;
  return (
    <ViewFrame title={t('view.review.title')}>
      {data === undefined || (learner.status === 'cached' && empty) ? (
        <Loading />
      ) : empty ? (
        <TrainingEmpty />
      ) : (
        <Content data={data} onStart={setStarted} />
      )}
      <SyncNote />
    </ViewFrame>
  );
}
