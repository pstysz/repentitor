import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { ReportRows, useReportRows } from './ReportQueue.tsx';

export function AccountReports({ uid }: { uid: string }): JSX.Element | null {
  const t = useT();
  const { rows } = useReportRows((port) => port.accountReports(uid));
  return <ReportRows rows={rows} empty={t('reports.empty')} />;
}
