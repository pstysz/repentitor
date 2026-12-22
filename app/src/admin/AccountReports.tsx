import type { JSX } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { usePages } from './pages.tsx';
import { ReportRows } from './ReportQueue.tsx';

export function AccountReports({ uid }: { uid: string }): JSX.Element | null {
  const t = useT();
  const { page } = usePages(async (port) => ({ entries: await port.accountReports(uid), next: null }));
  return <ReportRows rows={page === null || page === 'failed' ? page : page.entries} empty={t('reports.empty')} />;
}
