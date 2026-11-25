import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { JSX } from 'react';
import * as styles from './roundel.css.ts';

export function Roundel({ lesson }: { lesson: Pick<LessonDoc, 'kind' | 'number'> }): JSX.Element {
  return <span className={styles.roundel}>{`${lesson.kind === 'lesson' ? 'L' : 'H'}${lesson.number}`}</span>;
}
