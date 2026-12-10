import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import lessonSeed from '../../../../seed/L01.json' with { type: 'json' };
import { ENTRY_ID } from '../entry/key.ts';
import { cleanStructuredLesson, lessonJsonSchema, structuredSchemaIssues, toStructuredSchema } from './json-schema.ts';
import { lessonSchema } from './schema.ts';

type SchemaNode = Record<string, unknown>;

const isNode = (value: unknown): value is SchemaNode => typeof value === 'object' && value !== null && !Array.isArray(value);

function* schemaNodes(node: SchemaNode): Generator<SchemaNode> {
  yield node;
  const children: unknown[] = [
    ...Object.values(isNode(node.properties) ? node.properties : {}),
    node.items,
    ...(Array.isArray(node.anyOf) ? node.anyOf : []),
    ...(Array.isArray(node.oneOf) ? node.oneOf : []),
    node.additionalProperties,
    ...Object.values(isNode(node.$defs) ? node.$defs : {}),
  ];
  for (const child of children) if (isNode(child)) yield* schemaNodes(child);
}

const REJECTED = ['minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'maxItems', 'oneOf'];

const synthetic = z.strictObject({
  text: z.string().min(1).max(5),
  count: z.int(),
  ratio: z.number().gt(0).lt(1).multipleOf(0.5),
  one: z.array(z.string()).min(1),
  two: z.array(z.string()).min(2),
  capped: z.array(z.string()).max(3),
  word: z.string().regex(/^[a-z]+$/),
  loose: z.looseObject({ a: z.string() }),
  choice: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('a'), list: z.array(z.string().min(1)).min(3), tags: z.array(z.string()).max(2) }),
    z.strictObject({ kind: z.literal('b') }),
  ]),
});

const nodesOf = (schema: unknown): SchemaNode[] => [...schemaNodes(schema as SchemaNode)];

const keysOf = (nodes: SchemaNode[]): Set<string> => new Set(nodes.flatMap((node) => Object.keys(node)));

const propertyOf = (schema: unknown, name: string): SchemaNode | undefined => (schema as { properties: Record<string, SchemaNode> }).properties[name];

describe('toStructuredSchema', () => {
  test('removes every rejected keyword', () => {
    expect(structuredSchemaIssues(toStructuredSchema(synthetic))).toEqual([]);
  });

  test('keeps what the API accepts', () => {
    const converted = toStructuredSchema(synthetic);
    expect(propertyOf(converted, 'one')?.minItems).toBe(1);
    expect(propertyOf(converted, 'word')?.pattern).toBe('^[a-z]+$');
  });

  test('moves maxItems into the description', () => {
    const converted = toStructuredSchema(z.strictObject({ a: z.array(z.string()).max(3), b: z.array(z.string()).length(3) }));
    const a = propertyOf(converted, 'a');
    const b = propertyOf(converted, 'b');
    expect(a).not.toHaveProperty('maxItems');
    expect(a?.description).toBe('At most 3 items.');
    expect(b).not.toHaveProperty('minItems');
    expect(b).not.toHaveProperty('maxItems');
    expect(b?.description).toBe('At most 3 items.');
  });

  test('keeps an existing description before the cap', () => {
    const converted = toStructuredSchema(z.strictObject({ a: z.array(z.string()).max(3).describe('Examples.') }));
    expect(propertyOf(converted, 'a')?.description).toBe('Examples. At most 3 items.');
  });

  test('a union of tagged objects merges into one object with the tag as enum', () => {
    const converted = toStructuredSchema(
      z.strictObject({
        choice: z.discriminatedUnion('kind', [
          z.strictObject({ kind: z.literal('a'), shared: z.string(), onlyA: z.string() }),
          z.strictObject({ kind: z.literal('b'), shared: z.string(), onlyB: z.int().optional() }),
          z.strictObject({ kind: z.literal('c'), shared: z.string().optional() }),
        ]),
      }),
    );
    const choice = propertyOf(converted, 'choice');
    expect(choice).not.toHaveProperty('anyOf');
    expect(choice?.additionalProperties).toBe(false);
    expect(propertyOf(choice, 'kind')).toEqual({ type: 'string', enum: ['a', 'b', 'c'] });
    expect(Object.keys((choice as { properties: object }).properties).sort()).toEqual(['kind', 'onlyA', 'onlyB', 'shared']);
    expect((choice as { required: string[] }).required.sort()).toEqual(['kind', 'onlyA', 'onlyB', 'shared']);
  });

  test('a union that is not of tagged objects stays an anyOf', () => {
    const converted = toStructuredSchema(z.strictObject({ either: z.union([z.string(), z.strictObject({ a: z.string() })]) }));
    expect(propertyOf(converted, 'either')?.anyOf).toHaveLength(2);
  });
});

const unionProperties = (count: number, make: () => SchemaNode): SchemaNode => ({
  type: 'object',
  properties: Object.fromEntries(Array.from({ length: count }, (_, index) => [`p${index}`, make()])),
  required: Array.from({ length: count }, (_, index) => `p${index}`),
  additionalProperties: false,
});

const anyOfString = (): SchemaNode => ({ anyOf: [{ type: 'string' }, { type: 'integer' }] });

