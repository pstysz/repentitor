import { mulberry32 } from '@repentitor/core/hint/ladder';
import type { SessionCard } from '@repentitor/core/session/card';
import { hardSet } from '@repentitor/core/session/sets';
import { suggestHard } from '@repentitor/core/srs/hard';
import { classOf } from '@repentitor/core/srs/outcome';
import type { EntryState } from '@repentitor/core/srs/state';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { type JSX, type RefObject, useId, useRef, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { entryKeysOf, statesOf } from '../learner/apply.ts';
import { useLearnerData, useTimeZone, useTraining } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { CapsText } from '../lessons/CapsText.tsx';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { ownTasksOf, type Task, tasksOf } from '../lessons/tasks.ts';
import { ArrowIcon } from '../nav/icons.tsx';
import { primary, textButton } from '../theme/button.css.ts';
import { cardsOf } from '../training/cards.ts';
import { hidden } from '../training/session.css.ts';
import { TrainingSession } from '../training/TrainingSession.tsx';
import { Explain, ExplainStatus, ExplanationsProvider } from './Explain.tsx';
import { LibrarySwitch } from './Library.tsx';
import * as library from './library.css.ts';
import * as removed from './removed.css.ts';
import * as styles from './tricky.css.ts';

const CONFUSED_LIMIT = 12;

type Row = { task: Task; lesson: LessonDoc | null; state: EntryState };

type Marked = Row & { at: number };

const rowsOf = (data: LearnerData): Row[] => {
  const keys = new Set(entryKeysOf(data));
  const states = statesOf(data);
  const tasks = [
    ...Object.values(data.lessons).flatMap((lesson) => tasksOf(lesson).map((task) => ({ task, lesson }))),
    ...ownTasksOf(data.words).map((task) => ({ task, lesson: null })),
  ];
  return tasks.flatMap(({ task, lesson }) => {
    const state = states[task.key];
    return keys.has(task.key) && state !== undefined ? [{ task, lesson, state }] : [];
  });
};

const markedOf = (rows: readonly Row[]): Marked[] =>
  rows.flatMap((row) => (row.state.hard?.state === 'hard' ? [{ ...row, at: row.state.hard.at }] : [])).sort((a, b) => b.at - a.at);

const lastAnswerAt = (state: EntryState): number => Math.max(...state.recent.map((answer) => answer.t));

const confusedOf = (rows: readonly Row[]): Row[] =>
  rows
    .filter((row) => suggestHard(row.state))
    .sort((a, b) => lastAnswerAt(b.state) - lastAnswerAt(a.state))
    .slice(0, CONFUSED_LIMIT);

const wrongOf = (state: EntryState): number => state.recent.filter((answer) => classOf(answer.o) === 'wrong').length;

type RowProps = { row: Row; at: number | null; leadRef: RefObject<HTMLParagraphElement | null> };

function TrickyRow({ row, at, leadRef }: RowProps): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const trainer = useTraining();
  const { task, lesson, state } = row;
  return (
    <li className={styles.row}>
      <span>
        <span className={library.title}>{task.type === 'correction' ? <CapsText text={task.title} ok /> : task.title}</span>
        {task.native !== undefined && <span className={library.sub}>{task.native}</span>}
        <span className={removed.meta}>
          {lesson === null ? t('view.words.title') : t('removed.place', { kind: lesson.kind, number: lesson.number, type: task.type })}
        </span>
        <span className={removed.meta}>
          {at !== null && `${t('tricky.marked', { date: formatRemovalDate(at, timeZone, language) })} · `}
          <strong>{wrongOf(state)}</strong> {t('tricky.wrong', { total: state.recent.length })}
        </span>
      </span>
      <button
        type="button"
        className={`${textButton} ${removed.action}`}
        disabled={trainer === null}
        onClick={() => {
          trainer?.setHard(task.key, at === null);
          leadRef.current?.focus();
        }}
      >
        {t(at === null ? 'tricky.mark' : 'tricky.unmark')} <span className={hidden}>{task.title}</span>
      </button>
      {at !== null && <Explain entryKey={task.key} title={task.title} />}
    </li>
  );
}

function Lists({ data, onPractise }: { data: LearnerData; onPractise: (set: SessionCard[]) => void }): JSX.Element {
  const t = useT();
  const trainer = useTraining();
  const leadRef = useRef<HTMLParagraphElement>(null);
  const headingId = useId();
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const rows = rowsOf(data);
  const marked = markedOf(rows);
  const confused = confusedOf(rows);
  const set = hardSet(cardsOf(data), statesOf(data), mulberry32(seed));
  return (
    <>
      <p ref={leadRef} tabIndex={-1} className={removed.lead}>
        {t('tricky.lead')}
      </p>
      {marked.length > 0 && <ExplainStatus />}
      {marked.length === 0 ? (
        <p role="status" className={library.empty}>
          {t('tricky.empty')}
        </p>
      ) : (
        <>
          <button
            type="button"
            className={`${primary} ${styles.practise}`}
            disabled={trainer === null || set.length === 0}
            onClick={() => onPractise(set)}
          >
            {t('tricky.practise')}
            <ArrowIcon />
          </button>
          <ul aria-label={t('view.tricky.title')} className={library.list}>
            {marked.map((row) => (
              <TrickyRow key={row.task.key} row={row} at={row.at} leadRef={leadRef} />
            ))}
          </ul>
        </>
      )}
      <section aria-labelledby={headingId} className={styles.confused}>
        <h2 id={headingId} className={styles.heading}>
          {t('tricky.confused.title')}
        </h2>
        {confused.length === 0 ? (
          <p className={styles.confusedMeta}>{t('tricky.confused.empty')}</p>
        ) : (
          <>
            <p className={styles.confusedMeta}>{t('tricky.confused.meta')}</p>
            <ul className={library.list}>
              {confused.map((row) => (
                <TrickyRow key={row.task.key} row={row} at={null} leadRef={leadRef} />
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}

export function HardEntries(): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const [started, setStarted] = useState<SessionCard[] | null>(null);

  if (started !== null) {
    return (
      <ExplanationsProvider>
        <TrainingSession cards={started} mode="hard" onExit={() => setStarted(null)} />
      </ExplanationsProvider>
    );
  }

  const data = learner.status === 'loading' ? undefined : learner.data;
  return (
    <ExplanationsProvider>
      <ViewFrame title={t('view.library.title')}>
        <LibrarySwitch current="tricky" />
        {data === undefined || (learner.status === 'cached' && Object.keys(data.lessons).length === 0) ? (
          <Loading />
        ) : (
          <Lists data={data} onPractise={setStarted} />
        )}
      </ViewFrame>
    </ExplanationsProvider>
  );
}
