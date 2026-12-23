import type { HintStep } from '@repentitor/core/hint/ladder';
import { Fragment, type JSX, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ANNOUNCE_AFTER_MS } from '../auth/auth.tsx';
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

const GROUPS = /_+|\s+|[\p{L}\p{N}]|[^_\s\p{L}\p{N}]+/gu;

function DelayedLine({ id, className, children }: { id?: string; className: string | undefined; children: ReactNode }): JSX.Element {
  const [announced, setAnnounced] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(true), ANNOUNCE_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p id={id} className={className} aria-hidden={announced ? undefined : true}>
      {children}
    </p>
  );
}

function SpokenPattern({ pattern }: { pattern: string }): JSX.Element {
  const t = useT();
  const part = (group: string): ReactNode => {
    if (group.startsWith('_')) return t('session.hint.blanks', { count: group.length });
    if (group.trim() === '') return t('session.hint.wordBreak');
    return <span lang="en">{group}</span>;
  };
  return (
    <span className={styles.hidden}>
      {Array.from(pattern.matchAll(GROUPS), ({ 0: group, index }) => (
        <Fragment key={index}>
          {', '}
          {part(group)}
        </Fragment>
      ))}
    </span>
  );
}

function LetterRow({ pattern }: { pattern: string }): JSX.Element {
  const t = useT();
  if (pattern === '') return <DelayedLine className={styles.hintNote}>{t('session.hint.noLetters')}</DelayedLine>;
  const slots = Array.from(pattern, (char, id) => ({ char, id }));
  return (
    <DelayedLine className={styles.hintRow}>
      <span className={styles.hintLabel}>{t('session.hint.letters')}</span>
      <SpokenPattern pattern={pattern} />
      <span lang="en" aria-hidden="true" className={styles.slots}>
        {slots.map(({ char, id }) => (
          <span key={id} className={styles.slot} data-slot={char === '_' ? 'blank' : char === ' ' ? 'space' : 'letter'}>
            {char === '_' || char === ' ' ? null : char}
          </span>
        ))}
      </span>
    </DelayedLine>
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
    <DelayedLine id={id} className={styles.hintNote}>
      {note(availability)}
    </DelayedLine>
  );
}

export function HintRows({ step, used, availability, description, spent, noteId }: HintRowsProps): JSX.Element {
  const t = useT();
  const note = used && description === undefined && availability.status !== 'on';
  const offered = description !== undefined || (canAsk(availability) && !spent);
  const usedUp = step !== undefined && step.pattern !== '' && used && !offered;
  const announced = description !== undefined || note || usedUp;
  return (
    <div className={step === undefined && !announced ? styles.hidden : styles.hintRows}>
      <div role="status" className={step === undefined ? styles.hidden : undefined}>
        {step !== undefined && <LetterRow key={step.pattern} pattern={step.pattern} />}
      </div>
      <div role="status" className={announced ? styles.hintRows : styles.hidden}>
        {usedUp && <DelayedLine className={styles.hintNote}>{t('session.hint.used')}</DelayedLine>}
        {description !== undefined && <DescriptionRow description={description} />}
        {note && <AvailabilityNote availability={availability} id={noteId} />}
      </div>
    </div>
  );
}
