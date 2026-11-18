import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ruleConstants } from '@repentitor/core/store/rules';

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
 * Checks a field reference such as `progress,words.updatedAt` against each named document and returns the field name.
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
 * Fills each `{{list}}` placeholder with its list and each `{{documents.field}}` placeholder with its field name.
 * @param {string} template
 * @param {RuleConstants} constants
 * @returns {string}
 */
export function render(template, { fields, lists }) {
  /** @type {Set<string>} */
  const used = new Set();
  const body = template.replace(/\{\{([^}]+)\}\}/g, (_match, /** @type {string} */ name) => {
    const list = Object.hasOwn(lists, name) ? lists[name] : undefined;
    if (list === undefined) return renderField(name, fields);
    used.add(name);
    return renderList(list);
  });
  const unused = Object.keys(lists).filter((name) => !used.has(name));
  if (unused.length > 0) throw new Error(`unused constant ${unused.join(', ')}`);
  return `${HEADER}\n${body}`;
}

/**
 * Writes the rules, or in check mode compares them with the file and writes nothing.
 * @param {{ templatePath: string, outputPath: string, check: boolean }} options
 * @returns {boolean} false when check mode finds a missing or differing file
 */
export function generate({ templatePath, outputPath, check }) {
  const output = render(readFileSync(templatePath, 'utf8'), ruleConstants());
  if (check) return existsSync(outputPath) && readFileSync(outputPath, 'utf8') === output;
  writeFileSync(outputPath, output);
  return true;
}

/** @returns {boolean} */
function isMainModule() {
  try {
    return realpathSync(/** @type {string} */ (process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const check = process.argv.includes('--check');
  if (!generate({ templatePath: join(root, 'firestore.rules.tmpl'), outputPath: join(root, 'firestore.rules'), check })) {
    console.error('firestore.rules is out of date. Run npm run rules:generate.');
    process.exit(1);
  }
}
