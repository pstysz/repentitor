import { mulberry32 } from '@repentitor/core/hint/ladder';
import { lessonCards, type SessionCard } from '@repentitor/core/session/card';
import { RANDOM_LIMIT, REVIEW_LIMIT, randomSet, reviewSet } from '@repentitor/core/session/sets';
import { DAY } from '@repentitor/core/srs/time';
import { dayKey } from '@repentitor/core/stats/flush';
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
import { countsOf } from '../training/counts.ts';
import { hidden } from '../training/session.css.ts';
import { TrainingSession } from '../training/TrainingSession.tsx';
import * as styles from './review.css.ts';
import { TrainingEmpty } from './TrainingEmpty.tsx';

const RANGES: readonly MessageKey[] = [
  'review.range.0',
  'review.range.1',
  'review.range.2',
  'review.range.3',
  'review.range.4',
  'review.range.5',
  'review.range.6',
];

const LABELS = ['<1', '1–3', '3–7', '7–16', '16–35', '35–90', '90+'] as const;

const cardsOf = (data: LearnerData): SessionCard[] => {
  const byKey = new Map<string, SessionCard>();
  for (const lesson of Object.values(data.lessons)) for (const card of lessonCards(lesson)) byKey.set(card.key, card);
  return [...byKey.values()];
};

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
            <span key={label}>{label}</span>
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

function Content({ data, onStart }: { data: LearnerData; onStart: (cards: SessionCard[]) => void }): JSX.Element {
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
  const when = (day: string): string => (day === dayKey(now + DAY, timeZone) ? t('review.when.tomorrow') : formatLessonDate(day, false, language));
  const lead =
    counts.due > 0
      ? t('review.lead.new', { count: counts.new, limit: REVIEW_LIMIT })
      : counts.new > 0
        ? t('review.lead.wait', { count: counts.new, limit: REVIEW_LIMIT })
        : counts.next !== null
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
              onClick={() => onStart(buildReview(Date.now()))}
            >
              {t('review.start')}
            </button>
          )}
          <button
            type="button"
            className={secondary}
            disabled={trainer === null || buildRandom().length === 0}
            onClick={() => onStart(buildRandom())}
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
  const [cards, setCards] = useState<SessionCard[] | null>(null);
  const data = learner.status === 'loading' ? undefined : learner.data;
  const empty = data !== undefined && Object.keys(data.lessons).length === 0;
  if (cards !== null) return <TrainingSession cards={cards} onExit={() => setCards(null)} />;
  return (
    <ViewFrame title={t('view.review.title')}>
      {data === undefined || (learner.status === 'cached' && empty) ? (
        <Loading />
      ) : empty ? (
        <TrainingEmpty />
      ) : (
        <Content data={data} onStart={setCards} />
      )}
      <SyncNote />
    </ViewFrame>
  );
}
