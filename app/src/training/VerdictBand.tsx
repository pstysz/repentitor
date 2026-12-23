import { Menu } from '@base-ui/react/menu';
import type { SessionCard } from '@repentitor/core/session/card';
import { isNew } from '@repentitor/core/session/sets';
import { suggestHard } from '@repentitor/core/srs/hard';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import type { EntryState } from '@repentitor/core/srs/state';
import { Fragment, type JSX, type RefObject, useId, useLayoutEffect, useRef } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { CapsText } from '../lessons/CapsText.tsx';
import { capsOk } from '../lessons/task-row.css.ts';
import { BadIcon, BanIcon, FlagIcon, MoreIcon, OfflineIcon, OkIcon, StarIcon, StarOffIcon } from '../nav/icons.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { secondary, spinner } from '../theme/button.css.ts';
import { type Unavailable, useAvailabilityNote } from './availability-note.ts';
import { revealOf } from './reveal.ts';
import * as styles from './session.css.ts';

const TONES: Record<RatedOutcome, 'ok' | 'warn' | 'bad'> = { correct: 'ok', alt: 'ok', typo: 'warn', initials: 'warn', hint: 'warn', wrong: 'bad' };

const MENU_OFFSET = 8;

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
  const native = useProfile().data.nativeLanguage;
  switch (box.status) {
    case 'done':
      return (
        <>
          <p className={styles.checkLabel}>{t(`session.check.verdict.${box.check.verdict}`)}</p>
          {box.check.explanation && (
            <p lang={native} dir="auto" className={styles.explain}>
              {box.check.explanation}
            </p>
          )}
          {box.corrected && (
            <p className={styles.checkFix}>
              <span aria-hidden="true">→ </span>
              <span lang="en">{box.check.corrected}</span>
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

type Suggestion = { row: RefObject<HTMLElement | null>; seen: RefObject<boolean>; onMark: () => void };

function HardSuggestion({ row, seen, onMark }: Suggestion): JSX.Element {
  const t = useT();
  const button = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const check = (): void => {
      const own = (button.current as HTMLButtonElement).getBoundingClientRect();
      const pinned = (row.current as HTMLElement).getBoundingClientRect();
      if (own.top >= 0 && own.bottom <= pinned.top && own.bottom <= window.innerHeight) {
        seen.current = true;
        stop();
      }
    };
    const stop = (): void => {
      window.removeEventListener('scroll', check, true);
      window.removeEventListener('resize', check);
    };
    window.addEventListener('scroll', check, true);
    window.addEventListener('resize', check);
    check();
    return () => {
      stop();
      seen.current = false;
    };
  }, [row, seen]);

  return (
    <div className={styles.suggestion}>
      <p className={styles.suggestionLine}>
        <span className={styles.suggestionMark}>
          <StarIcon />
        </span>
        {t('tricky.suggest')}
      </p>
      <button ref={button} type="button" className={secondary} onClick={onMark}>
        {t('tricky.mark')}
      </button>
    </div>
  );
}

type VerdictBandProps = {
  card: SessionCard;
  outcome: RatedOutcome;
  hinted: boolean;
  check: CheckBox | undefined;
  state: EntryState | undefined;
  suggestion: Suggestion;
};

export function VerdictBand({ card, outcome, hinted, check, state, suggestion }: VerdictBandProps): JSX.Element {
  const t = useT();
  const id = useId();
  const native = useProfile().data.nativeLanguage;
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
      {state !== undefined && suggestHard(state) && <HardSuggestion {...suggestion} />}
      <p className={styles.reveal}>
        <span className={styles.hidden}>{`${t('session.correctAnswer')} `}</span>
        <span lang="en">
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
        </span>
      </p>
      {card.explain && (
        <p lang={native} dir="auto" className={styles.explain}>
          {card.explain}
        </p>
      )}
      <div role="status" className={check === undefined ? styles.hidden : styles.checkBox}>
        {check !== undefined && <CheckContent box={check} uncountable={hinted && outcome === 'wrong'} />}
      </div>
    </section>
  );
}

type MoreMenuProps = {
  state: EntryState | undefined;
  reportable: boolean;
  onHard: (on: boolean) => void;
  onReport: () => void;
  onRemove?: (() => void) | undefined;
};

export function MoreMenu({ state, reportable, onHard, onReport, onRemove }: MoreMenuProps): JSX.Element | null {
  const t = useT();
  const markable = state !== undefined && !isNew(state);
  if (!reportable && !markable && onRemove === undefined) return null;
  const hard = state?.hard?.state === 'hard';
  return (
    <Menu.Root>
      <Menu.Trigger className={styles.more}>
        <MoreIcon />
        <span className={styles.moreLabel}>{t('session.more')}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={MENU_OFFSET}>
          <Menu.Popup className={styles.menu}>
            {reportable && (
              <Menu.Item className={styles.menuItem} onClick={onReport}>
                <FlagIcon />
                {t('report.open')}
              </Menu.Item>
            )}
            {markable && (
              <Menu.Item className={styles.menuItem} onClick={() => onHard(!hard)}>
                {hard ? <StarOffIcon /> : <StarIcon />}
                {t(hard ? 'tricky.unmark' : 'tricky.mark')}
              </Menu.Item>
            )}
            {onRemove !== undefined && (
              <Menu.Item className={styles.menuItem} onClick={onRemove}>
                <BanIcon />
                {t('lesson.remove')}
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
