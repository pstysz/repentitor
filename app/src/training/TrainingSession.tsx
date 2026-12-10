import { outcomeOf } from '@repentitor/core/answer/check';
import { parseKey } from '@repentitor/core/entry/key';
import { type HintStep, hintLadder } from '@repentitor/core/hint/ladder';
import { gradeCard, type SessionCard } from '@repentitor/core/session/card';
import { withoutModelCards } from '@repentitor/core/session/mix';
import { answerRun, currentCard, overrideRun, type Run, redoWrong, skipRun, startRun } from '@repentitor/core/session/run';
import { suggestHard } from '@repentitor/core/srs/hard';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import type { EntryState } from '@repentitor/core/srs/state';
import type { SessionMode } from '@repentitor/core/stats/telemetry';
import { REPORT_TEXT_MAX } from '@repentitor/core/store/report';
import {
  type ChangeEvent,
  type CSSProperties,
  type Dispatch,
  type JSX,
  type KeyboardEvent,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type Line, ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { statesOf } from '../learner/apply.ts';
import { useLearnerData, useTraining } from '../learner/LearnerData.tsx';
import type { LearnerData } from '../learner/port.ts';
import { ownTasksOf, tasksOf } from '../lessons/tasks.ts';
import { type ModelResult, useModel } from '../model/ModelCalls.tsx';
import { ToastSlot, useToast } from '../notices/toast.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { ReportForm } from '../reports/ReportForm.tsx';
import { useSession } from '../session.tsx';
import { help } from '../views/form.css.ts';
import { type Answered, AnsweredActions, useAnswerCheck } from './AnswerCheck.tsx';
import { canAsk } from './availability-note.ts';
import { ChoiceOptions } from './ChoiceOptions.tsx';
import { useCardLesson } from './card-lesson.ts';
import { isGenerated, shownCue } from './cards.ts';
import { type Description, HintButton, HintRows } from './HintRows.tsx';
import { useKeyboardInset } from './keyboard-inset.ts';
import { Prompt, promptLang } from './Prompt.tsx';
import { SessionLine } from './SessionLine.tsx';
import { SkipDialog } from './SkipDialog.tsx';
import { Summary } from './Summary.tsx';
import * as styles from './session.css.ts';
import { MoreMenu, ToneIcon, toneOf, VerdictBand } from './VerdictBand.tsx';

type TypedFieldProps = {
  fieldRef: RefObject<HTMLElement | null>;
  multiline: boolean;
  value: string;
  outcome: RatedOutcome | undefined;
  onChange: (value: string) => void;
  onEnter: () => void;
};

function TypedField({ fieldRef, multiline, value, outcome, onChange, onEnter }: TypedFieldProps): JSX.Element {
  const t = useT();
  const helpId = useId();
  const onKey = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.repeat || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onEnter();
  };
  const props = {
    ref: (node: HTMLElement | null) => {
      fieldRef.current = node;
    },
    'aria-label': t('session.answer'),
    value,
    readOnly: outcome !== undefined,
    autoComplete: 'off',
    autoCapitalize: 'off',
    autoCorrect: 'off',
    spellCheck: false,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
    onKeyDown: onKey,
  };
  const box = (
    <div className={styles.fieldBox} data-tone={outcome === undefined ? undefined : toneOf(outcome)}>
      {multiline ? (
        <textarea {...props} className={`${styles.field} ${styles.area}`} aria-describedby={outcome === undefined ? helpId : undefined} />
      ) : (
        <input {...props} className={styles.field} />
      )}
      {outcome !== undefined && (
        <span className={styles.fieldMark}>
          <ToneIcon outcome={outcome} />
        </span>
      )}
    </div>
  );
  if (!multiline) return box;
  return (
    <div className={styles.fieldWrap}>
      {box}
      {outcome === undefined && (
        <p id={helpId} className={help}>
          {t('session.answerHelp')}
        </p>
      )}
    </div>
  );
}

type Asked = ReadonlySet<string>;

const without = (asked: Asked, key: string): Asked => new Set([...asked].filter((item) => item !== key));

