import { outcomeOf } from '@repentitor/core/answer/check';
import { parseKey } from '@repentitor/core/entry/key';
import { type HintStep, hintLadder } from '@repentitor/core/hint/ladder';
import { gradeCard, type SessionCard } from '@repentitor/core/session/card';
import { answerRun, currentCard, type Run, redoWrong, skipRun, startRun } from '@repentitor/core/session/run';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import type { SessionMode } from '@repentitor/core/stats/telemetry';
import {
  type Dispatch,
  type JSX,
  type KeyboardEvent,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useTraining } from '../learner/LearnerData.tsx';
import { useSession } from '../session.tsx';
import { ChoiceOptions } from './ChoiceOptions.tsx';
import { useCardLesson } from './card-lesson.ts';
import { HintButton, HintRows } from './HintRows.tsx';
import { Prompt } from './Prompt.tsx';
import { SessionLine } from './SessionLine.tsx';
import { SkipDialog } from './SkipDialog.tsx';
import { Summary } from './Summary.tsx';
import * as styles from './session.css.ts';
import { ToneIcon, toneOf, VerdictBand } from './VerdictBand.tsx';

type TypedFieldProps = {
  fieldRef: RefObject<HTMLInputElement | null>;
  value: string;
  outcome: RatedOutcome | undefined;
  onChange: (value: string) => void;
  onEnter: () => void;
};

function TypedField({ fieldRef, value, outcome, onChange, onEnter }: TypedFieldProps): JSX.Element {
  const t = useT();
  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.repeat || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onEnter();
  };
  return (
    <div className={styles.fieldBox} data-tone={outcome === undefined ? undefined : toneOf(outcome)}>
      <input
        ref={fieldRef}
        className={styles.field}
        aria-label={t('session.answer')}
        value={value}
        readOnly={outcome !== undefined}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKey}
      />
      {outcome !== undefined && (
        <span className={styles.fieldMark}>
          <ToneIcon outcome={outcome} />
        </span>
      )}
    </div>
  );
}

type CardViewProps = {
  run: Run;
  setRun: Dispatch<SetStateAction<Run>>;
  onEnd: () => void;
  onFinish: () => void;
};

function CardView({ run, setRun, onEnd, onFinish }: CardViewProps): JSX.Element {
  const t = useT();
  const trainer = useTraining();
  const [answered, setAnswered] = useState<{ card: SessionCard; outcome: RatedOutcome } | null>(null);
  const [input, setInput] = useState('');
  const [shown, setShown] = useState(0);
  const [skipping, setSkipping] = useState(false);
  const shownAt = useRef(0);
  const fieldRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);

  const card = answered?.card ?? (currentCard(run) as SessionCard);

  useEffect(() => {
    if (answered !== null) {
      nextRef.current?.focus();
      return;
    }
    shownAt.current = Date.now();
    (card.options === null ? fieldRef : optionsRef).current?.focus();
  }, [answered, card]);

  const steps = useMemo(() => hintLadder(card.type, card.answer, card.key, card.type === 'fix' ? card.prompt : ''), [card]);

  const answer = (given: string): void => {
    if (answered !== null) return;
    const verdict = gradeCard(card, given);
    if (verdict === 'empty') return;
    const outcome = outcomeOf(verdict, shown === 0 ? 'none' : (steps[shown - 1] as HintStep).hints) as RatedOutcome;
    const ms = Date.now() - shownAt.current;
    trainer?.answer(card, outcome, shown > 0, ms);
    setRun(answerRun(run, { outcome, hinted: shown > 0, ms }));
    setAnswered({ card, outcome });
  };

  const check = (): void => {
    if (input.trim() !== '') answer(input);
  };

  const hint = (): void => {
    trainer?.hint(card);
    setShown(shown + 1);
  };

  const pick = (option: string): void => {
    if (answered !== null) return;
    setInput(option);
    answer(option);
  };

  const next = (): void => {
    if (currentCard(run) === null) {
      onFinish();
      return;
    }
    setAnswered(null);
    setInput('');
    setShown(0);
  };

  const leave = (): void => {
    setSkipping(false);
    const after = skipRun(run);
    setRun(after);
    if (currentCard(after) === null) {
      onFinish();
      return;
    }
    setInput('');
    setShown(0);
  };

  const skip = (): void => {
    trainer?.skip(card, Date.now() - shownAt.current);
    leave();
  };

  const remove = (): void => {
    trainer?.remove(card.key);
    leave();
  };

  const onNextKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.repeat) event.preventDefault();
  };

  const { line, lesson } = useCardLesson(card);
  return (
    <ViewFrame
      title={t(`session.type.${card.type}`)}
      line={line}
      {...(lesson && { roundel: lesson })}
      action={
        <button type="button" className={styles.end} onClick={onEnd}>
          {t('session.end')}
        </button>
      }
    >
      <div className={styles.page}>
        <p role="status" className={styles.hidden}>
          {answered === null ? '' : t(`session.verdict.${answered.outcome}`)}
        </p>
        <SessionLine marks={run.marks} total={run.queue.length} at={answered === null ? run.at : run.at - 1} line={line} />
        <div className={styles.stage} data-line={line}>
          <div className={styles.promptFrame}>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard scrolls the prompt block only once it can take focus */}
            <div className={styles.promptBlock} tabIndex={0}>
              {card.cue && parseKey(card.key).kind !== 'exercise' && <p className={styles.cue}>{card.cue}</p>}
              <Prompt text={card.prompt} />
            </div>
          </div>
          {card.options === null ? (
            <TypedField fieldRef={fieldRef} value={input} outcome={answered?.outcome} onChange={setInput} onEnter={check} />
          ) : (
            <ChoiceOptions groupRef={optionsRef} card={card} picked={answered === null ? null : input} onPick={pick} />
          )}
          {answered === null && shown > 0 && <HintRows step={steps[shown - 1] as HintStep} used={shown === steps.length} />}
        </div>
        {answered !== null && <VerdictBand card={answered.card} outcome={answered.outcome} />}
        <div className={styles.actions} data-line={line}>
          {answered === null ? (
            <>
              <button key="skip" type="button" className={styles.plain} onClick={() => setSkipping(true)}>
                {t('session.skip')}
              </button>
              {card.options === null && (
                <>
                  <HintButton key="hint" shown={shown} total={steps.length} onTap={hint} />
                  <button key="check" type="button" className={styles.action} onClick={check}>
                    {t('session.check')}
                  </button>
                </>
              )}
            </>
          ) : (
            <button key="next" ref={nextRef} type="button" className={styles.action} onClick={next} onKeyDown={onNextKey}>
              {t('session.next')}
            </button>
          )}
        </div>
        <SkipDialog
          open={skipping}
          line={line}
          onSkip={skip}
          onRemove={trainer === null || parseKey(card.key).kind === 'own' ? undefined : remove}
          onCancel={() => setSkipping(false)}
        />
      </div>
    </ViewFrame>
  );
}

