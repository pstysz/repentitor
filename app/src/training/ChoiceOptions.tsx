import type { SessionCard } from '@repentitor/core/session/card';
import type { JSX, RefObject } from 'react';
import { BadIcon, OkIcon } from '../nav/icons.tsx';
import * as styles from './session.css.ts';

type Props = { groupRef: RefObject<HTMLDivElement | null>; card: SessionCard; picked: string | null; onPick: (option: string) => void };

export function ChoiceOptions({ groupRef, card, picked, onPick }: Props): JSX.Element {
  const options = card.options ?? [];
  return (
    <div ref={groupRef} tabIndex={-1} lang="en" className={styles.options} data-pair={options.length === 2 ? '' : undefined}>
      {options.map((option) => {
        const result = picked === null ? undefined : option === card.answer ? 'right' : option === picked ? 'wrong' : 'rest';
        return (
          <button key={option} type="button" className={styles.option} data-result={result} onClick={() => onPick(option)}>
            {option}
            {(result === 'right' || result === 'wrong') && <span className={styles.optionMark}>{result === 'right' ? <OkIcon /> : <BadIcon />}</span>}
          </button>
        );
      })}
    </div>
  );
}