describe('structuredSchemaIssues', () => {
  test('reports every rejected keyword of raw zod output', () => {
    const issues = structuredSchemaIssues(z.toJSONSchema(synthetic));
    for (const keyword of REJECTED) expect(issues.some((issue) => issue.endsWith(`rejected keyword ${keyword}`))).toBe(true);
    expect(issues).toContain('#/properties/two: minItems 2');
    expect(issues).toContain('#/properties/loose: additionalProperties is not false');
    expect(issues).toContain('#/properties/choice/oneOf/0/properties/list: minItems 3');
  });

  test('walks anyOf branches', () => {
    expect(structuredSchemaIssues({ anyOf: [{ type: 'string', maxLength: 3 }, { type: 'null' }] })).toEqual([
      '#/anyOf/0: rejected keyword maxLength',
    ]);
  });

  test('reports maxItems', () => {
    const schema = {
      type: 'object',
      properties: { a: { type: 'array', items: { type: 'string' }, maxItems: 3 } },
      required: ['a'],
      additionalProperties: false,
    };
    expect(structuredSchemaIssues(schema)).toEqual(['#/properties/a: rejected keyword maxItems']);
  });

  test('accepts minItems 1', () => {
    const issues = structuredSchemaIssues(z.toJSONSchema(synthetic));
    expect(issues.filter((issue) => issue.startsWith('#/properties/one:'))).toEqual([]);
  });

  test('reports an optional property', () => {
    const schema = { type: 'object', properties: { a: { type: 'string' }, b: { type: 'string' } }, required: ['b'], additionalProperties: false };
    expect(structuredSchemaIssues(schema)).toEqual(['#: optional property a']);
  });

  test('counts unions over the whole schema', () => {
    expect(structuredSchemaIssues(unionProperties(17, anyOfString))).toEqual(['#: 17 unions, limit 16']);
    expect(structuredSchemaIssues(unionProperties(16, anyOfString))).toEqual([]);
    const nested = unionProperties(16, anyOfString);
    const inner = unionProperties(1, anyOfString);
    (nested.properties as SchemaNode).inner = inner;
    (nested.required as string[]).push('inner');
    expect(structuredSchemaIssues(nested)).toEqual(['#: 17 unions, limit 16']);
  });

  test('counts an array type as a union', () => {
    expect(structuredSchemaIssues(unionProperties(17, () => ({ type: ['string', 'null'] })))).toEqual(['#: 17 unions, limit 16']);
  });

  test('walks $defs and additionalProperties schemas', () => {
    const defs = { $defs: { d: { type: 'string', maxLength: 3 } }, type: 'object', properties: {}, required: [], additionalProperties: false };
    expect(structuredSchemaIssues(defs)).toEqual(['#/$defs/d: rejected keyword maxLength']);
    const list = { type: 'array', items: { type: 'object', additionalProperties: { type: 'string', minLength: 1 } } };
    expect(structuredSchemaIssues(list)).toContain('#/items/additionalProperties: rejected keyword minLength');
  });
});

describe('lessonJsonSchema', () => {
  test('lesson schema has no anyOf', () => {
    expect(keysOf(nodesOf(lessonJsonSchema))).not.toContain('anyOf');
  });

  test('lesson schema passes the structured output checks', () => {
    expect(structuredSchemaIssues(lessonJsonSchema)).toEqual([]);
  });

  test('every property of lessonJsonSchema is required', () => {
    const objects = nodesOf(lessonJsonSchema).filter((node) => isNode(node.properties));
    expect(objects.length).toBeGreaterThan(1);
    for (const node of objects) expect(node.required).toEqual(Object.keys(node.properties as SchemaNode));
  });

  test('lessonJsonSchema merges items on kind and exercises on type', () => {
    const items = (propertyOf(lessonJsonSchema, 'items') as { items: SchemaNode }).items;
    const exercises = (propertyOf(lessonJsonSchema, 'exercises') as { items: SchemaNode }).items;
    expect(propertyOf(items, 'kind')).toEqual({ type: 'string', enum: ['vocab', 'correction'] });
    expect(propertyOf(exercises, 'type')).toEqual({ type: 'string', enum: ['gap', 'fix', 'choice', 'translate'] });
  });

  test('the merged accept of items and exercises needs at least 1 entry', () => {
    const items = (propertyOf(lessonJsonSchema, 'items') as { items: SchemaNode }).items;
    const exercises = (propertyOf(lessonJsonSchema, 'exercises') as { items: SchemaNode }).items;
    expect(propertyOf(items, 'accept')?.minItems).toBe(1);
    expect(propertyOf(exercises, 'accept')?.minItems).toBe(1);
  });

  test('item and exercise ids carry the entry id pattern', () => {
    const items = (propertyOf(lessonJsonSchema, 'items') as { items: SchemaNode }).items;
    const exercises = (propertyOf(lessonJsonSchema, 'exercises') as { items: SchemaNode }).items;
    expect(propertyOf(items, 'id')?.pattern).toBe(ENTRY_ID.source);
    expect(propertyOf(exercises, 'id')?.pattern).toBe(ENTRY_ID.source);
  });

  test('the merged item context is a required string', () => {
    const items = (propertyOf(lessonJsonSchema, 'items') as { items: SchemaNode }).items;
    expect(propertyOf(items, 'context')).toEqual({ type: 'string' });
    expect(items.required).toContain('context');
  });

  test('the model sets strictPunct on exercises only', () => {
    const items = (propertyOf(lessonJsonSchema, 'items') as { items: SchemaNode }).items;
    const exercises = (propertyOf(lessonJsonSchema, 'exercises') as { items: SchemaNode }).items;
    expect(Object.keys(items.properties as SchemaNode)).not.toContain('strictPunct');
    expect(Object.keys(items.properties as SchemaNode)).not.toContain('strictSpelling');
    expect(Object.keys(exercises.properties as SchemaNode)).toContain('strictPunct');
    expect(Object.keys(exercises.properties as SchemaNode)).not.toContain('strictSpelling');
  });
});

