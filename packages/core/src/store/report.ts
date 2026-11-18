import { z } from 'zod';
import { LESSON_ID } from '../entry/key.ts';
import { entryKey, PAGE_ID, serverTime } from './ids.ts';

export const reportSchema = z
  .strictObject({
    key: entryKey,
    lessonId: z.string().regex(LESSON_ID).exactOptional(),
    pageId: z.string().regex(PAGE_ID).exactOptional(),
    kind: z.string(),
    targetId: z.string(),
    reason: z.string(),
    comment: z.string(),
    userAnswer: z.string().nullable(),
    verdict: z.enum(['empty', 'correct', 'alt', 'typo', 'wrong']).nullable(),
    snapshot: z.record(z.string(), z.unknown()).nullable(),
    createdAt: serverTime,
    status: z.enum(['open', 'limited', 'needs-code', 'fixed', 'rejected', 'issued']),
    claudeVerdict: z.unknown().exactOptional(),
    resolution: z.unknown().exactOptional(),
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
