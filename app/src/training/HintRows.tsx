import type { HintStep } from '@repentitor/core/hint/ladder';
import { type JSX, type KeyboardEvent, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import type { ModelAvailability } from '../model/ModelCalls.tsx';
import { spinner } from '../theme/button.css.ts';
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

export function HintButton({ shown, total, availability, description, spent, noteId, onTap, onDescribe, onGiveUp }: HintButtonProps): JSX.Element {
  const t = useT();
  if (shown < total) {
    return (
      <button type="button" className={styles.hintButton} onClick={onTap}>
        {t(shown === 0 ? 'session.hint.start' : 'session.hint.next')}
      </button>
    );
  }
  const waiting = availability.status === 'wait';
  if (description === undefined && !spent && canAsk(availability)) {
    return (
      <button type="button" className={styles.hintButton} disabled={waiting} aria-describedby={waiting ? noteId : undefined} onClick={onDescribe}>
        {t(shown === 0 ? 'session.hint.start' : 'session.hint.describe')}
      </button>
    );
  }
  if (description?.status === 'loading') {
    return (
      <button type="button" className={styles.hintButton} disabled aria-busy="true">
        <span className={spinner} aria-hidden="true" />
        {t('session.hint.describe')}
      </button>
    );
  }
  if (description === undefined && shown === 0 && !spent) {
    return (
      <button type="button" className={styles.hintButton} disabled>
        {t('session.hint.start')}
      </button>
    );
  }
  return <GiveUpButton onGiveUp={onGiveUp} />;
}

function GiveUpButton({ onGiveUp }: { onGiveUp: () => void }): JSX.Element {
  const t = useT();
  const [shownAt] = useState(Date.now);
  const onClick = (): void => {
    if (Date.now() - shownAt >= GIVE_UP_GUARD_MS) onGiveUp();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.repeat) event.preventDefault();
  };
  return (
    <button type="button" className={styles.hintButton} onClick={onClick} onKeyDown={onKeyDown}>
      {t('session.hint.giveUp')}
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
