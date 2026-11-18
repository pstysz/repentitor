import type { z } from 'zod';

export const learner = <T extends z.ZodType>(schema: T): T => schema.meta({ writer: 'learner' });

export const fn = <T extends z.ZodType>(schema: T): T => schema.meta({ writer: 'function' });

export const learnerFields = (schema: z.ZodObject): string[] =>
  Object.entries(schema.shape)
    .filter(([key, field]) => {
      const writer = field.meta()?.writer;
      if (writer === undefined) throw new Error(`${key}: no writer tag`);
      return writer === 'learner';
    })
    .map(([key]) => key);
