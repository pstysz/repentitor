import type { SessionCard } from '@repentitor/core/session/card';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import { type JSX, useId } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { CapsText } from '../lessons/CapsText.tsx';
import { BadIcon, OkIcon } from '../nav/icons.tsx';
import { revealOf } from './reveal.ts';
import * as styles from './session.css.ts';

const TONES: Record<RatedOutcome, 'ok' | 'warn' | 'bad'> = { correct: 'ok', alt: 'ok', typo: 'warn', initials: 'warn', hint: 'warn', wrong: 'bad' };

export const toneOf = (outcome: RatedOutcome): 'ok' | 'warn' | 'bad' => TONES[outcome];

export function ToneIcon({ outcome }: { outcome: RatedOutcome }): JSX.Element {
  return toneOf(outcome) === 'bad' ? <BadIcon /> : <OkIcon />;
}

export function VerdictBand({ card, outcome }: { card: SessionCard; outcome: RatedOutcome }): JSX.Element {
  const t = useT();
  const id = useId();
  return (
    <div role="status" aria-labelledby={id} className={styles.verdict} data-tone={toneOf(outcome)}>
      <p id={id} className={styles.plate}>
        <span className={styles.plateMark}>
          <ToneIcon outcome={outcome} />
        </span>
        {t(`session.verdict.${outcome}`)}
      </p>
      <p className={styles.reveal}>
        <span className={styles.hidden}>{`${t('session.correctAnswer')} `}</span>
        <CapsText text={revealOf(card)} ok />
      </p>
      {card.explain && <p className={styles.explain}>{card.explain}</p>}
    </div>
  );
}
