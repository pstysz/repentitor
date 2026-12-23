import type { LessonDoc } from '@repentitor/core/store/lesson';
import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { BadIcon, OkIcon } from '../nav/icons.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import { CapsText } from './CapsText.tsx';
import { chip } from './chip.css.ts';
import * as styles from './grammar.css.ts';

export function GrammarCard({ rule }: { rule: LessonDoc['grammar'][number] }): JSX.Element {
  const t = useT();
  const native = useProfile().data.nativeLanguage;
  return (
    <section className={styles.card}>
      <h2 className={styles.title} lang={native} dir="auto">
        {rule.title}
      </h2>
      <p className={styles.rule} lang={native} dir="auto">
        {rule.rule}
      </p>
      <ul className={styles.examples}>
        {rule.examples.map((example) => (
          <li key={`${example.ok}:${example.en}`} className={example.ok ? styles.ok : styles.bad}>
            <span
              role="img"
              aria-label={t(example.ok ? 'lesson.example.ok' : 'lesson.example.bad')}
              className={example.ok ? styles.okMark : styles.badMark}
            >
              {example.ok ? <OkIcon /> : <BadIcon />}
            </span>
            <span lang="en">
              <CapsText text={example.en} ok={example.ok} />
            </span>
          </li>
        ))}
      </ul>
      <span className={`${chip.plain} ${styles.source}`}>{t(`lesson.source.${rule.source}`)}</span>
    </section>
  );
}
