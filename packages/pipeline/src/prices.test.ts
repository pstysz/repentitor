import { expect, test } from 'vitest';
import { parsePrices, readPrices } from './prices.ts';

const header = ['| Parameter | Value | As of | Source | Decided in | Change by |', '|---|---|---|---|---|---|'];

const row = (name: string, value: string): string => `| ${name} | ${value} | 2026-11-18 | https://example.com | x | table edit |`;

const rows = {
  haiku: row(
    'Claude Haiku 9',
    '0.3 USD per million input tokens and 1.5 USD per million output tokens, for prompts up to 100,000 tokens. Longer prompts pay higher prices.',
  ),
  sonnet: row('Claude Sonnet 9', '3 USD per million input tokens and 15 USD per million output tokens'),
  opus: row('Claude Opus 9', '6 USD per million input tokens and 30 USD per million output tokens'),
  haikuCaching: row(
    'Claude Haiku 9, prompt caching',
    '0.375 USD per million tokens for a 5-minute cache write, 0.6 USD for a 1-hour cache write and 0.03 USD for a cache read, for prompts up to 100,000 tokens',
  ),
  sonnetCaching: row(
    'Claude Sonnet 9, prompt caching',
    '3.75 USD per million tokens for a 5-minute cache write, 6 USD for a 1-hour cache write and 0.30 USD for a cache read',
  ),
  opusCaching: row(
    'Claude Opus 9, prompt caching',
    '7.5 USD per million tokens for a 5-minute cache write, 12 USD for a 1-hour cache write and 0.6 USD for a cache read',
  ),
  batch: row('Claude Batch API', '50% of the input and output prices. The cache prices stack with the discount.'),
};

const markdown = (claudeRows: string[]): string =>
  [
    '# Parameters',
    '',
    '## Prices',
    '',
    ...header,
    row('Firestore stored data', '0.17 USD per GiB a month'),
    ...claudeRows,
    '',
    '## Vendor limits',
    '',
    ...header,
    row('Claude X', 'at most 5 requests'),
    '',
  ].join('\n');

const all = Object.values(rows);

test('parsePrices returns each model with its five prices', () => {
  const { models } = parsePrices(markdown(all));
  expect([...models.keys()]).toEqual(['Claude Haiku 9', 'Claude Sonnet 9', 'Claude Opus 9']);
  expect(models.get('Claude Haiku 9')).toEqual({
    input: 0.3,
    output: 1.5,
    cacheWrite5m: 0.375,
    cacheWrite1h: 0.6,
    cacheRead: 0.03,
    promptTokenLimit: 100000,
  });
  expect(models.get('Claude Sonnet 9')).toEqual({ input: 3, output: 15, cacheWrite5m: 3.75, cacheWrite1h: 6, cacheRead: 0.3 });
  expect(models.get('Claude Opus 9')).toEqual({ input: 6, output: 30, cacheWrite5m: 7.5, cacheWrite1h: 12, cacheRead: 0.6 });
});

test('parsePrices reads the prompt token limit', () => {
  const { models } = parsePrices(markdown(all));
  expect(models.get('Claude Haiku 9')?.promptTokenLimit).toBe(100000);
  expect(models.get('Claude Sonnet 9')?.promptTokenLimit).toBeUndefined();
});

test('parsePrices reads the batch factor', () => {
  expect(parsePrices(markdown(all)).batchFactor).toBe(0.5);
});

test('parsePrices throws on a Claude row it cannot read', () => {
  const reworded = row('Claude Sonnet 9', '3 USD per 1M input tokens and 15 USD per 1M output tokens');
  expect(() => parsePrices(markdown([...all.filter((r) => r !== rows.sonnet), reworded]))).toThrow('Claude Sonnet 9');
});

test('parsePrices throws when a model has no caching row', () => {
  expect(() => parsePrices(markdown(all.filter((r) => r !== rows.opusCaching)))).toThrow('Claude Opus 9');
});

test('parsePrices throws when a caching row has no base row', () => {
  expect(() => parsePrices(markdown(all.filter((r) => r !== rows.haiku)))).toThrow('Claude Haiku 9');
});

test('parsePrices throws on a malformed price number', () => {
  const malformed = row('Claude Sonnet 9', '1.2.3 USD per million input tokens and 15 USD per million output tokens');
  expect(() => parsePrices(markdown([...all.filter((r) => r !== rows.sonnet), malformed]))).toThrow('Claude Sonnet 9');
});

test('parsePrices throws when the two rows of a model disagree on the prompt limit', () => {
  const noLimit = row('Claude Haiku 9', '0.3 USD per million input tokens and 1.5 USD per million output tokens');
  expect(() => parsePrices(markdown([...all.filter((r) => r !== rows.haiku), noLimit]))).toThrow('Claude Haiku 9');
});

test('parsePrices throws when the markdown has no Prices section', () => {
  expect(() => parsePrices('# Parameters\n\n## Vendor limits\n')).toThrow('no Prices section');
});

test('parsePrices reads a Prices section that is the last section', () => {
  const last = ['# Parameters', '', '## Prices', '', ...header, ...all].join('\n');
  expect(parsePrices(last).models.size).toBe(3);
});

test('parsePrices throws on a Claude row with no value cell', () => {
  expect(() => parsePrices(markdown([...all, '| Claude Sonnet 8']))).toThrow('Claude Sonnet 8');
});

test('parsePrices throws when the batch row is missing', () => {
  expect(() => parsePrices(markdown(all.filter((r) => r !== rows.batch)))).toThrow('Claude Batch API');
});

test('readPrices returns every Claude row of docs/parameters.md', () => {
  const { models, batchFactor } = readPrices();
  expect(models.size).toBe(3);
  for (const prices of models.values()) {
    for (const value of [prices.input, prices.output, prices.cacheWrite5m, prices.cacheWrite1h, prices.cacheRead]) {
      expect(value).toBeGreaterThan(0);
    }
  }
  expect(batchFactor).toBeGreaterThan(0);
  expect(batchFactor).toBeLessThanOrEqual(1);
});
