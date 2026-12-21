import type { Mark } from '@repentitor/core/session/run';
import type { JSX } from 'react';
import type { Line } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { compactLine, lineWindow, tinyLine } from './line.ts';
import * as styles from './session-line.css.ts';

type Props = {
  marks: readonly (Mark | null)[];
  total: number;
  at: number | null;
  line: Line;
};

export function SessionLine({ marks, total, at, line }: Props): JSX.Element {
  const t = useT();
  const shown = at === null ? { from: 0, to: total, fadeStart: false, fadeEnd: false } : lineWindow(total, at);
  const fade = [shown.fadeStart && 'start', shown.fadeEnd && 'end'].filter(Boolean).join(' ');
  const stations = Array.from({ length: shown.to - shown.from }, (_, offset) => shown.from + offset);
  let compact: string | undefined;
  if (at === null && compactLine(total)) compact = tinyLine(total) ? 'tiny' : '';
  return (
    <ol
      className={styles.line}
      data-line={line}
      data-fade={fade || undefined}
      data-compact={compact}
      aria-label={t('session.position', { at: at === null ? total : at + 1, total })}
    >
      {stations.map((index) => {
        const state = at === null || index < at ? 'done' : index === at ? 'current' : 'upcoming';
        const mark = marks[index] ?? undefined;
        const edge = [index === 0 && 'start', index === total - 1 && 'end'].filter(Boolean).join(' ');
        return (
          <li key={index} className={styles.station} data-state={state} data-mark={mark} data-edge={edge || undefined}>
            {state === 'current' && <span className={styles.position}>{t('session.position', { at: index + 1, total })}</span>}
            <span className={styles.dot} />
            {mark && <span className={styles.mark} />}
          </li>
        );
      })}
    </ol>
  );
}
