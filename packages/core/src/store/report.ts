import { z } from 'zod';
import { LESSON_ID } from '../entry/key.ts';
import { entryKey, epochMs, PAGE_ID, serverTime } from './ids.ts';
import { fn, learner } from './writer.ts';

export const OPEN_REPORT_CAP = 30;

export const REPORT_TEXT_MAX = {
  key: 64,
  lessonId: 16,
  pageId: 16,
  kind: 16,
  targetId: 32,
  reason: 32,
  comment: 1000,
  userAnswer: 500,
  verdict: 8,
} as const;

export const REPORT_REASONS = ['accept', 'wrong-answer', 'nonsense', 'explain', 'app', 'other'] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export const FINAL_REPORT_STATUSES = ['fixed', 'rejected', 'issued'] as const;

export const maxUnits = (max: number) => (ctx: z.core.ParsePayload<string>) => {
  if (ctx.value.length > max) {
    ctx.issues.push({ code: 'too_big', origin: 'string', maximum: max, inclusive: true, input: ctx.value });
  }
};

export const reportSchema = z
  .strictObject({
    key: learner(entryKey.check(maxUnits(REPORT_TEXT_MAX.key))),
    lessonId: learner(z.string().check(maxUnits(REPORT_TEXT_MAX.lessonId)).regex(LESSON_ID).exactOptional()),
    pageId: learner(z.string().check(maxUnits(REPORT_TEXT_MAX.pageId)).regex(PAGE_ID).exactOptional()),
    kind: learner(z.string().check(maxUnits(REPORT_TEXT_MAX.kind))),
    targetId: learner(z.string().check(maxUnits(REPORT_TEXT_MAX.targetId))),
    reason: learner(z.string().check(maxUnits(REPORT_TEXT_MAX.reason))),
    comment: learner(z.string().check(maxUnits(REPORT_TEXT_MAX.comment))),
    userAnswer: learner(z.string().check(maxUnits(REPORT_TEXT_MAX.userAnswer)).nullable()),
    verdict: learner(z.enum(['empty', 'correct', 'alt', 'typo', 'wrong']).nullable()),
    snapshot: learner(z.record(z.string(), z.unknown()).nullable()),
    createdAt: learner(serverTime),
    status: learner(z.enum(['open', 'limited', 'needs-code', 'fixed', 'rejected', 'issued'])),
    claudeVerdict: fn(z.strictObject({ outcome: z.enum(['fix', 'no-change', 'needs-code']), diagnosis: z.string() }).exactOptional()),
    resolution: fn(
      z
        .strictObject({
          at: epochMs,
          by: z.enum(['model', 'code', 'admin']),
          note: z.string().exactOptional(),
          code: z.enum(['missing', 'failed', 'issued', 'rejected', 'shipped']).exactOptional(),
          changed: z.array(z.string()).exactOptional(),
          issue: z.int().positive().exactOptional(),
        })
        .exactOptional(),
    ),
    handling: fn(
      z
        .strictObject({
          claimedAt: epochMs.exactOptional(),
          retryAt: epochMs.exactOptional(),
          failures: z.int().nonnegative().exactOptional(),
          limitedBy: z.string().exactOptional(),
          releasedAt: epochMs.exactOptional(),
          answeredAt: epochMs.exactOptional(),
        })
        .exactOptional(),
    ),
  })
  .superRefine((report, ctx) => {
    const own = report.key.startsWith('own:');
    if (report.lessonId !== (own ? undefined : report.key.split(':')[0])) {
      ctx.addIssue({ code: 'custom', path: ['lessonId'], message: own ? 'must be absent for an own word' : 'must equal the lesson of key' });
    }
    if ((report.pageId === undefined) === own) {
      ctx.addIssue({ code: 'custom', path: ['pageId'], message: own ? 'must name the word page' : 'must be absent for a lesson entry' });
    }
  });

export type Report = z.infer<typeof reportSchema>;
