import type { SessionCard } from '@repentitor/core/session/card';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import { Fragment, type JSX, useId } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { CapsText } from '../lessons/CapsText.tsx';
import { capsOk } from '../lessons/task-row.css.ts';
import type { ModelAvailability } from '../model/ModelCalls.tsx';
import { BadIcon, OfflineIcon, OkIcon } from '../nav/icons.tsx';
import { localTime } from '../profile/reminders-text.ts';
import { spinner } from '../theme/button.css.ts';
import { revealOf } from './reveal.ts';
import * as styles from './session.css.ts';

const TONES: Record<RatedOutcome, 'ok' | 'warn' | 'bad'> = { correct: 'ok', alt: 'ok', typo: 'warn', initials: 'warn', hint: 'warn', wrong: 'bad' };

export const toneOf = (outcome: RatedOutcome): 'ok' | 'warn' | 'bad' => TONES[outcome];

export function ToneIcon({ outcome }: { outcome: RatedOutcome }): JSX.Element {
  return toneOf(outcome) === 'bad' ? <BadIcon /> : <OkIcon />;
}

export type ModelCheck = { verdict: 'correct' | 'acceptable' | 'wrong'; explanation: string; corrected: string };

export type Checked = { status: 'loading' } | { status: 'failed' } | { status: 'done'; check: ModelCheck; corrected: boolean };

export type CheckBox = Checked | Exclude<ModelAvailability, { status: 'on' }>;

function CheckContent({ box }: { box: CheckBox }): JSX.Element {
  const t = useT();
  const timeZone = useTimeZone();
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
          {t('session.check.offline')}
        </p>
      );
    case 'wait':
      return <p className={styles.checkRow}>{t('session.check.wait', { time: localTime(box.until, timeZone) })}</p>;
    default:
      return <p className={styles.checkRow}>{t(`session.check.${box.status}`)}</p>;
  }
}

type VerdictBandProps = { card: SessionCard; outcome: RatedOutcome; check: CheckBox | undefined };

export function VerdictBand({ card, outcome, check }: VerdictBandProps): JSX.Element {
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
        {check !== undefined && <CheckContent box={check} />}
      </div>
    </section>
  );
}
