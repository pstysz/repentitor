import { z } from 'zod';
import { ENTRY_ID } from '../entry/key.ts';
import { lessonSchema, lessonShape } from '../lesson/schema.ts';
import { serverTime } from './ids.ts';

const explanations = z.record(z.string().regex(ENTRY_ID), z.unknown());
const contentKeys = Object.keys(lessonShape.shape) as (keyof typeof lessonShape.shape)[];

export const lessonDocSchema = z
  .strictObject({
    ...lessonShape.shape,
    promptVersion: z.unknown().exactOptional(),
    hash: z.string().exactOptional(),
    explanations: z.strictObject({ items: explanations.exactOptional(), exercises: explanations.exactOptional() }).exactOptional(),
    updatedAt: serverTime,
    deletedAt: serverTime.exactOptional(),
  })
  .superRefine((doc, ctx) => {
    const content = Object.fromEntries(contentKeys.map((key) => [key, doc[key]]));
    const result = lessonSchema.safeParse(content);
    for (const issue of result.error?.issues ?? []) ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
  });

export type LessonDoc = z.infer<typeof lessonDocSchema>;