const at = lessonSeed.items.findIndex((item) => item.kind === 'correction');

const withCorrection = (patch: Record<string, unknown>) => ({
  ...lessonSeed,
  items: lessonSeed.items.map((item, index) => (index === at ? { ...item, ...patch } : item)),
});

describe('cleanStructuredLesson', () => {
  test('cleanStructuredLesson drops keys of another kind and empty optional values', () => {
    const raw = withCorrection({ en: '', context: '', wrong: '', cloze: 'She ___ in an office.', answer: 'works' });
    expect(lessonSchema.safeParse(raw).success).toBe(false);
    const cleaned = cleanStructuredLesson(raw) as typeof raw;
    expect(cleaned.items[at]).not.toHaveProperty('en');
    expect(cleaned.items[at]).not.toHaveProperty('context');
    expect(cleaned.items[at]).not.toHaveProperty('wrong');
    expect(cleaned.items[at]).toMatchObject({ cloze: 'She ___ in an office.', answer: 'works' });
    expect(lessonSchema.safeParse(cleaned).success).toBe(true);
    expect(raw.items[at]).toHaveProperty('en', '');
  });

  test('cleanStructuredLesson drops an empty vocab context', () => {
    const vocabAt = lessonSeed.items.findIndex((item) => item.kind === 'vocab');
    const raw = {
      ...lessonSeed,
      items: lessonSeed.items.map((item, index) => (index === vocabAt ? { ...item, context: '' } : item)),
    };
    expect(lessonSchema.safeParse(raw).success).toBe(false);
    const cleaned = cleanStructuredLesson(raw) as typeof raw;
    expect(cleaned.items[vocabAt]).not.toHaveProperty('context');
    expect(lessonSchema.safeParse(cleaned).success).toBe(true);
  });

  test('cleanStructuredLesson keeps a required empty value', () => {
    const raw = withCorrection({ answer: '', wrong: '' });
    const cleaned = cleanStructuredLesson(raw) as typeof raw;
    expect(cleaned.items[at]).toHaveProperty('answer', '');
    const parsed = lessonSchema.safeParse(cleaned);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues.map((issue) => issue.path.join('.'))).toEqual([`items.${at}.answer`]);
  });

  test('cleanStructuredLesson drops keys of another exercise type and empty optional exercise values', () => {
    const gap = lessonSeed.exercises.find((entry) => entry.type === 'gap');
    const raw = { ...lessonSeed, exercises: [{ ...gap, options: [], native: '', itemId: '' }] };
    const cleaned = cleanStructuredLesson(raw) as typeof raw;
    expect(cleaned.exercises[0]).not.toHaveProperty('itemId');
    expect(cleaned).toEqual({ ...lessonSeed, exercises: [{ ...gap, itemId: undefined }] });
  });

  test('cleanStructuredLesson keeps a choice accept', () => {
    const choice = lessonSeed.exercises.find((entry) => entry.type === 'choice');
    const raw = { ...lessonSeed, exercises: [choice] };
    const cleaned = cleanStructuredLesson(raw) as typeof raw;
    expect(cleaned.exercises[0]?.accept).toEqual(['lives']);
    expect(lessonSchema.safeParse(cleaned).success).toBe(true);
  });

  test('an exercise strictPunct false passes lessonSchema', () => {
    const gap = lessonSeed.exercises.find((entry) => entry.type === 'gap');
    const raw = { ...lessonSeed, exercises: [{ ...gap, strictPunct: false }] };
    const cleaned = cleanStructuredLesson(raw) as typeof raw;
    expect(cleaned.exercises[0]).toHaveProperty('strictPunct', false);
    expect(lessonSchema.safeParse(cleaned).success).toBe(true);
  });

  test('cleanStructuredLesson leaves an element with an unknown tag and a non-object input unchanged', () => {
    const raw = withCorrection({ kind: 'nope', en: '' });
    expect((cleanStructuredLesson(raw) as typeof raw).items[at]).toBe(raw.items[at]);
    expect(cleanStructuredLesson('not json')).toBe('not json');
    expect(cleanStructuredLesson(null)).toBeNull();
    expect(cleanStructuredLesson([1])).toEqual([1]);
  });
});
