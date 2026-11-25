import type { JSX } from 'react';
import { ViewFrame } from '../frame/ViewFrame.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import * as styles from './training-empty.css.ts';

export function TrainingEmpty(): JSX.Element {
  const t = useT();
  return (
    <ViewFrame title={t('view.training.title')}>
      <section className={styles.section}>
        <h2 className={styles.heading}>{t('training.empty.title')}</h2>
        <p className={styles.lead}>{t('training.empty.lead')}</p>
      </section>
    </ViewFrame>
  );
}
