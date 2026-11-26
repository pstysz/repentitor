import { createContext, type JSX, type ReactNode, useContext } from 'react';
import type { Report } from './report.ts';

const ReportContext = createContext<Report>((error) => console.error(error));

export function ReportProvider({ report, children }: { report: Report; children?: ReactNode }): JSX.Element {
  return <ReportContext value={report}>{children}</ReportContext>;
}

export function useReport(): Report {
  return useContext(ReportContext);
}
