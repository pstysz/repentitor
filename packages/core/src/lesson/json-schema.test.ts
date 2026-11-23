import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import lessonSeed from '../../../../seed/L01.json' with { type: 'json' };
import { ENTRY_ID } from '../entry/key.ts';
import { cleanStructuredLesson, lessonJsonSchema, toStructuredSchema } from './json-schema.ts';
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

const REJECTED = ['minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'oneOf'];

const synthetic = z.strictObject({
  text: z.string().min(1).max(5),
  count: z.int(),
  ratio: z.number().gt(0).lt(1).multipleOf(0.5),
  one: z.array(z.string()).min(1),
  two: z.array(z.string()).min(2),
  word: z.string().regex(/^[a-z]+$/),
  loose: z.looseObject({ a: z.string() }),
  choice: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('a'), list: z.array(z.string().min(1)).min(3) }),
    z.strictObject({ kind: z.literal('b') }),
  ]),
});

const nodesOf = (schema: unknown): SchemaNode[] => [...schemaNodes(schema as SchemaNode)];

const keysOf = (nodes: SchemaNode[]): Set<string> => new Set(nodes.flatMap((node) => Object.keys(node)));

const expectNoRejectedKeyword = (schema: unknown): void => {
  const nodes = nodesOf(schema);
  for (const keyword of REJECTED) expect(keysOf(nodes)).not.toContain(keyword);
  expect(nodes.filter((node) => typeof node.minItems === 'number' && node.minItems > 1)).toEqual([]);
  expect(nodes.filter((node) => 'properties' in node && node.additionalProperties !== false)).toEqual([]);
};

const propertyOf = (schema: unknown, name: string): SchemaNode | undefined => (schema as { properties: Record<string, SchemaNode> }).properties[name];

describe('toStructuredSchema', () => {
  test('raw zod output holds every rejected keyword', () => {
    const nodes = nodesOf(z.toJSONSchema(synthetic));
    for (const keyword of REJECTED) expect(keysOf(nodes)).toContain(keyword);
    expect(nodes.some((node) => typeof node.minItems === 'number' && node.minItems >= 2)).toBe(true);
    expect(nodes.some((node) => 'additionalProperties' in node && node.additionalProperties !== false)).toBe(true);
  });

  test('removes every rejected keyword', () => {
    expectNoRejectedKeyword(toStructuredSchema(synthetic));
  });

  test('keeps what the API accepts', () => {
    const converted = toStructuredSchema(synthetic);
    expect(propertyOf(converted, 'one')?.minItems).toBe(1);
    expect(propertyOf(converted, 'word')?.pattern).toBe('^[a-z]+$');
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

describe('lessonJsonSchema', () => {
  test('lesson schema has no anyOf', () => {
    expect(keysOf(nodesOf(lessonJsonSchema))).not.toContain('anyOf');
  });

  test('lesson schema holds no rejected keyword', () => {
    expectNoRejectedKeyword(lessonJsonSchema);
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

  test('the model sets strictPunct on exercises only', () => {
    const items = (propertyOf(lessonJsonSchema, 'items') as { items: SchemaNode }).items;
    const exercises = (propertyOf(lessonJsonSchema, 'exercises') as { items: SchemaNode }).items;
    expect(Object.keys(items.properties as SchemaNode)).not.toContain('strictPunct');
    expect(Object.keys(items.properties as SchemaNode)).not.toContain('strictSpelling');
    expect(Object.keys(exercises.properties as SchemaNode)).toContain('strictPunct');
    expect(Object.keys(exercises.properties as SchemaNode)).not.toContain('strictSpelling');
  });

  test('lesson schema stays inside the structured output limits', () => {
    const nodes = nodesOf(lessonJsonSchema);
    const optional = nodes.reduce((sum, node) => {
      const required = Array.isArray(node.required) ? node.required : [];
      return sum + Object.keys(isNode(node.properties) ? node.properties : {}).filter((key) => !required.includes(key)).length;
    }, 0);
    const unions = nodes.filter((node) => 'anyOf' in node || Array.isArray(node.type)).length;
    expect(optional).toBe(0);
    expect(unions).toBeLessThanOrEqual(16);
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
