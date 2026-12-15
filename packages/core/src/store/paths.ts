import { LESSON_ID } from '../entry/key.ts';
import { DOC_LINK_KEY, isCalendarDate, MONTH_KEY, PAGE_ID, REPORT_ID } from './ids.ts';
import { HOUR_KEY } from './usage.ts';

const DOC_ID = /^(?!\.\.?$)(?!__.*__$)[^/]+$/;
const DAY_KEY = { test: isCalendarDate };
const HOUR_KEY_PATH = { test: (value: string): boolean => HOUR_KEY.test(value) && isCalendarDate(value.slice(0, 10)) };

const part = (value: string, pattern: Pick<RegExp, 'test'>, name: string): string => {
  if (!pattern.test(value)) throw new Error(`${value}: not a ${name}`);
  return value;
};

const id = (value: string): string => part(value, DOC_ID, 'document id');

export const accountPath = (uid: string): string => `accounts/${id(uid)}`;

export const learnerPath = (uid: string): string => `learners/${id(uid)}`;

export const sourcePath = (uid: string, sourceId: string): string => `${learnerPath(uid)}/sources/${id(sourceId)}`;

export const lessonPath = (uid: string, lessonId: string): string => `${learnerPath(uid)}/lessons/${part(lessonId, LESSON_ID, 'lesson id')}`;

export const progressPath = (uid: string, lessonId: string): string => `${learnerPath(uid)}/progress/${part(lessonId, LESSON_ID, 'lesson id')}`;

export const removedPath = (uid: string, lessonId: string): string => `${learnerPath(uid)}/removed/${part(lessonId, LESSON_ID, 'lesson id')}`;

export const wordPagePath = (uid: string, pageId: string): string => `${learnerPath(uid)}/words/${part(pageId, PAGE_ID, 'page id')}`;

export const statsMonthPath = (uid: string, month: string): string => `${learnerPath(uid)}/stats/${part(month, MONTH_KEY, 'month key')}`;

export const statsSummaryPath = (uid: string): string => `${learnerPath(uid)}/stats/summary`;

export const reviewLogPath = (uid: string, day: string): string => `${learnerPath(uid)}/reviewLog/${part(day, DAY_KEY, 'day key')}`;

export const reportPath = (uid: string, reportSeq: number): string => `${learnerPath(uid)}/reports/${part(`r${reportSeq}`, REPORT_ID, 'report id')}`;

export const docLinkPath = (key: string): string => `docLinks/${part(key, DOC_LINK_KEY, 'doc link key')}`;

export const usagePath = (uid: string): string => `usage/${id(uid)}`;

export const usageMonthPath = (uid: string, month: string): string => `${usagePath(uid)}/months/${part(month, MONTH_KEY, 'month key')}`;

export const grantPath = (uid: string): string => `grants/${id(uid)}`;

export const platformConfigPath = (): string => 'platform/config';

export const platformUsagePath = (): string => 'platform/usage';

export const platformUsageMonthPath = (month: string): string => `platform/usage/months/${part(month, MONTH_KEY, 'month key')}`;

export const platformDayPath = (day: string): string => `platform/stats/days/${part(day, DAY_KEY, 'day key')}`;

export const platformHealthPath = (): string => 'platform/health';

export const platformHealthHoursPath = (): string => 'platform/health/hours';

export const platformHealthHourPath = (hour: string): string => `${platformHealthHoursPath()}/${part(hour, HOUR_KEY_PATH, 'hour key')}`;

export const adminReportPath = (uid: string, reportId: string): string =>
  `platform/admin/reports/${id(uid)}_${part(reportId, REPORT_ID, 'report id')}`;

export const syncFailurePath = (uid: string): string => `platform/admin/syncFailures/${id(uid)}`;

export const auditLogPath = (auditId: string): string => `auditLog/${id(auditId)}`;
