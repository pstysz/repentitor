import { z } from 'zod';
import { MAX_ID_LENGTH } from '../store/audit-log.ts';
import { DOC_LINK_KEY, epochMs, REPORT_ID } from '../store/ids.ts';
import { learnerPath } from '../store/paths.ts';
import { limitOverrideSchema, MODEL_FEATURES, SERVICE_STATES, TASK_CLASSES } from '../store/platform-config.ts';
import { REPORT_TEXT_MAX } from '../store/report.ts';

export const ADMIN_ACTIONS = [
  'recordIssue',
  'rejectReport',
  'setRegistration',
  'setServiceState',
  'blockAccount',
  'unblockAccount',
  'setLimitOverride',
  'unlinkSource',
  'regenerateLessons',
  'setModelFeatures',
  'setTaskModel',
  'retrySync',
] as const satisfies readonly string[];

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

export const accountInput = z.strictObject({ uid });

export const unlinkSourceInput = z.strictObject({ uid, sourceId: z.string().regex(DOC_LINK_KEY) });

export const retrySyncInput = z.strictObject({ uid, sourceId: z.string().regex(DOC_LINK_KEY) });

export const setLimitOverrideInput = z.strictObject({
  uid,
  override: limitOverrideSchema.refine((override) => Object.keys(override).length > 0, 'must set at least one limit').nullable(),
});

export const regenerateLessonsInput = z.strictObject({ uid, dryRun: z.boolean() });

export const regenerateLessonsResult = z.strictObject({
  below: z.int().nonnegative(),
  marked: z.int().nonnegative(),
  reservation: z.number().nonnegative(),
});

export type AccountInput = z.infer<typeof accountInput>;
export type SetLimitOverrideInput = z.infer<typeof setLimitOverrideInput>;
export type UnlinkSourceInput = z.infer<typeof unlinkSourceInput>;
export type RetrySyncInput = z.infer<typeof retrySyncInput>;
export type RegenerateLessonsInput = z.infer<typeof regenerateLessonsInput>;
export type RegenerateLessonsResult = z.infer<typeof regenerateLessonsResult>;

export const accountRowSchema = z.strictObject({
  uid,
  email: z.string().exactOptional(),
  createdAt: epochMs,
  lastSignInAt: epochMs.exactOptional(),
  blocked: z.boolean(),
  monthCost: z.number().nonnegative(),
  dayRequests: z.int().nonnegative(),
  sourceIds: z.array(z.string().regex(DOC_LINK_KEY)),
  override: limitOverrideSchema.exactOptional(),
});

export const listAccountsResult = z.strictObject({ accounts: z.array(accountRowSchema) });

export type AccountRow = z.infer<typeof accountRowSchema>;

export const setRegistrationInput = z.strictObject({ state: z.enum(['open', 'closed']) });

export const setServiceStateInput = z.strictObject({ state: z.enum(SERVICE_STATES) });

export const setModelFeaturesInput = z.strictObject({ state: z.enum(MODEL_FEATURES) });

export const setTaskModelInput = z.strictObject({ taskClass: z.enum(TASK_CLASSES), model: z.string().min(1).max(MAX_ID_LENGTH) });

export type SetModelFeaturesInput = z.infer<typeof setModelFeaturesInput>;
export type SetTaskModelInput = z.infer<typeof setTaskModelInput>;
