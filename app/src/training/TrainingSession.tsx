import { outcomeOf } from '@repentitor/core/answer/check';
import { parseKey } from '@repentitor/core/entry/key';
import { gradeCard, type SessionCard } from '@repentitor/core/session/card';
import { answerRun, currentCard, startRun } from '@repentitor/core/session/run';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import { Fragment, type JSX, type KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerData, useTraining } from '../learner/LearnerData.tsx';
import { useSession } from '../session.tsx';
import { SessionLine } from './SessionLine.tsx';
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

export function TrainingSession({ cards, onExit }: { cards: readonly SessionCard[]; onExit: () => void }): JSX.Element {
  const t = useT();
  const learner = useLearnerData();
  const trainer = useTraining();
  const { setActive } = useSession();
  const [run, setRun] = useState(() => startRun(cards));
  const [answered, setAnswered] = useState<{ card: SessionCard; outcome: RatedOutcome } | null>(null);
  const [input, setInput] = useState('');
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

  useEffect(() => {
    if (answered !== null) {
      nextRef.current?.focus();
      return;
    }
    shownAt.current = Date.now();
    fieldRef.current?.focus();
  }, [answered]);

  const end = (): void => {
    finish();
    setActive(false);
    onExit();
  };

  const check = (): void => {
    const card = currentCard(run);
    if (card === null || answered !== null || input.trim() === '') return;
    const verdict = gradeCard(card, input);
    if (verdict === 'empty') return;
    const outcome = outcomeOf(verdict, 'none') as RatedOutcome;
    const ms = Date.now() - shownAt.current;
    trainer?.answer(card, outcome, false, ms);
    setRun(answerRun(run, { outcome, hinted: false, ms }));
    setAnswered({ card, outcome });
  };

  const next = (): void => {
    if (currentCard(run) === null) {
      end();
      return;
    }
    setAnswered(null);
    setInput('');
  };

  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.repeat || event.nativeEvent.isComposing) return;
    event.preventDefault();
    check();
  };

  const onNextKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.repeat) event.preventDefault();
  };

  const card = answered?.card ?? (currentCard(run) as SessionCard);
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
        <div className={styles.fieldBox} data-tone={answered === null ? undefined : toneOf(answered.outcome)}>
          <input
            ref={fieldRef}
            className={styles.field}
            aria-label={t('session.answer')}
            value={input}
            readOnly={answered !== null}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={onFieldKey}
          />
          {answered !== null && (
            <span className={styles.fieldMark}>
              <ToneIcon outcome={answered.outcome} />
            </span>
          )}
        </div>
      </div>
      {answered !== null && <VerdictBand card={answered.card} outcome={answered.outcome} />}
      <div className={styles.actions} data-line={line}>
        {answered === null ? (
          <button key="check" type="button" className={styles.action} onClick={check}>
            {t('session.check')}
          </button>
        ) : (
          <button key="next" ref={nextRef} type="button" className={styles.action} onClick={next} onKeyDown={onNextKey}>
            {t('session.next')}
          </button>
        )}
      </div>
    </ViewFrame>
  );
}
