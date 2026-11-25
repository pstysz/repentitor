import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { JSX } from 'react';
import * as styles from './roundel.css.ts';

export function Roundel({ lesson, band = false }: { lesson: Pick<LessonDoc, 'kind' | 'number'>; band?: boolean }): JSX.Element {
  return <span className={band ? styles.band : styles.roundel}>{`${lesson.kind === 'lesson' ? 'L' : 'H'}${lesson.number}`}</span>;
}