const remember = (
  result: ModelResult<{ hint: string }>,
  key: string,
  hints: Map<string, string>,
  setAsked: Dispatch<SetStateAction<Asked>>,
): void => {
  if (result.ok) hints.set(key, result.data.hint);
  if (result.ok || result.reason !== 'failed') setAsked((asked) => without(asked, key));
};

const titleOf = (data: LearnerData, key: string): string | undefined =>
  [...Object.values(data.lessons).flatMap(tasksOf), ...ownTasksOf(data.words)].find((task) => task.key === key)?.title;

function useAnswer(): (key: string, answer: () => Record<string, EntryState> | undefined) => EntryState | undefined {
  const t = useT();
  const toast = useToast();
  const learner = useLearnerData();
  return (key, answer) => {
    if (learner.status === 'loading') return answer()?.[key];
    const before = statesOf(learner.data)[key];
    const after = answer()?.[key];
    const title = titleOf(learner.data, key);
    if (before?.hard?.state === 'hard' && after?.hard?.state === 'off' && title !== undefined) toast(t('tricky.removed', { title }));
    return after;
  };
}

function VerdictStatus({ outcome, state }: { outcome: RatedOutcome | undefined; state: EntryState | undefined }): JSX.Element {
  const t = useT();
  const suggested = state !== undefined && suggestHard(state);
  const parts = outcome === undefined ? [] : [t(`session.verdict.${outcome}`), ...(suggested ? [t('tricky.suggest')] : [])];
  return (
    <p role="status" className={styles.hidden}>
      {parts.join(' ')}
    </p>
  );
}

const clip = (text: string, max: number): string => {
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
};

type CardReportProps = { answered: Answered | null; line: Line; open: boolean; onClose: () => void };

function CardReport({ answered, line, open, onClose }: CardReportProps): JSX.Element | null {
  if (answered === null) return null;
  return (
    <ReportForm
      open={open}
      entryKey={answered.card.key}
      line={line === 'translations' ? 'grammar' : line}
      answer={answered.gaveUp ? null : { userAnswer: clip(answered.given, REPORT_TEXT_MAX.userAnswer), verdict: answered.verdict }}
      onClose={onClose}
    />
  );
}

const rowClass = (answered: Answered | null): string => (answered === null ? styles.actions : styles.stackedActions);

const keyboardProps = (inset: number): { 'data-keyboard'?: ''; style?: CSSProperties } =>
  inset > 0 ? { 'data-keyboard': '', style: { [styles.keyboardInsetVar]: `${inset}px` } as CSSProperties } : {};

function useScrollIntoView(
  inset: number,
  answered: boolean,
  hints: { shown: number; description: Description | undefined },
  stage: RefObject<HTMLElement | null>,
  reveal: RefObject<HTMLElement | null>,
): void {
  const { shown, description } = hints;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a hint or a description makes the stage taller, so it scrolls again
  useEffect(() => {
    if (inset > 0 && !answered) stage.current?.scrollIntoView({ block: 'nearest' });
  }, [inset, answered, shown, description, stage]);

  useEffect(() => {
    if (answered) reveal.current?.scrollIntoView({ block: 'nearest' });
  }, [answered, reveal]);
}

type CardViewProps = {
  run: Run;
  setRun: Dispatch<SetStateAction<Run>>;
  hints: Map<string, string>;
  asked: Asked;
  setAsked: Dispatch<SetStateAction<Asked>>;
  onEnd: () => void;
  onFinish: () => void;
};

