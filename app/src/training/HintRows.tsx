import type { HintStep } from '@repentitor/core/hint/ladder';
import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import * as styles from './session.css.ts';

type HintButtonProps = { shown: number; total: number; onTap: () => void };

export function HintButton({ shown, total, onTap }: HintButtonProps): JSX.Element {
  const t = useT();
  const label = shown === 0 ? 'session.hint.start' : shown < total ? 'session.hint.next' : 'session.hint.none';
  return (
    <button type="button" className={styles.hintButton} disabled={shown === total} onClick={onTap}>
      {t(label)}
    </button>
  );
}

export function HintRows({ step, used }: { step: HintStep; used: boolean }): JSX.Element {
  const t = useT();
  if (step.pattern === '') {
    return (
      <div className={styles.hintRows}>
        <p className={styles.hintNote}>{t('session.hint.noLetters')}</p>
      </div>
    );
  }
  const slots = Array.from(step.pattern, (char, id) => ({ char, id }));
  return (
    <div className={styles.hintRows}>
      <p className={styles.hintRow}>
        <span className={styles.hintLabel}>{t('session.hint.letters')}</span>
        <span role="img" aria-label={step.pattern} className={styles.slots}>
          {slots.map(({ char, id }) => (
            <span key={id} className={styles.slot} data-slot={char === '_' ? 'blank' : char === ' ' ? 'space' : 'letter'} aria-hidden="true">
              {char === '_' || char === ' ' ? null : char}
            </span>
          ))}
        </span>
      </p>
      {used && <p className={styles.hintNote}>{t('session.hint.used')}</p>}
    </div>
  );
}
