import { describe, expect, test } from 'vitest';
import { main } from './apply.ts';

const METRICS = ['model-call-failures', 'sync-failed-runs'];
const POLICIES = ['Function errors', 'Model call failures', 'Silent sync failure', 'Sync failures', 'Sync paused', 'Uptime check failed'];
const HOST = 'app.example.com';
const ARGS = ['--project', 'demo', '--channel', '42', '--host', HOST];
const CHANNEL = 'projects/demo/notificationChannels/42';

interface Existing {
  metrics?: { name: string }[];
  policies?: { name: string; displayName: string }[];
  uptime?: { name: string; displayName: string; monitoredResource: { labels: { host: string } } }[];
}

function setup(existing: Existing = {}) {
  const calls: string[][] = [];
  const lines: string[] = [];
  const deps = {
    gcloud: async (args: string[]): Promise<string> => {
      calls.push(args);
      if (args[0] === 'logging' && args[2] === 'list') return JSON.stringify(existing.metrics ?? []);
      if (args[0] === 'monitoring' && args[1] === 'uptime' && args[2] === 'list-configs') return JSON.stringify(existing.uptime ?? []);
      if (args[0] === 'monitoring' && args[2] === 'list') return JSON.stringify(existing.policies ?? []);
      return '';
    },
    log: (line: string) => lines.push(line),
  };
  const writes = () => calls.filter((args) => args[2] === 'create' || args[2] === 'update');
  return { calls, lines, deps, writes };
}

const uptimeListed = (displayName: string, id: string, host = HOST) => ({
  name: `projects/demo/uptimeCheckConfigs/${id}`,
  displayName,
  monitoredResource: { labels: { host } },
});

const policyListed = (displayName: string, id: string) => ({ name: `projects/demo/alertPolicies/${id}`, displayName });

describe('alerts apply', () => {
  test('missing flags print the usage and return 2', async () => {
    const { deps, calls, lines } = setup();
    expect(await main(['--project', 'demo', '--host', HOST], deps)).toBe(2);
    expect(await main(['--channel', '42', '--host', HOST], deps)).toBe(2);
    expect(await main(['--project', 'demo', '--channel', '42'], deps)).toBe(2);
    expect(calls).toEqual([]);
    expect(lines[0]).toContain('usage:');
  });

  test('empty lists create both metrics, the uptime check and then all six policies with the channel', async () => {
    const { deps, writes } = setup();
    expect(await main(ARGS, deps)).toBe(0);
    const made = writes();
    expect(made).toHaveLength(9);
    expect(made.slice(0, 2).map((args) => args.slice(0, 4))).toEqual(METRICS.map((name) => ['logging', 'metrics', 'create', name]));
    for (const args of made.slice(0, 2)) {
      expect(args).toContain('--project=demo');
      expect(args).toContain('--quiet');
      expect(args.some((arg) => arg.startsWith('--config-from-file=') && arg.endsWith('.json'))).toBe(true);
    }
    expect(made[2]).toEqual([
      'monitoring',
      'uptime',
      'create',
      'App home page',
      '--resource-type=uptime-url',
      `--resource-labels=host=${HOST},project_id=demo`,
      '--protocol=https',
      '--path=/',
      '--period=5',
      '--regions=europe,usa-virginia,usa-oregon',
      '--validate-ssl=true',
      '--project=demo',
      '--quiet',
    ]);
    for (const args of made.slice(3)) {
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
      uptime: [uptimeListed('App home page', 'home')],
    });
    expect(await main(ARGS, deps)).toBe(0);
    const made = writes();
    expect(made).toHaveLength(9);
    expect(made.slice(0, 2).map((args) => args.slice(0, 4))).toEqual(METRICS.map((name) => ['logging', 'metrics', 'update', name]));
    expect(made[2]).toEqual([
      'monitoring',
      'uptime',
      'update',
      'projects/demo/uptimeCheckConfigs/home',
      '--path=/',
      '--period=5',
      '--set-regions=europe,usa-virginia,usa-oregon',
      '--validate-ssl=true',
      '--project=demo',
      '--quiet',
    ]);
    const updates = made.slice(3);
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
    expect(await main(ARGS, deps)).toBe(1);
    expect(writes()).toEqual([]);
    expect(lines.join('\n')).toContain('Sync paused');
  });

  test('two uptime checks with the display name return 1 before any write', async () => {
    const { deps, writes, lines } = setup({ uptime: [uptimeListed('App home page', '1'), uptimeListed('App home page', '2')] });
    expect(await main(ARGS, deps)).toBe(1);
    expect(writes()).toEqual([]);
    expect(lines.join('\n')).toContain('App home page');
  });

  test('an uptime check with another host returns 1 before any write', async () => {
    const { deps, writes, lines } = setup({ uptime: [uptimeListed('App home page', '1', 'other.example.com')] });
    expect(await main(ARGS, deps)).toBe(1);
    expect(writes()).toEqual([]);
    expect(lines.join('\n')).toContain('other.example.com');
  });

  test.each([
    ['a group check', { resourceGroup: { groupId: 'g1' } }],
    ['a synthetic monitor', { syntheticMonitor: { name: 'fn' } }],
    ['a resource without a host label', { monitoredResource: { labels: {} } }],
  ])('%s with the display name returns 1 before any write', async (_, shape) => {
    const listed = { name: 'projects/demo/uptimeCheckConfigs/1', displayName: 'App home page', ...shape };
    const { deps, writes, lines } = setup({ uptime: [listed as never] });
    expect(await main(ARGS, deps)).toBe(1);
    expect(writes()).toEqual([]);
    expect(lines.join('\n')).toContain('refused:');
  });

  test.each(['https://app.example.com', 'app.example.com/', 'app.example.com:443', 'a.example.com,b.example.com', 'app example.com', 'a=b'])(
    'the host %j is refused before any gcloud call',
    async (host) => {
      const { deps, calls, lines } = setup();
      expect(await main(['--project', 'demo', '--channel', '42', '--host', host], deps)).not.toBe(0);
      expect(calls).toEqual([]);
      expect(lines.join('\n')).toContain('--host');
    },
  );

  test('an uptime check name that only contains the display name is not matched', async () => {
    const { deps, writes } = setup({ uptime: [uptimeListed('App home page old', '1', 'other.example.com')] });
    expect(await main(ARGS, deps)).toBe(0);
    expect(writes()[2]?.slice(0, 3)).toEqual(['monitoring', 'uptime', 'create']);
  });

  test('a full channel resource name passes unchanged', async () => {
    const { deps, writes } = setup();
    const full = 'projects/other/notificationChannels/7';
    expect(await main(['--project', 'demo', '--channel', full, '--host', HOST], deps)).toBe(0);
    const policies = writes().slice(3);
    expect(policies.length).toBe(6);
    for (const args of policies) expect(args).toContain(`--notification-channels=${full}`);
  });

  test('a metric name that only contains a listed name is not matched', async () => {
    const { deps, writes } = setup({ metrics: [{ name: 'sync-failed-runs-old' }] });
    await main(ARGS, deps);
    expect(
      writes()
        .slice(0, 2)
        .every((args) => args[2] === 'create'),
    ).toBe(true);
  });
});
