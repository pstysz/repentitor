import { lessonJsonSchema } from '@repentitor/core/lesson/json-schema';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import type { z } from 'zod';

export const outputSchemas = {
  lesson: { schema: lessonSchema, jsonSchema: lessonJsonSchema },
} satisfies Record<string, { schema: z.ZodType; jsonSchema: Record<string, unknown> }>;

export type TaskClass = keyof typeof outputSchemas;
