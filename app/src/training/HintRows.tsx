import type { HintStep } from '@repentitor/core/hint/ladder';
import { type JSX, useLayoutEffect, useRef } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import type { ModelAvailability } from '../model/ModelCalls.tsx';
import { spinner } from '../theme/button.css.ts';
import { pressProps } from '../theme/press.ts';
import { canAsk, useAvailabilityNote } from './availability-note.ts';
import * as styles from './session.css.ts';

const GIVE_UP_GUARD_MS = 400;

export type Description = { status: 'loading' } | { status: 'shown'; text: string } | { status: 'failed' };

type HintButtonProps = {
  shown: number;
  total: number;
  availability: ModelAvailability;
  description: Description | undefined;
  spent: boolean;
  noteId: string;
  onTap: () => void;
  onDescribe: () => void;
  onGiveUp: () => void;
};

type Phase = 'letters' | 'describe' | 'loading' | 'none' | 'ended';

function phaseOf({ shown, total, availability, description, spent }: HintButtonProps): Phase {
  if (shown < total) return 'letters';
  if (description === undefined && !spent && canAsk(availability)) return 'describe';
  if (description?.status === 'loading') return 'loading';
  if (description === undefined && shown === 0 && !spent) return 'none';
  return 'ended';
}

export function HintButton(props: HintButtonProps): JSX.Element {
  const { shown, availability, noteId, onTap, onDescribe, onGiveUp } = props;
  const t = useT();
  const phase = phaseOf(props);
  const waiting = phase === 'describe' && availability.status === 'wait';
  const lastPhase = useRef(phase);
  const guardedFrom = useRef(0);
  useLayoutEffect(() => {
    guardedFrom.current = phase === 'ended' || lastPhase.current === 'ended' ? Date.now() : 0;
    lastPhase.current = phase;
  }, [phase]);
  const press = (): void => {
    if (phase === 'letters') onTap();
    else if (Date.now() - guardedFrom.current < GIVE_UP_GUARD_MS) return;
    else if (phase === 'describe') onDescribe();
    else onGiveUp();
  };
  const label = {
    letters: shown === 0 ? 'session.hint.start' : 'session.hint.next',
    describe: shown === 0 ? 'session.hint.start' : 'session.hint.describe',
    loading: 'session.hint.describe',
    none: 'session.hint.start',
    ended: 'session.hint.giveUp',
  } as const;
  return (
    <button
      type="button"
      className={styles.hintButton}
      aria-busy={phase === 'loading' || undefined}
      aria-describedby={waiting || phase === 'none' ? noteId : undefined}
      {...pressProps(waiting || phase === 'loading' || phase === 'none', press)}
    >
      {phase === 'loading' && <span className={spinner} aria-hidden="true" />}
      {t(label[phase])}
    </button>
  );
}

type HintRowsProps = {
  step: HintStep | undefined;
  used: boolean;
  availability: ModelAvailability;
  description: Description | undefined;
  spent: boolean;
  noteId: string;
};

function LetterRow({ step, used, offered }: { step: HintStep; used: boolean; offered: boolean }): JSX.Element {
  const t = useT();
  if (step.pattern === '') return <p className={styles.hintNote}>{t('session.hint.noLetters')}</p>;
  const slots = Array.from(step.pattern, (char, id) => ({ char, id }));
  return (
    <>
      <p className={styles.hintRow}>
        <span className={styles.hintLabel}>{t('session.hint.letters')}</span>
        <span role="img" lang="en" aria-label={step.pattern} className={styles.slots}>
          {slots.map(({ char, id }) => (
            <span key={id} className={styles.slot} data-slot={char === '_' ? 'blank' : char === ' ' ? 'space' : 'letter'} aria-hidden="true">
              {char === '_' || char === ' ' ? null : char}
            </span>
          ))}
        </span>
      </p>
      {used && !offered && <p className={styles.hintNote}>{t('session.hint.used')}</p>}
    </>
  );
}

function DescriptionRow({ description }: { description: Description }): JSX.Element {
  const t = useT();
  const text = {
    loading: t('session.hint.loading'),
    failed: t('session.hint.failed'),
    shown: description.status === 'shown' ? description.text : '',
  }[description.status];
  return (
    <p className={styles.hintRow}>
      <span className={styles.hintLabel}>{t('session.hint.description')}</span>
      <span {...(description.status === 'shown' && { lang: 'en' })} className={styles.hintText}>
        {text}
      </span>
    </p>
  );
}

function AvailabilityNote({ availability, id }: { availability: ModelAvailability; id: string }): JSX.Element | null {
  const note = useAvailabilityNote('hint');
  if (availability.status === 'on') return null;
  return (
    <p id={id} className={styles.hintNote}>
      {note(availability)}
    </p>
  );
}

export function HintRows({ step, used, availability, description, spent, noteId }: HintRowsProps): JSX.Element {
  const note = used && description === undefined && availability.status !== 'on';
  const announced = description !== undefined || note;
  return (
    <div className={step === undefined && !announced ? styles.hidden : styles.hintRows}>
      {step !== undefined && <LetterRow step={step} used={used} offered={description !== undefined || (canAsk(availability) && !spent)} />}
      <div role="status" className={announced ? styles.hintRows : styles.hidden}>
        {description !== undefined && <DescriptionRow description={description} />}
        {note && <AvailabilityNote availability={availability} id={noteId} />}
      </div>
    </div>
  );
}
