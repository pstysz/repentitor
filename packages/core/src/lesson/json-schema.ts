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

const mergeTaggedObjects = (union: unknown[]): Node | undefined => {
  const branches = union.filter(isNode);
  if (branches.length !== union.length || branches.length === 0 || !branches.every((branch) => branch.type === 'object')) return undefined;
  const tag = Object.keys(propertiesOf(branches[0]!)).find((key) => branches.every((branch) => tagValues(propertiesOf(branch)[key]) !== undefined));
  if (tag === undefined) return undefined;
  const properties: Node = {};
  for (const branch of branches) {
    for (const [key, value] of Object.entries(propertiesOf(branch))) if (!(key in properties)) properties[key] = value;
  }
  properties[tag] = { type: 'string', enum: branches.flatMap((branch) => tagValues(propertiesOf(branch)[tag]) ?? []) };
  const shared = requiredOf(branches[0]!).filter((key) => key !== tag && branches.every((branch) => requiredOf(branch).includes(key)));
  return { type: 'object', properties, required: [tag, ...shared], additionalProperties: false };
};

export const toStructuredSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, {
    override: ({ jsonSchema }) => {
      if (jsonSchema.oneOf !== undefined) {
        jsonSchema.anyOf = jsonSchema.oneOf;
        delete jsonSchema.oneOf;
      }
      const merged = Array.isArray(jsonSchema.anyOf) ? mergeTaggedObjects(jsonSchema.anyOf) : undefined;
      if (merged !== undefined) {
        delete jsonSchema.anyOf;
        Object.assign(jsonSchema, merged);
      }
      for (const keyword of REMOVED) delete jsonSchema[keyword];
      if (typeof jsonSchema.minItems === 'number' && jsonSchema.minItems > 1) delete jsonSchema.minItems;
      if (jsonSchema.additionalProperties !== undefined && jsonSchema.additionalProperties !== false) jsonSchema.additionalProperties = false;
    },
  });

export const lessonJsonSchema = toStructuredSchema(lessonShape);
