import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isMainModule } from '../main-module.mjs';
import { jsonSchema, SCHEMA } from './config.mjs';

const SCHEMA_PATH = fileURLToPath(new URL('./config.schema.json', import.meta.url));

/**
 * @param {{ outputPath?: string, check?: boolean, schema?: import('./config.mjs').SchemaEntry[] }} [options]
 * @returns {boolean} false when check mode finds a missing or differing file
 */
export function generateSchema({ outputPath = SCHEMA_PATH, check = false, schema = SCHEMA } = {}) {
  const output = `${JSON.stringify(jsonSchema(schema), null, 2)}\n`;
  if (check) return existsSync(outputPath) && readFileSync(outputPath, 'utf8') === output;
  writeFileSync(outputPath, output);
  return true;
}

if (isMainModule(import.meta.url) && !generateSchema({ check: process.argv.includes('--check') })) {
  console.error('config.schema.json is stale: run npm run flow:schema:generate');
  process.exit(1);
}
