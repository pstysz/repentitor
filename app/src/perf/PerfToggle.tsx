import { type JSX, useState } from 'react';
import { useReport } from '../errors/ReportContext.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import * as form from '../views/form.css.ts';
import type { PerfOptIn } from './opt-in.ts';

export function PerfToggle({ perf }: { perf: PerfOptIn }): JSX.Element {
  const t = useT();
  const report = useReport();
  const [on, setOn] = useState(perf.enabled);

  function change(next: boolean): void {
    setOn(next);
    perf.set(next).catch(report);
  }

  return (
    <div className={form.field}>
      <label className={form.check}>
        <input className={form.checkbox} type="checkbox" checked={on} onChange={(event) => change(event.target.checked)} />
        {t('profile.perf.label')}
      </label>
      <p className={form.help}>{t('profile.perf.hint')}</p>
    </div>
  );
}
