import { readFileSync } from 'node:fs';

export type ModelPrices = {
  input: number;
  output: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
  promptTokenLimit?: number;
};

export type Prices = { models: Map<string, ModelPrices>; batchFactor: number };

const basePattern = /^(\d+(?:\.\d+)?) USD per million input tokens and (\d+(?:\.\d+)?) USD per million output tokens/;
const cachingPattern =
  /^(\d+(?:\.\d+)?) USD per million tokens for a 5-minute cache write, (\d+(?:\.\d+)?) USD for a 1-hour cache write and (\d+(?:\.\d+)?) USD for a cache read/;
const batchPattern = /^(\d+)% of the input and output prices/;
const limitPattern = /for prompts up to ([\d,]+) tokens/;
const cachingSuffix = ', prompt caching';
const batchName = 'Claude Batch API';

type Base = { input: number; output: number; limit: number | undefined };
type Caching = { cacheWrite5m: number; cacheWrite1h: number; cacheRead: number; limit: number | undefined };

const pricesSection = (markdown: string): string => {
  const start = markdown.indexOf('\n## Prices\n');
  if (start === -1) throw new Error('docs/parameters.md has no Prices section');
  const end = markdown.indexOf('\n## ', start + 1);
  return markdown.slice(start, end === -1 ? undefined : end);
};

const claudeRows = (section: string): [string, string][] =>
  section
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line): [string, string] => {
      const cells = line.split('|').map((cell) => cell.trim());
      return [cells[1] ?? '', cells[2] ?? ''];
    })
    .filter(([name]) => name.startsWith('Claude '));

const match = (name: string, value: string, pattern: RegExp): number[] => {
  const found = pattern.exec(value);
  if (found === null) throw new Error(`cannot read the price row "${name}"`);
  return found.slice(1).map(Number);
};

const limit = (value: string): number | undefined => {
  const found = limitPattern.exec(value);
  return found?.[1] === undefined ? undefined : Number(found[1].replaceAll(',', ''));
};

const model = (name: string, base: Base, caching: Caching | undefined): ModelPrices => {
  if (caching === undefined) throw new Error(`the model "${name}" has no prompt caching row`);
  if (base.limit !== caching.limit) throw new Error(`the two rows of "${name}" disagree on the prompt token limit`);
  const prices: ModelPrices = {
    input: base.input,
    output: base.output,
    cacheWrite5m: caching.cacheWrite5m,
    cacheWrite1h: caching.cacheWrite1h,
    cacheRead: caching.cacheRead,
  };
  return base.limit === undefined ? prices : { ...prices, promptTokenLimit: base.limit };
};

export function parsePrices(markdown: string): Prices {
  const bases = new Map<string, Base>();
  const cachings = new Map<string, Caching>();
  let batchFactor: number | undefined;
  for (const [name, value] of claudeRows(pricesSection(markdown))) {
    if (name === batchName) {
      const [percent = 0] = match(name, value, batchPattern);
      batchFactor = percent / 100;
    } else if (name.endsWith(cachingSuffix)) {
      const [cacheWrite5m = 0, cacheWrite1h = 0, cacheRead = 0] = match(name, value, cachingPattern);
      cachings.set(name.slice(0, -cachingSuffix.length), { cacheWrite5m, cacheWrite1h, cacheRead, limit: limit(value) });
    } else {
      const [input = 0, output = 0] = match(name, value, basePattern);
      bases.set(name, { input, output, limit: limit(value) });
    }
  }
  if (batchFactor === undefined) throw new Error(`docs/parameters.md has no "${batchName}" row`);
  const orphan = [...cachings.keys()].find((name) => !bases.has(name));
  if (orphan !== undefined) throw new Error(`the model "${orphan}" has a prompt caching row but no base row`);
  const models = new Map([...bases].map(([name, base]) => [name, model(name, base, cachings.get(name))]));
  return { models, batchFactor };
}

export function readPrices(): Prices {
  return parsePrices(readFileSync(new URL('../../../docs/parameters.md', import.meta.url), 'utf8'));
}
