import { Fragment, type JSX } from 'react';
import { capsParts } from './caps.ts';
import * as styles from './task-row.css.ts';

export function CapsText({ text, ok = false }: { text: string; ok?: boolean }): JSX.Element {
  let start = 0;
  return (
    <>
      {capsParts(text).map((part) => {
        const key = start;
        start += part.text.length;
        return part.caps ? (
          <b key={key} className={ok ? styles.capsOk : styles.caps}>
            {part.text}
          </b>
        ) : (
          <Fragment key={key}>{part.text}</Fragment>
        );
      })}
    </>
  );
}
