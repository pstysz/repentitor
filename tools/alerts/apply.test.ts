import { describe, expect, test } from 'vitest';
import { main } from './apply.ts';

const METRICS = ['model-call-failures', 'sync-failed-runs'];
const POLICIES = ['Function errors', 'Model call failures', 'Silent sync failure', 'Sync failures', 'Sync paused'];
const CHANNEL = 'projects/demo/notificationChannels/42';

interface Existing {
  metrics?: { name: string }[];
  policies?: { name: string; displayName: string }[];
}

function setup(existing: Existing = {}) {
  const calls: string[][] = [];
  const lines: string[] = [];
  const deps = {
    gcloud: async (args: string[]): Promise<string> => {
      calls.push(args);
      if (args[0] === 'logging' && args[2] === 'list') return JSON.stringify(existing.metrics ?? []);
      if (args[0] === 'monitoring' && args[2] === 'list') return JSON.stringify(existing.policies ?? []);
      return '';
    },
    log: (line: string) => lines.push(line),
  };
  const writes = () => calls.filter((args) => args[2] === 'create' || args[2] === 'update');
  return { calls, lines, deps, writes };
}

const policyListed = (displayName: string, id: string) => ({ name: `projects/demo/alertPolicies/${id}`, displayName });

describe('alerts apply', () => {
  test('missing flags print the usage and return 2', async () => {
    const { deps, calls, lines } = setup();
    expect(await main(['--project', 'demo'], deps)).toBe(2);
    expect(await main(['--channel', '42'], deps)).toBe(2);
    expect(calls).toEqual([]);
    expect(lines[0]).toContain('usage:');
  });

  test('empty lists create both metrics and then all five policies with the channel', async () => {
    const { deps, writes } = setup();
    expect(await main(['--project', 'demo', '--channel', '42'], deps)).toBe(0);
    const made = writes();
    expect(made).toHaveLength(7);
    expect(made.slice(0, 2).map((args) => args.slice(0, 4))).toEqual(METRICS.map((name) => ['logging', 'metrics', 'create', name]));
    for (const args of made.slice(0, 2)) {
      expect(args).toContain('--project=demo');
      expect(args).toContain('--quiet');
      expect(args.some((arg) => arg.startsWith('--config-from-file=') && arg.endsWith('.json'))).toBe(true);
    }
    for (const args of made.slice(2)) {
      expect(args.slice(0, 3)).toEqual(['monitoring', 'policies', 'create']);
      expect(args).toContain(`--notification-channels=${CHANNEL}`);
      expect(args).toContain('--project=demo');
      expect(args).toContain('--quiet');
      expect(args.some((arg) => arg.startsWith('--policy-from-file=') && arg.endsWith('.json'))).toBe(true);
    }
  });

  test('listed metrics and policies are updated with the channel', async () => {
    const { deps, writes } = setup({
      metrics: METRICS.map((name) => ({ name })),
      policies: POLICIES.map((displayName, index) => policyListed(displayName, String(index))),
    });
    expect(await main(['--project', 'demo', '--channel', '42'], deps)).toBe(0);
    const made = writes();
    expect(made).toHaveLength(7);
    expect(made.slice(0, 2).map((args) => args.slice(0, 4))).toEqual(METRICS.map((name) => ['logging', 'metrics', 'update', name]));
    const updates = made.slice(2);
    expect(updates.map((args) => args[3]).sort()).toEqual(POLICIES.map((_, index) => `projects/demo/alertPolicies/${index}`).sort());
    for (const args of updates) {
      expect(args.slice(0, 3)).toEqual(['monitoring', 'policies', 'update']);
      expect(args).toContain(`--set-notification-channels=${CHANNEL}`);
    }
  });

  test('a duplicate display name returns 1 before any write', async () => {
    const { deps, writes, lines } = setup({
      policies: [policyListed('Sync paused', '1'), policyListed('Sync paused', '2')],
    });
    expect(await main(['--project', 'demo', '--channel', '42'], deps)).toBe(1);
    expect(writes()).toEqual([]);
    expect(lines.join('\n')).toContain('Sync paused');
  });

  test('a full channel resource name passes unchanged', async () => {
    const { deps, writes } = setup();
    const full = 'projects/other/notificationChannels/7';
    expect(await main(['--project', 'demo', '--channel', full], deps)).toBe(0);
    const policies = writes().slice(2);
    expect(policies.length).toBe(5);
    for (const args of policies) expect(args).toContain(`--notification-channels=${full}`);
  });

  test('a metric name that only contains a listed name is not matched', async () => {
    const { deps, writes } = setup({ metrics: [{ name: 'sync-failed-runs-old' }] });
    await main(['--project', 'demo', '--channel', '42'], deps);
    expect(
      writes()
        .slice(0, 2)
        .every((args) => args[2] === 'create'),
    ).toBe(true);
  });
});
