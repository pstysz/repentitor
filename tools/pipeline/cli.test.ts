import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MessagesApi } from '@repentitor/pipeline/client';
import { maxCost } from '@repentitor/pipeline/cost';
import type { Recording } from '@repentitor/pipeline/golden';
import type { CostGuard } from '@repentitor/pipeline/guard';
import { reserveThen } from '@repentitor/pipeline/guard';
import { readLedger } from '@repentitor/pipeline/ledger';
import { readPipelineSettings } from '@repentitor/pipeline/models';
import { readPrices } from '@repentitor/pipeline/prices';
import { loadPrompt } from '@repentitor/pipeline/request';
import type { RunRequest, SendPort, SendResult } from '@repentitor/pipeline/run';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from './cli.ts';

const seed = (name: string): unknown => JSON.parse(readFileSync(new URL(`../../seed/${name}`, import.meta.url), 'utf8'));

const now = () => new Date('2026-11-24T23:30:00Z');

let root: string;
let dir: string;
let docPath: string;
let profilePath: string;
let lines: string[];
let keyPath: string;
let golden: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pipeline-cli-'));
  dir = join(root, 'learner-a');
  docPath = join(root, 'doc.json');
  profilePath = join(root, 'profile.json');
  writeFileSync(docPath, JSON.stringify((seed('doc-flatten.json') as { doc: unknown }).doc));
  writeFileSync(profilePath, JSON.stringify(seed('profile.json')));
  keyPath = join(root, 'test-key');
  golden = join(root, 'golden');
  writeFileSync(keyPath, 'test-key\n');
  lines = [];
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const log = (line: string) => {
  lines.push(line);
};

const args = (ceiling = '1') => ['run', '--doc', docPath, '--dir', dir, '--profile', profilePath, '--ceiling', ceiling];

const lessonOutcomes = (requests: readonly RunRequest[]): SendResult => ({
  ok: true,
  outcomes: requests.map(({ id }) => ({ id, outcome: { kind: 'lesson', lesson: seed('L01.json') as never, cleaned: false } })),
});

