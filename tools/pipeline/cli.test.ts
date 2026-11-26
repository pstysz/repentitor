import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CostGuard } from '@repentitor/pipeline/guard';
import { reserveThen } from '@repentitor/pipeline/guard';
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

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pipeline-cli-'));
  dir = join(root, 'learner-a');
  docPath = join(root, 'doc.json');
  profilePath = join(root, 'profile.json');
  writeFileSync(docPath, JSON.stringify((seed('doc-flatten.json') as { doc: unknown }).doc));
  writeFileSync(profilePath, JSON.stringify(seed('profile.json')));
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
    const sent = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')) as { sent: string[] };
    expect(sent.sent).toHaveLength(1);
    expect(existsSync(join(dir, 'lessons', `${sent.sent[0]}.json`))).toBe(true);
    expect(existsSync(join(dir, 'source.json'))).toBe(true);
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
});
