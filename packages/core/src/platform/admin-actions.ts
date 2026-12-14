import { z } from 'zod';
import { MAX_ID_LENGTH } from '../store/audit-log.ts';
import { REPORT_ID } from '../store/ids.ts';
import { learnerPath } from '../store/paths.ts';
import { SERVICE_STATES } from '../store/platform-config.ts';
import { REPORT_TEXT_MAX } from '../store/report.ts';

export const ADMIN_ACTIONS = ['recordIssue', 'rejectReport', 'setRegistration', 'setServiceState'] as const satisfies readonly string[];

export type AdminAction = (typeof ADMIN_ACTIONS)[number];

const isLearnerId = (uid: string): boolean => {
  try {
    learnerPath(uid);
    return true;
  } catch {
    return false;
  }
};

const uid = z.string().min(1).max(MAX_ID_LENGTH).refine(isLearnerId, 'must be a document id');

const reportId = z.string().regex(REPORT_ID);

export const recordIssueInput = z.strictObject({ uid, reportId, issue: z.int().positive() });

export const rejectReportInput = z.strictObject({
  uid,
  reportId,
  note: z.string().min(1).max(REPORT_TEXT_MAX.comment).exactOptional(),
});

export type RecordIssueInput = z.infer<typeof recordIssueInput>;
export type RejectReportInput = z.infer<typeof rejectReportInput>;

export const setRegistrationInput = z.strictObject({ state: z.enum(['open', 'closed']) });

export const setServiceStateInput = z.strictObject({ state: z.enum(SERVICE_STATES) });
