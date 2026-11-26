import { outcomeOf } from '@repentitor/core/answer/check';
import { parseKey } from '@repentitor/core/entry/key';
import { type HintStep, hintLadder } from '@repentitor/core/hint/ladder';
import { gradeCard, type SessionCard } from '@repentitor/core/session/card';
import { answerRun, currentCard, skipRun, startRun } from '@repentitor/core/session/run';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import { Fragment, type JSX, type KeyboardEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerData, useTraining } from '../learner/LearnerData.tsx';
import { useSession } from '../session.tsx';
import { ChoiceOptions } from './ChoiceOptions.tsx';
import { HintButton, HintRows } from './HintRows.tsx';
import { SessionLine } from './SessionLine.tsx';
import { SkipDialog } from './SkipDialog.tsx';
import * as styles from './session.css.ts';
import { ToneIcon, toneOf, VerdictBand } from './VerdictBand.tsx';

const GAP = '___';

function Prompt({ text }: { text: string }): JSX.Element {
  let start = 0;
  return (
    <p className={styles.prompt}>
      {text.split(GAP).map((part, index) => {
        const key = start;
        start += part.length + GAP.length;
        return (
          <Fragment key={key}>
            {index > 0 && (
              <span className={styles.gap}>
                <span className={styles.hidden}>{GAP}</span>
              </span>
            )}
            {part}
          </Fragment>
        );
      })}
    </p>
  );
}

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

export function TrainingSession({ cards, onExit }: { cards: readonly SessionCard[]; onExit: () => void }): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const trainer = useTraining();
  const { setActive } = useSession();
  const [run, setRun] = useState(() => startRun(cards));
  const [answered, setAnswered] = useState<{ card: SessionCard; outcome: RatedOutcome } | null>(null);
  const [input, setInput] = useState('');
  const [shown, setShown] = useState(0);
  const [skipping, setSkipping] = useState(false);
  const shownAt = useRef(0);
  const ended = useRef(false);
  const latestTrainer = useRef(trainer);
  const fieldRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    latestTrainer.current = trainer;
  }, [trainer]);

  const finish = useCallback((): void => {
    if (ended.current) return;
    ended.current = true;
    latestTrainer.current?.end();
  }, []);

  useEffect(() => {
    ended.current = false;
    setActive(true);
    return () => {
      finish();
      setActive(false);
    };
  }, [finish, setActive]);

  const card = answered?.card ?? (currentCard(run) as SessionCard);

  useEffect(() => {
    if (answered !== null) {
      nextRef.current?.focus();
      return;
    }
    shownAt.current = Date.now();
    if (card.options === null) fieldRef.current?.focus();
  }, [answered, card]);

  const end = (): void => {
    finish();
    setActive(false);
    onExit();
  };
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

  const pick = (option: string): void => {
    if (answered !== null) return;
    setInput(option);
    answer(option);
  };

  const next = (): void => {
    if (currentCard(run) === null) {
      end();
      return;
    }
    setAnswered(null);
    setInput('');
    setShown(0);
  };

  const skip = (): void => {
    trainer?.skip(card, Date.now() - shownAt.current);
    setSkipping(false);
    const after = skipRun(run);
    if (currentCard(after) === null) {
      end();
      return;
    }
    setRun(after);
    setInput('');
    setShown(0);
  };

  const onNextKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.repeat) event.preventDefault();
  };

  const entry = parseKey(card.key);
  const lesson = entry.kind === 'own' || learner.status === 'loading' ? undefined : learner.data.lessons[entry.lessonId];
  const line = entry.kind === 'exercise' ? 'grammar' : 'items';
  return (
    <ViewFrame
      title={t(`session.type.${card.type}`)}
      line={line}
      {...(lesson && { roundel: lesson })}
      action={
        <button type="button" className={styles.end} onClick={end}>
          {t('session.end')}
        </button>
      }
    >
      <p role="status" className={styles.hidden}>
        {answered === null ? '' : t(`session.verdict.${answered.outcome}`)}
      </p>
      <SessionLine marks={run.marks} total={run.queue.length} at={answered === null ? run.at : run.at - 1} line={line} />
      <div className={styles.stage} data-line={line}>
        <div className={styles.promptBlock}>
          {card.cue && <p className={styles.cue}>{card.cue}</p>}
          <Prompt text={card.prompt} />
        </div>
        {card.options === null ? (
          <TypedField fieldRef={fieldRef} value={input} outcome={answered?.outcome} onChange={setInput} onEnter={check} />
        ) : (
          <ChoiceOptions card={card} picked={answered === null ? null : input} onPick={pick} />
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
                <HintButton key="hint" shown={shown} total={steps.length} onTap={() => setShown(shown + 1)} />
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
      <SkipDialog open={skipping} onSkip={skip} onCancel={() => setSkipping(false)} />
    </ViewFrame>
  );
}
