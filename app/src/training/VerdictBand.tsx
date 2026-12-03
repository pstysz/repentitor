import type { SessionCard } from '@repentitor/core/session/card';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import { Fragment, type JSX, useId } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { CapsText } from '../lessons/CapsText.tsx';
import { capsOk } from '../lessons/task-row.css.ts';
import { BadIcon, OfflineIcon, OkIcon } from '../nav/icons.tsx';
import { spinner } from '../theme/button.css.ts';
import { type Unavailable, useAvailabilityNote } from './availability-note.ts';
import { revealOf } from './reveal.ts';
import * as styles from './session.css.ts';

const TONES: Record<RatedOutcome, 'ok' | 'warn' | 'bad'> = { correct: 'ok', alt: 'ok', typo: 'warn', initials: 'warn', hint: 'warn', wrong: 'bad' };

export const toneOf = (outcome: RatedOutcome): 'ok' | 'warn' | 'bad' => TONES[outcome];

export function ToneIcon({ outcome }: { outcome: RatedOutcome }): JSX.Element {
  return toneOf(outcome) === 'bad' ? <BadIcon /> : <OkIcon />;
}

export type ModelCheck = { verdict: 'correct' | 'acceptable' | 'wrong'; explanation: string; corrected: string };

export type Checked = { status: 'loading' } | { status: 'failed' } | { status: 'done'; check: ModelCheck; corrected: boolean };

export type CheckBox = Checked | Unavailable;

function CheckContent({ box, uncountable }: { box: CheckBox; uncountable: boolean }): JSX.Element {
  const t = useT();
  const note = useAvailabilityNote('check');
  switch (box.status) {
    case 'done':
      return (
        <>
          <p className={styles.checkLabel}>{t(`session.check.verdict.${box.check.verdict}`)}</p>
          {box.check.explanation && <p className={styles.explain}>{box.check.explanation}</p>}
          {box.corrected && (
            <p className={styles.checkFix}>
              <span aria-hidden="true">→ </span>
              <span>{box.check.corrected}</span>
            </p>
          )}
          {uncountable && box.check.verdict !== 'wrong' && <p className={styles.checkLabel}>{t('session.check.hinted')}</p>}
        </>
      );
    case 'loading':
      return (
        <p className={styles.checkRow}>
          <span className={spinner} aria-hidden="true" />
          {t('session.check.loading')}
        </p>
      );
    case 'offline':
      return (
        <p className={styles.checkRow}>
          <OfflineIcon />
          {note(box)}
        </p>
      );
    case 'failed':
      return <p className={styles.checkRow}>{t('session.check.failed')}</p>;
    default:
      return <p className={styles.checkRow}>{note(box)}</p>;
  }
}

type VerdictBandProps = { card: SessionCard; outcome: RatedOutcome; hinted: boolean; check: CheckBox | undefined };

export function VerdictBand({ card, outcome, hinted, check }: VerdictBandProps): JSX.Element {
  const t = useT();
  const id = useId();
  const reveal = revealOf(card);
  let start = 0;
  return (
    <section aria-labelledby={id} className={styles.verdict} data-tone={toneOf(outcome)}>
      <p id={id} className={styles.plate}>
        <span className={styles.plateMark}>
          <ToneIcon outcome={outcome} />
        </span>
        {t(`session.verdict.${outcome}`)}
      </p>
      <p className={styles.reveal}>
        <span className={styles.hidden}>{`${t('session.correctAnswer')} `}</span>
        {typeof reveal === 'string' ? (
          <CapsText text={reveal} ok />
        ) : (
          reveal.map((part) => {
            const key = start;
            start += part.text.length;
            return part.caps ? (
              <b key={key} className={capsOk}>
                {part.text}
              </b>
            ) : (
              <Fragment key={key}>{part.text}</Fragment>
            );
          })
        )}
      </p>
      {card.explain && <p className={styles.explain}>{card.explain}</p>}
      <div role="status" className={check === undefined ? styles.hidden : styles.checkBox}>
        {check !== undefined && <CheckContent box={check} uncountable={hinted && outcome === 'wrong'} />}
      </div>
    </section>
  );
}
