import { type JSX, useId, useState } from 'react';
import { useReport } from '../errors/ReportContext.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import * as form from '../views/form.css.ts';
import * as styles from '../views/settings.css.ts';
import type { PerfOptIn } from './opt-in.ts';

export function PerfToggle({ perf }: { perf: PerfOptIn }): JSX.Element {
  const t = useT();
  const report = useReport();
  const [on, setOn] = useState(perf.enabled);
  const hintId = `${useId()}-hint`;

  function change(next: boolean): void {
    setOn(next);
    perf.set(next).catch(report);
  }

  return (
    <div className={`${form.field} ${styles.sectionBody}`}>
      <label className={styles.switchRow}>
        {t('settings.perf.label')}
        <input
          className={styles.switchInput}
          type="checkbox"
          role="switch"
          aria-checked={on}
          aria-describedby={hintId}
          checked={on}
          onChange={(event) => change(event.target.checked)}
        />
      </label>
      <p id={hintId} className={form.help}>
        {t('settings.perf.hint')}
      </p>
    </div>
  );
}