function Round({
  cards,
  mode,
  onExit,
  onRedo,
}: {
  cards: readonly SessionCard[];
  mode: SessionMode;
  onExit: () => void;
  onRedo: (cards: SessionCard[]) => void;
}): JSX.Element {
  const trainer = useTraining();
  const { setActive } = useSession();
  const [run, setRun] = useState(() => startRun(cards));
  const [startedAt] = useState(() => Date.now());
  const [finishedAt, setFinishedAt] = useState<number | null>(null);
  const ended = useRef(false);
  const latestTrainer = useRef(trainer);
  const latestRun = useRef(run);

  useEffect(() => {
    latestTrainer.current = trainer;
    latestRun.current = run;
  }, [trainer, run]);

  const finish = useCallback(
    (counts: boolean): void => {
      if (ended.current) return;
      ended.current = true;
      latestTrainer.current?.end(counts && latestRun.current.tally.n > 0 ? mode : null);
    },
    [mode],
  );

  useEffect(() => {
    ended.current = false;
    setActive(true);
    return () => {
      finish(false);
      setActive(false);
    };
  }, [finish, setActive]);

  const end = (): void => {
    finish(true);
    setActive(false);
    onExit();
  };

  const finishRound = (): void => {
    finish(true);
    setFinishedAt(Date.now());
  };

  if (finishedAt !== null) {
    const minutes = Math.max(1, Math.round((finishedAt - startedAt) / 60000));
    return <Summary run={run} minutes={minutes} onRedo={() => onRedo(redoWrong(run))} onDone={end} />;
  }
  return <CardView run={run} setRun={setRun} onEnd={end} onFinish={finishRound} />;
}

type TrainingSessionProps = { cards: readonly SessionCard[]; mode: Exclude<SessionMode, 'redo'>; onExit: () => void };

export function TrainingSession({ cards, mode, onExit }: TrainingSessionProps): JSX.Element {
  const [round, setRound] = useState({ id: 0, cards });
  return (
    <Round
      key={round.id}
      cards={round.cards}
      mode={round.id === 0 ? mode : 'redo'}
      onExit={onExit}
      onRedo={(redo) => setRound({ id: round.id + 1, cards: redo })}
    />
  );
}
