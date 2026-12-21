import { sameAnswer, type Verdict } from '@repentitor/core/answer/check';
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
import { useTraining } from '../learner/LearnerData.tsx';
import { type ModelAvailability, type ModelResult, useModel } from '../model/ModelCalls.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { spinner } from '../theme/button.css.ts';
import { canAsk, type Unavailable, useAvailabilityNote } from './availability-note.ts';
import * as styles from './session.css.ts';
import type { CheckBox, Checked, ModelCheck } from './VerdictBand.tsx';

export type Answered = {
  card: SessionCard;
  outcome: RatedOutcome;
  verdict: Exclude<Verdict, 'empty'>;
  given: string;
  hinted: boolean;
  gaveUp: boolean;
};

const differs = (card: SessionCard, given: string, corrected: string): boolean =>
  corrected.trim() !== '' && !sameAnswer(corrected, given, card.target.strictPunct);

const settle = (result: ModelResult<ModelCheck>, card: SessionCard, given: string, again: boolean): Checked | undefined => {
  if (result.ok) return { status: 'done', check: result.data, corrected: differs(card, given, result.data.corrected) };
  return result.reason === 'failed' || (again && result.reason === 'wait') ? { status: 'failed' } : undefined;
};

const typedMiss = ({ card, verdict, gaveUp }: Answered): boolean =>
  !gaveUp && card.options === null && card.type !== 'translate' && (verdict === 'wrong' || verdict === 'alt');

type AnswerCheck = {
  availability: ModelAvailability;
  checked: Checked | undefined;
  box: CheckBox | undefined;
  askable: boolean;
  busy: boolean;
  ask: () => void;
  clear: () => void;
};

export function useAnswerCheck(answered: Answered | null, setRun: Dispatch<SetStateAction<Run>>): AnswerCheck {
  const trainer = useTraining();
  const checker = useModel('check');
  const { data: profile } = useProfile();
  const [checked, setChecked] = useState<Checked | undefined>();
  const checking = useRef<object | null>(null);
  const resent = useRef<Answered | null>(null);
  const [asked, setAsked] = useState<Answered | null>(null);
  const availability = checker.availability;

  useEffect(
    () => () => {
      checking.current = null;
    },
    [],
  );

  const start = (done: Answered, automatic = false): void => {
    if (availability.status !== 'on' || done.verdict === 'correct' || done.gaveUp) return;
    setAsked(automatic ? null : done);
    const verdict = done.verdict;
    trainer?.ask();
    const mine = {};
    checking.current = mine;
    setChecked({ status: 'loading' });
    const { card, given } = done;
    const again = automatic && resent.current === done;
    void checker
      .call<ModelCheck>({
        card: { type: card.type, prompt: card.prompt, answer: card.answer, accept: card.target.accept, given, verdict },
        profile: { nativeLanguage: profile.nativeLanguage, level: profile.level },
      })
      .then((result) => {
        if (checking.current !== mine) return;
        checking.current = null;
        if (automatic && !result.ok && result.reason === 'wait') resent.current = done;
        const settled = settle(result, card, given, again);
        if (settled === undefined && !automatic) setAsked(null);
        setChecked(settled);
      });
  };

  const auto = useEffectEvent((done: Answered) => start(done, true));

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

  const translated = answered?.card.type === 'translate' && answered.verdict !== 'correct' && !answered.gaveUp;
  return {
    availability,
    checked,
    box: checked ?? (translated && availability.status !== 'on' ? availability : undefined),
    askable:
      answered !== null && ((typedMiss(answered) && checked === undefined) || (translated && asked !== answered && checked?.status === 'failed')),
    busy: answered !== null && asked === answered && checked?.status === 'loading',
    ask: () => {
      if (answered !== null) start(answered);
    },
    clear: () => {
      checking.current = null;
      setAsked(null);
      setChecked(undefined);
    },
  };
}

function AskNote({ availability, id }: { availability: Unavailable; id: string }): JSX.Element {
  const note = useAvailabilityNote('check');
  return (
    <p id={id} className={styles.checkLabel}>
      {note(availability)}
    </p>
  );
}

type AnsweredActionsProps = {
  answered: Answered;
  check: AnswerCheck;
  nextRef: RefObject<HTMLButtonElement | null>;
  onNext: () => void;
  onCount: (done: Answered) => void;
};

export function AnsweredActions({ answered, check, nextRef, onNext, onCount }: AnsweredActionsProps): JSX.Element {
  const t = useT();
  const noteId = useId();
  const { availability, checked, askable, busy } = check;
  const waiting = availability.status === 'wait';
  const countable = answered.outcome === 'wrong' && !answered.hinted && checked?.status === 'done' && checked.check.verdict !== 'wrong';
  const onNextKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.repeat) event.preventDefault();
  };
  const ask = (): void => {
    check.ask();
    nextRef.current?.focus();
  };
  return (
    <>
      {countable && (
        <button type="button" className={styles.action} onClick={() => onCount(answered)}>
          {t('session.check.count')}
        </button>
      )}
      <button ref={nextRef} type="button" className={countable ? styles.secondRow : styles.action} onClick={onNext} onKeyDown={onNextKey}>
        {t('session.next')}
      </button>
      {((askable && canAsk(availability)) || busy) && (
        <button
          type="button"
          className={styles.hintButton}
          disabled={busy || waiting}
          aria-busy={busy || undefined}
          aria-describedby={askable && waiting ? noteId : undefined}
          onClick={ask}
        >
          {busy && <span className={spinner} aria-hidden="true" />}
          {t('session.check.ask')}
        </button>
      )}
      {askable && availability.status !== 'on' && <AskNote availability={availability} id={noteId} />}
    </>
  );
}