function CardView({ run, setRun, hints, asked, setAsked, onEnd, onFinish }: CardViewProps): JSX.Element {
  const t = useT();
  const native = useProfile().data.nativeLanguage;
  const trainer = useTraining();
  const answerCard = useAnswer();
  const model = useModel('hint');
  const noteId = useId();
  const [answered, setAnswered] = useState<Answered | null>(null);
  const [entry, setEntry] = useState<EntryState | undefined>();
  const [input, setInput] = useState('');
  const [shown, setShown] = useState(0);
  const [description, setDescription] = useState<Description | undefined>();
  const pending = useRef<object | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [reporting, setReporting] = useState(false);
  const shownAt = useRef(0);
  const fieldRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const revealRef = useRef<HTMLParagraphElement>(null);
  const seen = useRef(false);
  const inset = useKeyboardInset();
  const answerCheck = useAnswerCheck(answered, setRun);

  const card = answered?.card ?? (currentCard(run) as SessionCard);

  useEffect(
    () => () => {
      pending.current = null;
    },
    [],
  );

  useEffect(() => {
    if (answered !== null) {
      nextRef.current?.focus();
      return;
    }
    shownAt.current = Date.now();
    (card.options === null ? fieldRef : optionsRef).current?.focus();
  }, [answered, card]);

  useScrollIntoView(inset, answered !== null, { shown, description }, stageRef, revealRef);

  const steps = useMemo(() => hintLadder(card.type, card.answer, card.key, card.type === 'fix' ? card.prompt : ''), [card]);

  const described = description?.status === 'shown';

  const record = (verdict: Answered['verdict'], given: string, outcome: RatedOutcome, gaveUp: boolean): void => {
    const hinted = shown > 0 || described;
    const ms = Date.now() - shownAt.current;
    pending.current = null;
    setEntry(answerCard(card.key, () => trainer?.answer(card, outcome, hinted, ms)));
    setRun(answerRun(run, { outcome, hinted, ms }));
    setAnswered({ card, outcome, verdict, given, hinted, gaveUp });
  };

  const answer = (given: string): void => {
    if (answered !== null) return;
    const verdict = gradeCard(card, given);
    if (verdict === 'empty') return;
    const letters = shown === 0 ? 'none' : (steps[shown - 1] as HintStep).hints;
    record(verdict, given, outcomeOf(verdict, described ? 'more' : letters) as RatedOutcome, false);
  };

  const giveUp = (): void => {
    if (answered === null) record('wrong', '', 'wrong', true);
  };

  const count = (done: Answered): void => {
    setEntry(answerCard(done.card.key, () => trainer?.override(done.card)));
    setRun(overrideRun);
    setAnswered({ ...done, outcome: 'alt' });
  };

  const check = (): void => {
    if (input.trim() !== '') answer(input);
  };

  const hint = (): void => {
    trainer?.hint(card);
    setShown(shown + 1);
  };

  const show = (text: string): void => {
    trainer?.describe();
    setDescription({ status: 'shown', text });
  };

  const describe = (): void => {
    const cached = hints.get(card.key);
    if (cached !== undefined) {
      show(cached);
      return;
    }
    const mine = {};
    pending.current = mine;
    setAsked((before) => new Set(before).add(card.key));
    setDescription({ status: 'loading' });
    void model.call<{ hint: string }>({ card: { type: card.type, prompt: card.prompt, answer: card.answer } }).then((result) => {
      remember(result, card.key, hints, setAsked);
      if (pending.current !== mine) return;
      pending.current = null;
      if (result.ok) show(result.data.hint);
      else setDescription(result.reason === 'failed' ? { status: 'failed' } : undefined);
    });
  };

  const reset = (): void => {
    pending.current = null;
    answerCheck.clear();
    setDescription(undefined);
    setShown(0);
  };

  const pick = (option: string): void => {
    if (answered !== null) return;
    setInput(option);
    answer(option);
  };

  const next = (): void => {
    if (seen.current) trainer?.setHard(card.key, false);
    if (currentCard(run) === null) {
      onFinish();
      return;
    }
    setAnswered(null);
    setInput('');
    reset();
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
    reset();
  };

  const skip = (): void => {
    trainer?.skip(card, Date.now() - shownAt.current);
    leave();
  };

  const remove = (): void => {
    trainer?.remove(card.key);
    leave();
  };

  const setHard = (on: boolean): void => {
    setEntry(trainer?.setHard(card.key, on)[card.key]);
  };

  const markSuggested = (): void => {
    setHard(true);
    (nextRef.current as HTMLButtonElement).focus();
  };

  const { line, lesson } = useCardLesson(card);
  const spent = asked.has(card.key);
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
      <div className={styles.page} {...keyboardProps(inset)}>
        <VerdictStatus outcome={answered?.outcome} state={entry} />
        <SessionLine marks={run.marks} total={run.queue.length} at={answered === null ? run.at : run.at - 1} line={line} />
        <div ref={stageRef} className={styles.stage} data-line={line}>
          <div className={styles.promptFrame}>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard scrolls the prompt block only once it can take focus */}
            <div className={styles.promptBlock} tabIndex={0}>
              {isGenerated(card) && <p className={`${styles.hintRow} ${styles.hintLabel}`}>{t('session.generated')}</p>}
              {shownCue(card) && (
                <p lang={native} className={styles.cue}>
                  {shownCue(card)}
                </p>
              )}
              <Prompt text={card.prompt} lang={promptLang(card, native)} />
            </div>
          </div>
          {card.options === null ? (
            <TypedField
              fieldRef={fieldRef}
              multiline={card.type === 'translate'}
              value={input}
              outcome={answered?.outcome}
              onChange={setInput}
              onEnter={check}
            />
          ) : (
            <ChoiceOptions groupRef={optionsRef} card={card} picked={answered === null ? null : input} onPick={pick} />
          )}
          {answered === null && card.options === null && (
            <HintRows
              step={shown === 0 ? undefined : (steps[shown - 1] as HintStep)}
              used={shown === steps.length}
              availability={model.availability}
              description={description}
              spent={spent}
              noteId={noteId}
            />
          )}
        </div>
        {answered !== null && (
          <VerdictBand
            card={answered.card}
            outcome={answered.outcome}
            hinted={answered.hinted}
            check={answerCheck.box}
            state={entry}
            suggestion={{ row: actionsRef, seen, onMark: markSuggested }}
            revealRef={revealRef}
          />
        )}
        <div ref={actionsRef} className={rowClass(answered)} data-line={line}>
          <ToastSlot />
          {answered === null ? (
            <>
              <button key="skip" type="button" className={styles.plain} onClick={() => setSkipping(true)}>
                {t('session.skip')}
              </button>
              {card.options === null && (
                <>
                  <HintButton
                    key="hint"
                    shown={shown}
                    total={steps.length}
                    availability={model.availability}
                    description={description}
                    spent={spent}
                    noteId={noteId}
                    onTap={hint}
                    onDescribe={describe}
                    onGiveUp={giveUp}
                  />
                  <button key="check" type="button" className={styles.action} onClick={check}>
                    {t('session.check')}
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <MoreMenu key="more" state={entry} reportable={!isGenerated(answered.card)} onHard={setHard} onReport={() => setReporting(true)} />
              <AnsweredActions key="answered" answered={answered} check={answerCheck} nextRef={nextRef} onNext={next} onCount={count} />
            </>
          )}
        </div>
        <SkipDialog
          open={skipping}
          line={line}
          onSkip={skip}
          onRemove={trainer === null || parseKey(card.key).kind === 'own' ? undefined : remove}
          onCancel={() => setSkipping(false)}
        />
        <CardReport answered={answered} line={line} open={reporting} onClose={() => setReporting(false)} />
      </div>
    </ViewFrame>
  );
}

