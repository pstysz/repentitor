import type { SessionCard } from '@repentitor/core/session/card';
import { Fragment, type JSX } from 'react';
import * as styles from './session.css.ts';

const GAP = '___';

export const promptLang = (card: SessionCard, native: string): string => (card.type === 'vocab' || card.type === 'translate' ? native : 'en');

type Props = { text: string; lang: string; words: number; className?: string };

export function Prompt({ text, lang, words, className = styles.prompt }: Props): JSX.Element {
  let start = 0;
  return (
    <p lang={lang} dir="auto" className={className}>
      {text.split(GAP).map((part, index) => {
        const key = start;
        start += part.length + GAP.length;
        return (
          <Fragment key={key}>
            {index > 0 &&
              Array.from({ length: words }, (_, word) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: the segments are identical and never reorder
                <Fragment key={word}>
                  {word > 0 && ' '}
                  <span className={styles.gap}>
                    <span className={styles.hidden}>{GAP}</span>
                  </span>
                </Fragment>
              ))}
            {part}
          </Fragment>
        );
      })}
    </p>
  );
}
