import { mulberry32 } from '@repentitor/core/hint/ladder';
import type { SessionCard } from '@repentitor/core/session/card';
import { withoutModelCards } from '@repentitor/core/session/mix';
import { hardSet } from '@repentitor/core/session/sets';
import { suggestHard } from '@repentitor/core/srs/hard';
import { classOf } from '@repentitor/core/srs/outcome';
import type { EntryState } from '@repentitor/core/srs/state';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { type JSX, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import type { MessageKey } from '../i18n/catalogs.ts';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { entryKeysOf, statesOf } from '../learner/apply.ts';
import { useLearnerData, useTimeZone, useTraining } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { CapsText } from '../lessons/CapsText.tsx';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { ownTasksOf, type Task, tasksOf } from '../lessons/tasks.ts';
import { type ModelAvailability, useModel } from '../model/ModelCalls.tsx';
import { ArrowIcon, OfflineIcon } from '../nav/icons.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { localTime } from '../profile/reminders-text.ts';
import { primary, secondary, spinner, textButton } from '../theme/button.css.ts';
import { pressProps, useFocusFallback } from '../theme/press.ts';
import { canAsk } from '../training/availability-note.ts';
import { cardsOf, generatedCards, newSentenceEntries, type SentenceEntry, type SentenceItem } from '../training/cards.ts';
import { hidden } from '../training/session.css.ts';
import { TrainingSession } from '../training/TrainingSession.tsx';
import { Explain, ExplainStatus } from './Explain.tsx';
import * as form from './form.css.ts';
import { LibrarySwitch } from './Library.tsx';
import * as library from './library.css.ts';
import * as removed from './removed.css.ts';
import * as styles from './tricky.css.ts';
import * as words from './words.css.ts';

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

type RowProps = { row: Row; at: number | null; leadRef: RefObject<HTMLParagraphElement | null>; statusId: string };

function TrickyRow({ row, at, leadRef, statusId }: RowProps): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const trainer = useTraining();
  const { data: profile } = useProfile();
  const { task, lesson, state } = row;
  const titleLang = task.nativeTitle ? profile.nativeLanguage : 'en';
  return (
    <li className={styles.row}>
      <span>
        <span className={library.title} lang={titleLang} dir="auto">
          {task.type === 'correction' ? <CapsText text={task.title} ok /> : task.title}
        </span>
        {task.native !== undefined && (
          <span className={library.sub} lang={profile.nativeLanguage} dir="auto">
            {task.native}
          </span>
        )}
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
        {t(at === null ? 'tricky.mark' : 'tricky.unmark')}{' '}
        <span className={hidden} lang={titleLang} dir="auto">
          {task.title}
        </span>
      </button>
      {at !== null && <Explain entryKey={task.key} title={task.title} titleLang={titleLang} statusId={statusId} leadRef={leadRef} />}
    </li>
  );
}

type Run = 'idle' | 'busy' | 'failed';

function statusKey(availability: ModelAvailability, run: Run, none: boolean): MessageKey | null {
  if (availability.status === 'offline') return 'tricky.sentences.offline';
  if (availability.status === 'off') return availability.service ? 'model.paused' : 'tricky.sentences.off';
  if (run === 'busy') return 'tricky.sentences.busy';
  if (availability.status === 'wait') return 'tricky.sentences.wait';
  if (none) return 'tricky.sentences.none';
  if (run === 'failed') return 'tricky.sentences.failed';
  return null;
}

function NewSentences({
  entries,
  cards,
  onPractise,
  leadRef,
}: {
  entries: SentenceEntry[];
  cards: SessionCard[];
  onPractise: (set: SessionCard[]) => void;
  leadRef: RefObject<HTMLParagraphElement | null>;
}): JSX.Element {
  const t = useT();
  const timeZone = useTimeZone();
  const trainer = useTraining();
  const { data: profile } = useProfile();
  const { availability, call } = useModel('newSentences');
  const [run, setRun] = useState<Run>('idle');
  const noteId = useId();
  const buttonRef = useFocusFallback(leadRef);
  const unavailable = availability.status === 'offline' || availability.status === 'off';
  const key = statusKey(availability, run, entries.length === 0);
  const busy = run === 'busy';
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function generate(): Promise<void> {
    setRun('busy');
    const result = await call<{ items: SentenceItem[] }>({
      entries,
      profile: { nativeLanguage: profile.nativeLanguage, level: profile.level },
    });
    if (!mounted.current) return;
    if (!result.ok) {
      setRun(result.reason === 'failed' ? 'failed' : 'idle');
      return;
    }
    const sent = new Set(entries.map((entry) => entry.key));
    const generated = generatedCards(result.data.items, new Map(cards.filter((card) => sent.has(card.key)).map((card) => [card.key, card])));
    if (generated.length === 0) {
      setRun('failed');
      return;
    }
    setRun('idle');
    onPractise(generated);
  }

  return (
    <>
      {!unavailable && (
        <div className={words.suggest}>
          <button
            type="button"
            className={`${secondary} ${form.submit}`}
            ref={buttonRef}
            aria-busy={busy ? true : undefined}
            aria-describedby={key === null ? undefined : noteId}
            {...pressProps(busy || availability.status === 'wait' || trainer === null || entries.length === 0, generate)}
          >
            {busy && <span className={spinner} aria-hidden="true" />}
            {t('tricky.sentences')}
          </button>
        </div>
      )}
      <div role="status">
        {key !== null && (
          <p id={noteId} className={form.status}>
            {availability.status === 'offline' && (
              <span className={form.statusIcon}>
                <OfflineIcon />
              </span>
            )}
            {t(key, availability.status === 'wait' ? { time: localTime(availability.until, timeZone) } : undefined)}
          </p>
        )}
      </div>
    </>
  );
}

function Lists({ data, onPractise }: { data: LearnerData; onPractise: (set: SessionCard[]) => void }): JSX.Element {
  const t = useT();
  const trainer = useTraining();
  const available = canAsk(useModel('check').availability);
  const leadRef = useRef<HTMLParagraphElement>(null);
  const headingId = useId();
  const statusId = useId();
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const rows = rowsOf(data);
  const marked = markedOf(rows);
  const confused = confusedOf(rows);
  const cards = cardsOf(data);
  const set = hardSet(withoutModelCards(cards, available), statesOf(data), mulberry32(seed));
  const entries = newSentenceEntries(
    marked.map((row) => row.task.key),
    cards.filter((card) => card.type !== 'translate'),
  );
  return (
    <>
      <p ref={leadRef} tabIndex={-1} className={removed.lead}>
        {t('tricky.lead')}
      </p>
      {marked.length > 0 && <ExplainStatus id={statusId} />}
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
          <NewSentences entries={entries} cards={cards} onPractise={onPractise} leadRef={leadRef} />
          <ul aria-label={t('view.tricky.title')} className={library.list}>
            {marked.map((row) => (
              <TrickyRow key={row.task.key} row={row} at={row.at} leadRef={leadRef} statusId={statusId} />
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
                <TrickyRow key={row.task.key} row={row} at={null} leadRef={leadRef} statusId={statusId} />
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
    return <TrainingSession cards={started} mode="hard" onExit={() => setStarted(null)} />;
  }

  const data = learner.status === 'loading' ? undefined : learner.data;
  return (
    <ViewFrame title={t('view.library.title')}>
      <LibrarySwitch current="tricky" />
      {data === undefined || (learner.status === 'cached' && Object.keys(data.lessons).length === 0) ? (
        <Loading />
      ) : (
        <Lists data={data} onPractise={setStarted} />
      )}
    </ViewFrame>
  );
}
