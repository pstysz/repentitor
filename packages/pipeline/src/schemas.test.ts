import { lessonJsonSchema, structuredSchemaIssues } from '@repentitor/core/lesson/json-schema';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { describe, expect, test } from 'vitest';
import { outputSchemas } from './schemas.ts';

describe('outputSchemas', () => {
  test.each(Object.keys(outputSchemas))('%s JSON schema passes the structured output checks', (taskClass) => {
    expect(structuredSchemaIssues(outputSchemas[taskClass as keyof typeof outputSchemas].jsonSchema)).toEqual([]);
  });

  test('the lesson row uses the core schema and conversion', () => {
    expect(outputSchemas.lesson.schema).toBe(lessonSchema);
    expect(outputSchemas.lesson.jsonSchema).toBe(lessonJsonSchema);
  });
});
