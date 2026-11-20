import { z } from 'zod';
import { lessonShape } from './schema.ts';

const REMOVED = ['minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf'] as const;

type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && !Array.isArray(value);

const tagValues = (property: unknown): unknown[] | undefined => {
  if (!isNode(property)) return undefined;
  if ('const' in property) return [property.const];
  return Array.isArray(property.enum) ? property.enum : undefined;
};

const propertiesOf = (branch: Node): Node => (isNode(branch.properties) ? branch.properties : {});

const requiredOf = (branch: Node): string[] => (Array.isArray(branch.required) ? branch.required : []);

const tagOf = (branches: Node[]): string | undefined => {
  const [first] = branches;
  if (first === undefined) return undefined;
  return Object.keys(propertiesOf(first)).find((key) => branches.every((branch) => tagValues(propertiesOf(branch)[key]) !== undefined));
};

const mergeTaggedObjects = (union: unknown[]): Node | undefined => {
  const branches = union.filter(isNode);
  if (branches.length !== union.length || !branches.every((branch) => branch.type === 'object')) return undefined;
  const tag = tagOf(branches);
  if (tag === undefined) return undefined;
  const properties: Node = {};
  for (const branch of branches) {
    for (const [key, value] of Object.entries(propertiesOf(branch))) if (!(key in properties)) properties[key] = value;
  }
  properties[tag] = { type: 'string', enum: branches.flatMap((branch) => tagValues(propertiesOf(branch)[tag]) ?? []) };
  return { type: 'object', properties, additionalProperties: false };
};

const mergeUnion = (node: Node): void => {
  if (node.oneOf !== undefined) {
    node.anyOf = node.oneOf;
    delete node.oneOf;
  }
  const merged = Array.isArray(node.anyOf) ? mergeTaggedObjects(node.anyOf) : undefined;
  if (merged !== undefined) {
    delete node.anyOf;
    Object.assign(node, merged);
  }
};

export const toStructuredSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      mergeUnion(jsonSchema);
      for (const keyword of REMOVED) delete jsonSchema[keyword];
      if (typeof jsonSchema.minItems === 'number' && jsonSchema.minItems > 1) delete jsonSchema.minItems;
      if (jsonSchema.additionalProperties !== undefined && jsonSchema.additionalProperties !== false) jsonSchema.additionalProperties = false;
      if (isNode(jsonSchema.properties)) jsonSchema.required = Object.keys(jsonSchema.properties);
    },
  });

const MODEL_OMITTED: Record<string, string[]> = {
  items: ['strictPunct', 'strictSpelling'],
  exercises: ['strictSpelling'],
};

const withoutKeys = (schema: Node, omitted: Record<string, string[]>): Node => {
  const properties = { ...propertiesOf(schema) };
  for (const [list, keys] of Object.entries(omitted)) {
    const property = properties[list] as { items: Node };
    const kept = Object.fromEntries(Object.entries(propertiesOf(property.items)).filter(([key]) => !keys.includes(key)));
    properties[list] = { ...property, items: { ...property.items, properties: kept, required: Object.keys(kept) } };
  }
  return { ...schema, properties };
};

export const lessonJsonSchema = withoutKeys(toStructuredSchema(lessonShape), MODEL_OMITTED);

type Branch = { values: unknown[]; properties: Node; required: string[] };
type TaggedList = { tag: string; branches: Branch[] };

const plainLesson = z.toJSONSchema(lessonShape) as Node;

const taggedLists = new Map(
  Object.entries(propertiesOf(plainLesson)).flatMap(([key, property]): [string, TaggedList][] => {
    const element = isNode(property) && isNode(property.items) ? property.items : {};
    const union = Array.isArray(element.oneOf) ? element.oneOf.filter(isNode) : [];
    const tag = tagOf(union);
    if (tag === undefined) return [];
    const branches = union.map((branch) => ({
      values: tagValues(propertiesOf(branch)[tag]) ?? [],
      properties: propertiesOf(branch),
      required: requiredOf(branch),
    }));
    return [[key, { tag, branches }]];
  }),
);

const isEmpty = (value: unknown): boolean => value === '' || value === null || (Array.isArray(value) && value.length === 0);

const withoutEmptyOptional = (value: Node, properties: Node, required: string[]): Node =>
  Object.fromEntries(Object.entries(value).filter(([key, entry]) => !(Object.hasOwn(properties, key) && !required.includes(key) && isEmpty(entry))));

const cleanEntry = (entry: unknown, { tag, branches }: TaggedList): unknown => {
  if (!isNode(entry)) return entry;
  const branch = branches.find(({ values }) => values.includes(entry[tag]));
  if (branch === undefined) return entry;
  const known = Object.fromEntries(Object.entries(entry).filter(([key]) => Object.hasOwn(branch.properties, key)));
  return withoutEmptyOptional(known, branch.properties, branch.required);
};

export const cleanStructuredLesson = (value: unknown): unknown => {
  if (!isNode(value)) return value;
  const cleaned = withoutEmptyOptional(value, propertiesOf(plainLesson), requiredOf(plainLesson));
  for (const [key, list] of taggedLists) {
    const entries = cleaned[key];
    if (Array.isArray(entries)) cleaned[key] = entries.map((entry) => cleanEntry(entry, list));
  }
  return cleaned;
};