function Round({
  cards,
  mode,
  hints,
  onExit,
  onRedo,
}: {
  cards: readonly SessionCard[];
  mode: SessionMode;
  hints: Map<string, string>;
  onExit: () => void;
  onRedo: (cards: SessionCard[]) => void;
}): JSX.Element {
  const trainer = useTraining();
  const available = canAsk(useModel('check').availability);
  const { setActive } = useSession();
  const [run, setRun] = useState(() => startRun(cards));
  const [asked, setAsked] = useState<Asked>(() => new Set());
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
    const redo = withoutModelCards(redoWrong(run), available);
    return <Summary run={run} minutes={minutes} redo={redo.length} onRedo={() => onRedo(redo)} onDone={end} />;
  }
  return <CardView run={run} setRun={setRun} hints={hints} asked={asked} setAsked={setAsked} onEnd={end} onFinish={finishRound} />;
}

type TrainingSessionProps = { cards: readonly SessionCard[]; mode: Exclude<SessionMode, 'redo'>; onExit: () => void };

export function TrainingSession({ cards, mode, onExit }: TrainingSessionProps): JSX.Element {
  const [round, setRound] = useState({ id: 0, cards });
  const [hints] = useState(() => new Map<string, string>());
  return (
    <Round
      key={round.id}
      cards={round.cards}
      mode={round.id === 0 ? mode : 'redo'}
      hints={hints}
      onExit={onExit}
      onRedo={(redo) => setRound({ id: round.id + 1, cards: redo })}
    />
  );
}
