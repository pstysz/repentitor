import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ruleConstants } from '@repentitor/core/store/rules';
import { isMainModule } from './main-module.mjs';

export const HEADER = '// Generated from firestore.rules.tmpl by `npm run rules:generate`. Do not edit.';

/** @typedef {import('@repentitor/core/store/rules').RuleConstants} RuleConstants */

/**
 * @param {string[] | number[]} list
 * @returns {string}
 */
function renderList(list) {
  return `[${list.map((value) => (typeof value === 'string' ? `'${value}'` : String(value))).join(', ')}]`;
}

/**
 * @param {string} name
 * @param {RuleConstants['fields']} fields
 * @returns {string}
 */
function renderField(name, fields) {
  const [, documents, field] = /^([\w,]+)\.(\w+)$/.exec(name) ?? [];
  if (documents === undefined || field === undefined) throw new Error(`unknown placeholder ${name}`);
  for (const document of documents.split(',')) {
    if (!(Object.hasOwn(fields, document) && fields[document]?.includes(field))) throw new Error(`${document}.${field}: no such field`);
  }
  return field;
}

/**
 * @param {string} name
 * @param {RuleConstants['scalars']} scalars
 * @param {Set<string>} used
 * @returns {string | undefined} undefined when the name is no repeat
 */
function renderRepeat(name, scalars, used) {
  const [, repeated, text] = /^(\w+)\*:(.*)$/s.exec(name) ?? [];
  if (repeated === undefined || text === undefined) return undefined;
  const count = Object.hasOwn(scalars, repeated) ? scalars[repeated] : undefined;
  if (count === undefined) throw new Error(`unknown placeholder ${name}`);
  used.add(repeated);
  return Array.from({ length: count }, (_value, index) => text.replaceAll('#', String(index))).join('');
}

/**
 * @param {string} template
 * @param {RuleConstants} constants
 * @returns {string}
 */
export function render(template, { fields, lists, scalars, patterns }) {
  /** @type {Set<string>} */
  const used = new Set();
  const body = template.replace(/\{\{([^}]+)\}\}/g, (_match, /** @type {string} */ name) => {
    const repeat = renderRepeat(name, scalars, used);
    if (repeat !== undefined) return repeat;
    const list = Object.hasOwn(lists, name) ? lists[name] : undefined;
    const scalar = Object.hasOwn(scalars, name) ? scalars[name] : undefined;
    const pattern = Object.hasOwn(patterns, name) ? patterns[name] : undefined;
    if (list === undefined && scalar === undefined && pattern === undefined) return renderField(name, fields);
    used.add(name);
    if (pattern !== undefined) return `'${pattern.replaceAll('\\', '\\\\')}'`;
    return list === undefined ? String(scalar) : renderList(list);
  });
  const unused = [...Object.keys(lists), ...Object.keys(scalars), ...Object.keys(patterns)].filter((name) => !used.has(name));
  if (unused.length > 0) throw new Error(`unused constant ${unused.join(', ')}`);
  return `${HEADER}\n${body}`;
}

/**
 * @param {{ templatePath: string, outputPath: string, check: boolean }} options
 * @returns {boolean} false when check mode finds a missing or differing file
 */
export function generate({ templatePath, outputPath, check }) {
  const output = render(readFileSync(templatePath, 'utf8'), ruleConstants());
  if (check) return existsSync(outputPath) && readFileSync(outputPath, 'utf8') === output;
  writeFileSync(outputPath, output);
  return true;
}

if (isMainModule(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const check = process.argv.includes('--check');
  if (!generate({ templatePath: join(root, 'firestore.rules.tmpl'), outputPath: join(root, 'firestore.rules'), check })) {
    console.error('firestore.rules is out of date. Run npm run rules:generate.');
    process.exit(1);
  }
}
