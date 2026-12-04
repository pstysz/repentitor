import { Menu } from '@base-ui/react/menu';
import type { SessionCard } from '@repentitor/core/session/card';
import { isNew } from '@repentitor/core/session/sets';
import type { RatedOutcome } from '@repentitor/core/srs/outcome';
import type { EntryState } from '@repentitor/core/srs/state';
import { Fragment, type JSX, useId } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { CapsText } from '../lessons/CapsText.tsx';
import { capsOk } from '../lessons/task-row.css.ts';
import { BadIcon, MoreIcon, OkIcon, StarIcon, StarOffIcon } from '../nav/icons.tsx';
import { revealOf } from './reveal.ts';
import * as styles from './session.css.ts';

const TONES: Record<RatedOutcome, 'ok' | 'warn' | 'bad'> = { correct: 'ok', alt: 'ok', typo: 'warn', initials: 'warn', hint: 'warn', wrong: 'bad' };

const MENU_OFFSET = 8;

export const toneOf = (outcome: RatedOutcome): 'ok' | 'warn' | 'bad' => TONES[outcome];

export function ToneIcon({ outcome }: { outcome: RatedOutcome }): JSX.Element {
  return toneOf(outcome) === 'bad' ? <BadIcon /> : <OkIcon />;
}

export function VerdictBand({ card, outcome }: { card: SessionCard; outcome: RatedOutcome }): JSX.Element {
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
    </section>
  );
}

export function MoreMenu({ state, onHard }: { state: EntryState | undefined; onHard: (on: boolean) => void }): JSX.Element | null {
  const t = useT();
  if (state === undefined || isNew(state)) return null;
  const hard = state.hard?.state === 'hard';
  return (
    <Menu.Root>
      <Menu.Trigger className={styles.more}>
        <MoreIcon />
        <span className={styles.moreLabel}>{t('session.more')}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={MENU_OFFSET}>
          <Menu.Popup className={styles.menu}>
            <Menu.Item className={styles.menuItem} onClick={() => onHard(!hard)}>
              {hard ? <StarOffIcon /> : <StarIcon />}
              {t(hard ? 'tricky.unmark' : 'tricky.mark')}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
