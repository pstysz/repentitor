import { checkAnswer, type Verdict } from '@repentitor/core/answer/check';
import type { SessionCard } from '@repentitor/core/session/card';
import { dropModelCards, type Run } from '@repentitor/core/session/run';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import {
  type Dispatch,
  type JSX,
  type KeyboardEvent,
  type RefObject,
  type SetStateAction,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone, useTraining } from '../learner/LearnerData.tsx';
import { type ModelAvailability, useModel } from '../model/ModelCalls.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { localTime } from '../profile/reminders-text.ts';
import * as styles from './session.css.ts';
import type { CheckBox, Checked, ModelCheck } from './VerdictBand.tsx';

export type Answered = { card: SessionCard; outcome: RatedOutcome; verdict: Exclude<Verdict, 'empty'>; given: string; hinted: boolean };

const differs = (card: SessionCard, given: string, corrected: string): boolean =>
  corrected.trim() !== '' && checkAnswer(corrected, { ...card.target, accept: [given], alt: [], strictSpelling: true }) !== 'correct';

type AnswerCheck = {
  availability: ModelAvailability;
  checked: Checked | undefined;
  box: CheckBox | undefined;
  ask: () => void;
  clear: () => void;
};

export function useAnswerCheck(answered: Answered | null, setRun: Dispatch<SetStateAction<Run>>): AnswerCheck {
  const trainer = useTraining();
  const checker = useModel('check');
  const { data: profile } = useProfile();
  const [checked, setChecked] = useState<Checked | undefined>();
  const checking = useRef<object | null>(null);
  const availability = checker.availability;

  useEffect(
    () => () => {
      checking.current = null;
    },
    [],
  );

  const start = (done: Answered): void => {
    if (availability.status !== 'on' || done.verdict === 'correct') return;
    const verdict = done.verdict;
    trainer?.ask();
    const mine = {};
    checking.current = mine;
    setChecked({ status: 'loading' });
    const { card, given } = done;
    void checker
      .call<ModelCheck>({
        card: { type: card.type, prompt: card.prompt, answer: card.answer, accept: card.target.accept, given, verdict },
        profile: { nativeLanguage: profile.nativeLanguage, level: profile.level },
      })
      .then((result) => {
        if (checking.current !== mine) return;
        checking.current = null;
        if (result.ok) setChecked({ status: 'done', check: result.data, corrected: differs(card, given, result.data.corrected) });
        else setChecked(result.reason === 'failed' ? { status: 'failed' } : undefined);
      });
  };

  const auto = useEffectEvent(start);

  useEffect(() => {
    if (answered?.card.type === 'translate' && checked === undefined && availability.status === 'on') auto(answered);
  }, [answered, checked, availability.status]);

  useEffect(() => {
    if (availability.status !== 'off') return;
    setRun((current) => {
      const after = dropModelCards(current, answered === null ? current.at + 1 : current.at);
      return after.queue.length === current.queue.length ? current : after;
    });
  }, [availability.status, answered, setRun]);

  const translated = answered?.card.type === 'translate' && answered.verdict !== 'correct';
  return {
    availability,
    checked,
    box: checked ?? (translated && availability.status !== 'on' ? availability : undefined),
    ask: () => {
      if (answered !== null) start(answered);
    },
    clear: () => {
      checking.current = null;
      setChecked(undefined);
    },
  };
}

function AskNote({ availability, id }: { availability: Exclude<ModelAvailability, { status: 'on' }>; id: string }): JSX.Element {
  const t = useT();
  const timeZone = useTimeZone();
  return (
    <p id={id} className={styles.checkLabel}>
      {availability.status === 'wait'
        ? t('session.check.wait', { time: localTime(availability.until, timeZone) })
        : t(`session.check.${availability.status}`)}
    </p>
  );
}

type AnsweredActionsProps = {
  answered: Answered;
  line: string;
  check: AnswerCheck;
  nextRef: RefObject<HTMLButtonElement | null>;
  onNext: () => void;
  onCount: (done: Answered) => void;
};

export function AnsweredActions({ answered, line, check, nextRef, onNext, onCount }: AnsweredActionsProps): JSX.Element {
  const t = useT();
  const noteId = useId();
  const { availability, checked } = check;
  const askable =
    answered.card.options === null &&
    answered.card.type !== 'translate' &&
    (answered.verdict === 'wrong' || answered.verdict === 'alt') &&
    checked === undefined;
  const countable = answered.outcome === 'wrong' && !answered.hinted && checked?.status === 'done' && checked.check.verdict !== 'wrong';
  const onNextKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.repeat) event.preventDefault();
  };
  const ask = (): void => {
    check.ask();
    nextRef.current?.focus();
  };
  return (
    <div className={styles.stackedActions} data-line={line}>
      {countable && (
        <button type="button" className={styles.action} onClick={() => onCount(answered)}>
          {t('session.check.count')}
        </button>
      )}
      <button ref={nextRef} type="button" className={countable ? styles.secondRow : styles.action} onClick={onNext} onKeyDown={onNextKey}>
        {t('session.next')}
      </button>
      {askable && (availability.status === 'on' || availability.status === 'wait') && (
        <button
          type="button"
          className={styles.secondRow}
          disabled={availability.status === 'wait'}
          aria-describedby={availability.status === 'wait' ? noteId : undefined}
          onClick={ask}
        >
          {t('session.check.ask')}
        </button>
      )}
      {askable && availability.status !== 'on' && <AskNote availability={availability} id={noteId} />}
    </div>
  );
}
