import { z } from 'zod';
import { lessonShape } from './schema.ts';

const REMOVED = ['minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'pattern'] as const;

export const toStructuredSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      if (jsonSchema.oneOf !== undefined) {
        jsonSchema.anyOf = jsonSchema.oneOf;
        delete jsonSchema.oneOf;
      }
      for (const keyword of REMOVED) delete jsonSchema[keyword];
      if (typeof jsonSchema.minItems === 'number' && jsonSchema.minItems > 1) delete jsonSchema.minItems;
      if (jsonSchema.additionalProperties !== undefined && jsonSchema.additionalProperties !== false) jsonSchema.additionalProperties = false;
    },
  });

export const lessonJsonSchema = toStructuredSchema(lessonShape);
