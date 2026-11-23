import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HEADER = '// Generated from DESIGN.md by `npm run tokens:generate`. Do not edit.';

/** @typedef {{ [key: string]: string | number | Tree }} Tree */

/**
 * @param {string} raw
 * @returns {string | number}
 */
function parseScalar(raw) {
  const quoted = /^"(.*)"$/.exec(raw);
  if (quoted?.[1] !== undefined) return quoted[1];
  return /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
}

/**
 * @param {string} markdown
 * @returns {Tree}
 */
export function parseFrontmatter(markdown) {
  const lines = markdown.split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end === -1) throw new Error('no frontmatter block');
  /** @type {Tree} */
  const root = {};
  /** @type {Tree[]} */
  const stack = [root];
  for (const line of lines.slice(1, end)) {
    if (line.trim() === '') continue;
    const [, indent = '', key = '', value = ''] = /^( *)([^:]+):\s*(.*)$/.exec(line) ?? [];
    if (key === '') throw new Error(`cannot parse line: ${line}`);
    const depth = indent.length / 2;
    stack.length = depth + 1;
    const parent = /** @type {Tree} */ (stack[depth]);
    if (value === '') {
      /** @type {Tree} */
      const child = {};
      parent[key] = child;
      stack.push(child);
    } else {
      parent[key] = parseScalar(value);
    }
  }
  return root;
}

/**
 * @param {Tree} colors
 * @returns {{ light: Tree, dark: Tree }}
 */
function pairColors(colors) {
  /** @type {Tree} */
  const light = {};
  /** @type {Tree} */
  const dark = {};
  for (const [key, value] of Object.entries(colors)) {
    if (key.endsWith('-dark')) dark[key.slice(0, -'-dark'.length)] = value;
    else light[key] = value;
  }
  for (const name of new Set([...Object.keys(light), ...Object.keys(dark)])) {
    if (!(Object.hasOwn(light, name) && Object.hasOwn(dark, name))) throw new Error(`${name}: needs both a light and a dark colour`);
  }
  return { light, dark };
}

/**
 * @param {string | number | Tree} value
 * @param {number} depth
 * @returns {string}
 */
function renderValue(value, depth) {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
  const pad = '  '.repeat(depth + 1);
  const entries = Object.entries(value).map(([key, child]) => {
    const name = /^[A-Za-z_$][\w$]*$/.test(key) ? key : `'${key}'`;
    return `${pad}${name}: ${renderValue(child, depth + 1)},\n`;
  });
  return `{\n${entries.join('')}${'  '.repeat(depth)}}`;
}

/**
 * @param {string} markdown
 * @returns {Tree}
 */
export function parseLayout(markdown) {
  const section = /^## Layout\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(markdown)?.[1] ?? '';
  const rows = section.split('\n').filter((line) => line.startsWith('|'));
  if (rows.length === 0) throw new Error('DESIGN.md has no Layout table');
  /** @type {Tree} */
  const layout = {};
  for (const row of rows) {
    const [name = '', value = ''] = row
      .split('|')
      .slice(1)
      .map((cell) => cell.trim());
    const token = /^`([^`]+)`$/.exec(name)?.[1];
    if (token === undefined) continue;
    const px = /^(\d+) px$/.exec(value)?.[1];
    if (px === undefined) throw new Error(`cannot parse layout row: ${row}`);
    layout[token] = `${px}px`;
  }
  return layout;
}

/**
 * @param {Tree} frontmatter
 * @param {Tree} layout
 * @returns {string}
 */
export function renderTokens(frontmatter, layout = {}) {
  const { colors = {}, typography = {}, rounded = {}, spacing = {} } = /** @type {Record<string, Tree>} */ (frontmatter);
  const tokens = { colors: pairColors(colors), typography, rounded, spacing, layout };
  return `${HEADER}\nexport const tokens = ${renderValue(tokens, 0)} as const;\n`;
}

/**
 * @param {{ designPath: string, outputPath: string, check: boolean }} options
 * @returns {boolean} false when check mode finds a missing or differing file
 */
export function generate({ designPath, outputPath, check }) {
  const design = readFileSync(designPath, 'utf8');
  const output = renderTokens(parseFrontmatter(design), parseLayout(design));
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
  if (!generate({ designPath: join(root, 'DESIGN.md'), outputPath: join(root, 'app/src/theme/tokens.generated.ts'), check })) {
    console.error('app/src/theme/tokens.generated.ts is out of date. Run npm run tokens:generate.');
    process.exit(1);
  }
}
