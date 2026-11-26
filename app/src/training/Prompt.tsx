import { Fragment, type JSX } from 'react';
import * as styles from './session.css.ts';

const GAP = '___';

export function Prompt({ text, className = styles.prompt }: { text: string; className?: string }): JSX.Element {
  let start = 0;
  return (
    <p className={className}>
      {text.split(GAP).map((part, index) => {
        const key = start;
        start += part.length + GAP.length;
        return (
          <Fragment key={key}>
            {index > 0 && (
              <span className={styles.gap}>
                <span className={styles.hidden}>{GAP}</span>
              </span>
            )}
            {part}
          </Fragment>
        );
      })}
    </p>
  );
}
