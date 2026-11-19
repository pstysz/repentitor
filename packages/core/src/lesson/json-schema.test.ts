import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { lessonJsonSchema, toStructuredSchema } from './json-schema.ts';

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
    expect((choice as { required: string[] }).required).toEqual(['kind']);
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

  test('lesson schema stays inside the structured output limits', () => {
    const nodes = nodesOf(lessonJsonSchema);
    const optional = nodes.reduce((sum, node) => {
      const required = Array.isArray(node.required) ? node.required : [];
      return sum + Object.keys(isNode(node.properties) ? node.properties : {}).filter((key) => !required.includes(key)).length;
    }, 0);
    const unions = nodes.filter((node) => 'anyOf' in node || Array.isArray(node.type)).length;
    expect(optional).toBeLessThanOrEqual(24);
    expect(unions).toBeLessThanOrEqual(16);
  });
});
