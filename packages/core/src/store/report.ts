import { z } from 'zod';
import { LESSON_ID } from '../entry/key.ts';
import { entryKey, PAGE_ID, serverTime } from './ids.ts';
import { fn, learner } from './writer.ts';

export const OPEN_REPORT_CAP = 5;

export const reportSchema = z
  .strictObject({
    key: learner(entryKey),
    lessonId: learner(z.string().regex(LESSON_ID).exactOptional()),
    pageId: learner(z.string().regex(PAGE_ID).exactOptional()),
    kind: learner(z.string()),
    targetId: learner(z.string()),
    reason: learner(z.string()),
    comment: learner(z.string()),
    userAnswer: learner(z.string().nullable()),
    verdict: learner(z.enum(['empty', 'correct', 'alt', 'typo', 'wrong']).nullable()),
    snapshot: learner(z.record(z.string(), z.unknown()).nullable()),
    createdAt: learner(serverTime),
    status: learner(z.enum(['open', 'limited', 'needs-code', 'fixed', 'rejected', 'issued'])),
    claudeVerdict: fn(z.unknown().exactOptional()),
    resolution: fn(z.unknown().exactOptional()),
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