describe('pipeline cli', () => {
  it('a refused reservation prints the remaining budget and exits 2', async () => {
    const sendPath =
      (guard: CostGuard): SendPort =>
      async ({ learner, budget, requests }) => {
        const entries = requests.map(({ id, call }) => ({ id, model: call.model, batch: true, maxCost: 1 }));
        const reserved = await reserveThen(guard, { learner, budget, entries }, async () => lessonOutcomes(requests));
        return reserved.ok ? reserved.value : { ...reserved, outcomes: [] };
      };
    expect(await main(args('0.0001'), { log, now, sendPath })).toBe(2);
    expect(lines.join('\n')).toContain('remaining budget: 0.0001 USD');
    expect(lines.at(-2)).toMatch(/^sent 0, written 0, /);
    expect(existsSync(join(dir, 'source.json'))).toBe(false);
    expect(existsSync(join(dir, 'ledger.json'))).toBe(false);
  });

  it('a refusal after a finished call writes its lesson and exits 2', async () => {
    const sendPath =
      (): SendPort =>
      async ({ requests }) => {
        const finished = lessonOutcomes(requests.slice(0, 1));
        return { ok: false, remaining: 0.5, outcomes: finished.outcomes };
      };
    expect(await main(args(), { log, now, sendPath })).toBe(2);
    expect(lines.join('\n')).toContain('remaining budget: 0.5000 USD');
    expect(lines.at(-2)).toMatch(/^sent 1, written 1, /);
    expect(lines.at(-1)).toContain('remaining budget: 0.5000 USD');
    const sent = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')) as { sent: string[] };
    expect(sent.sent).toHaveLength(1);
    expect(existsSync(join(dir, 'lessons', `${sent.sent[0]}.json`))).toBe(true);
    expect(existsSync(join(dir, 'source.json'))).toBe(true);
  });

  it('an error after a finished call writes its lesson, prints the error and exits 1', async () => {
    const sendPath =
      (): SendPort =>
      async ({ requests }) => ({ ok: false, error: new Error('store down'), outcomes: lessonOutcomes(requests.slice(0, 1)).outcomes });
    expect(await main(args(), { log, now, sendPath })).toBe(1);
    expect(lines.join('\n')).toContain('store down');
    expect(lines.at(-2)).toMatch(/^sent 1, written 1, /);
    expect(lines.at(-1)).toContain('store down');
    const sent = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')) as { sent: string[] };
    expect(sent.sent).toHaveLength(1);
    expect(existsSync(join(dir, 'lessons', `${sent.sent[0]}.json`))).toBe(true);
    expect(existsSync(join(dir, 'source.json'))).toBe(true);
  });

  it('an error before any finished call writes nothing and exits 1', async () => {
    const sendPath = (): SendPort => async () => ({ ok: false, error: new Error('store down'), outcomes: [] });
    expect(await main(args(), { log, now, sendPath })).toBe(1);
    expect(lines.join('\n')).toContain('store down');
    expect(lines.at(-2)).toMatch(/^sent 0, written 0, /);
    expect(existsSync(join(dir, 'source.json'))).toBe(false);
  });

  it("a second run on a locked folder exits 1 and keeps the first run's lock", async () => {
    const lock = join(dir, 'ledger.lock');
    const inner: string[] = [];
    let innerCode = -1;
    let lockedInside = false;
    const sendPath =
      (): SendPort =>
      async ({ requests }) => {
        innerCode = await main(args(), { log: (line) => inner.push(line), now });
        lockedInside = existsSync(lock);
        return lessonOutcomes(requests);
      };
    expect(await main(args(), { log, now, sendPath })).toBe(0);
    expect(innerCode).toBe(1);
    expect(inner.join('\n')).toContain(lock);
    expect(lockedInside).toBe(true);
    expect(existsSync(lock)).toBe(false);
  });

  it('the lock is removed after exit 2', async () => {
    const sendPath =
      (): SendPort =>
      async ({ requests }) => ({ ok: false, remaining: 0.5, outcomes: lessonOutcomes(requests.slice(0, 1)).outcomes });
    expect(await main(args(), { log, now, sendPath })).toBe(2);
    expect(existsSync(join(dir, 'ledger.lock'))).toBe(false);
  });

  it('the lock is removed after a throw inside the run', async () => {
    const missingProfile = join(root, 'missing.json');
    expect(await main(['run', '--doc', docPath, '--dir', dir, '--profile', missingProfile, '--ceiling', '1'], { log, now })).toBe(1);
    expect(existsSync(join(dir, 'ledger.lock'))).toBe(false);
  });

  it('a leftover lock stops the run with its path', async () => {
    const lock = join(dir, 'ledger.lock');
    mkdirSync(dir, { recursive: true });
    writeFileSync(lock, '');
    expect(await main(args(), { log, now })).toBe(1);
    expect(lines.join('\n')).toContain(lock);
    expect(lines.join('\n')).toContain('when no run is active');
    expect(existsSync(lock)).toBe(true);
    expect(existsSync(join(dir, 'source.json'))).toBe(false);
  });

  it('an unchanged source sends nothing', async () => {
    const stub = vi.fn<SendPort>(async ({ requests }) => lessonOutcomes(requests));
    const sendPath = () => stub;
    expect(await main(args(), { log, now, sendPath })).toBe(0);
    expect(stub).toHaveBeenCalledTimes(1);
    expect(stub.mock.calls[0]?.[0].learner).toBe('learner-a');
    expect(JSON.stringify(stub.mock.calls[0]?.[0].requests[0]?.call.messages)).toContain('Today: 2026-11-25');
    expect(existsSync(join(dir, 'source.json'))).toBe(true);
    expect(existsSync(join(dir, 'report.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'lessons', 'L01.json'), 'utf8'))).toMatchObject({ lesson: { id: 'L01' } });
    expect(readdirSync(dir, { recursive: true }).filter((name) => String(name).endsWith('.tmp'))).toEqual([]);
    expect(await main(args(), { log, now, sendPath })).toBe(0);
    expect(stub).toHaveBeenCalledTimes(1);
  });

  it('without a request path a run with sections exits 1', async () => {
    expect(await main(args(), { log, now })).toBe(1);
    expect(lines.join('\n')).toContain('no request path is available. Sections to send: ');
    expect(existsSync(join(dir, 'source.json'))).toBe(false);
  });

  it('missing flags print the usage and exit 1', async () => {
    expect(await main(['run', '--doc', docPath], { log, now })).toBe(1);
    expect(lines.join('\n')).toContain('usage: node tools/pipeline/cli.ts run');
  });

  describe('record', () => {
    const recordArgs = (ceiling = '10', ...extra: string[]) => ['record', '--key', keyPath, '--dir', dir, '--ceiling', ceiling, ...extra];

    const message = (): Recording['message'] =>
      ({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text: JSON.stringify(seed('L01.json')) }],
        stop_reason: 'end_turn',
        stop_details: null,
        usage: { cache_creation_input_tokens: 0, cache_read_input_tokens: 0, input_tokens: 1000, output_tokens: 500 },
      }) as unknown as Recording['message'];

    const breakLedger = () => {
      const ledger = join(dir, 'ledger.json');
      rmSync(ledger, { force: true });
      mkdirSync(ledger);
    };

    const stubMessages = (failing: number[] = [], hook: (point: 'count' | 'final', index: number) => void = () => undefined) => {
      let calls = 0;
      let counts = 0;
      return () =>
        ({
          countTokens: async () => {
            hook('count', counts++);
            return { input_tokens: 1000 };
          },
          stream: () => {
            const index = calls++;
            const listeners: ((finished: Recording['message']) => void)[] = [];
            return {
              on: (event: string, listener: (finished: Recording['message']) => void) => {
                if (event === 'finalMessage') listeners.push(listener);
              },
              currentMessage: undefined,
              finalMessage: async () => {
                hook('final', index);
                if (failing.includes(index)) throw new Error('x');
                const finished = message();
                for (const listener of listeners) listener(finished);
                return finished;
              },
            };
          },
        }) as unknown as MessagesApi;
    };

    const files = (suffix: string): string[] =>
      readdirSync(golden, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith(suffix) && (suffix === '.expected.json' || !file.endsWith('.expected.json')))
        .sort();

    it('record on a locked folder exits 1 before any model call', async () => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'ledger.lock'), '');
      expect(await main(recordArgs(), { log, now, messages: stubMessages(), golden })).toBe(1);
      expect(existsSync(golden)).toBe(false);
    });

    it('record writes a recording and an expected file per allowlisted model and section', async () => {
      expect(await main(recordArgs(), { log, now, messages: stubMessages(), golden })).toBe(0);
      expect(files('.json')).toHaveLength(9);
      expect(files('.expected.json')).toHaveLength(9);
      const version = loadPrompt(readFileSync(new URL('../../packages/pipeline/prompts/lesson.md', import.meta.url), 'utf8')).version;
      const [first] = files('.json');
      expect(JSON.parse(readFileSync(join(golden, first ?? ''), 'utf8'))).toMatchObject({ promptVersion: version, source: expect.any(String) });
      expect(readLedger(join(dir, 'ledger.json'))).toHaveLength(9);
      expect(lines.join('\n')).toContain('recorded 9, missing 0');
    });

    it('record with --source doc-private records only its section', async () => {
      expect(await main(recordArgs('10', '--source', 'doc-private'), { log, now, messages: stubMessages(), golden })).toBe(0);
      expect(files('.json')).toStrictEqual(
        readPipelineSettings()
          .allowlist.map((model) => `${model}/doc-private-L01.json`)
          .sort(),
      );
    });

    it('record writes no file for an api failure and goes on', async () => {
      expect(await main(recordArgs(), { log, now, messages: stubMessages([4]), golden })).toBe(0);
      expect(files('.json')).toHaveLength(8);
      expect(lines.join('\n')).toContain('no recording for');
      expect(lines.join('\n')).toContain('recorded 8, missing 1');
    });

    it('record stops on a refused reservation and keeps finished recordings', async () => {
      const prices = readPrices().models.get('Claude Haiku 5.5');
      if (prices === undefined) throw new Error('no Haiku prices');
      const ceiling = String(maxCost(prices, 1000, readPipelineSettings().maxTokens) * 1.1);
      expect(await main(recordArgs(ceiling), { log, now, messages: stubMessages(), golden })).toBe(2);
      expect(lines.join('\n')).toMatch(/remaining budget: \d+\.\d{4} USD/);
      expect(files('.json').length).toBeGreaterThanOrEqual(1);
    });

    it('record stops on a reserve error, keeps finished recordings and exits 1', async () => {
      const hook = (point: string, index: number) => {
        if (point === 'count' && index === 2) breakLedger();
      };
      expect(await main(recordArgs(), { log, now, messages: stubMessages([], hook), golden })).toBe(1);
      expect(files('.json')).toHaveLength(2);
      expect(lines.join('\n')).toContain('EISDIR');
    });

    it('record keeps the recording of a call whose settle fails and exits 1', async () => {
      const hook = (point: string, index: number) => {
        if (point === 'final' && index === 2) breakLedger();
      };
      expect(await main(recordArgs(), { log, now, messages: stubMessages([], hook), golden })).toBe(1);
      expect(files('.json')).toHaveLength(3);
      expect(files('.expected.json')).toHaveLength(3);
      expect(lines.join('\n')).toContain('EISDIR');
    });

    it('record into the same dir twice keeps both sets of ledger entries', async () => {
      const later = () => new Date('2026-11-24T23:30:01Z');
      expect(await main(recordArgs(), { log, now, messages: stubMessages(), golden })).toBe(0);
      expect(await main(recordArgs(), { log, now: later, messages: stubMessages(), golden })).toBe(0);
      expect(readLedger(join(dir, 'ledger.json'))).toHaveLength(18);
    });

    it('record with --source doc-private and --model claude-sonnet-5-5 records one file', async () => {
      const args = recordArgs('10', '--source', 'doc-private', '--model', 'claude-sonnet-5-5');
      expect(await main(args, { log, now, messages: stubMessages(), golden })).toBe(0);
      expect(files('.json')).toStrictEqual(['claude-sonnet-5-5/doc-private-L01.json']);
      expect(readLedger(join(dir, 'ledger.json'))).toHaveLength(1);
    });

    it('record rejects a model outside the allowlist', async () => {
      const stream = vi.fn();
      const messages = () => ({ countTokens: vi.fn(), stream }) as unknown as MessagesApi;
      expect(await main(recordArgs('10', '--model', 'claude-other'), { log, now, messages, golden })).toBe(1);
      expect(lines.join('\n')).toContain(`--model must be one of ${readPipelineSettings().allowlist.join(', ')}`);
      expect(stream).not.toHaveBeenCalled();
    });

    it('record rejects an unknown source', async () => {
      expect(await main(recordArgs('10', '--source', 'other'), { log, now, messages: stubMessages(), golden })).toBe(1);
      expect(lines.join('\n')).toContain('--source must be one of doc-flatten, doc-private');
    });

    it('record without --key prints the usage', async () => {
      expect(await main(['record', '--dir', dir, '--ceiling', '10'], { log, now, golden })).toBe(1);
      expect(lines.join('\n')).toContain('record --key');
    });
  });
});
