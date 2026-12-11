import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const USAGE = 'usage: node tools/alerts/apply.ts --project <id> --channel <id> --host <domain>';

interface Deps {
  gcloud(args: string[]): Promise<string>;
  log(line: string): void;
}

interface UptimeCheck {
  displayName: string;
  protocol: string;
  path: string;
  periodMinutes: number;
  regions: string[];
  validateSsl: boolean;
}

interface ListedCheck {
  name: string;
  displayName: string;
  monitoredResource?: { labels?: { host?: string } };
}

interface AlertFile {
  path: string;
  key: string;
}

const filesOf = (folder: string, keyField: 'name' | 'displayName'): AlertFile[] => {
  const dir = new URL(`./${folder}/`, import.meta.url);
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => {
      const url = new URL(file, dir);
      return { path: fileURLToPath(url), key: JSON.parse(readFileSync(url, 'utf8'))[keyField] };
    });
};

const listed = async <T extends { name: string; displayName?: string }>(deps: Deps, args: string[], common: string[]): Promise<T[]> =>
  JSON.parse(await deps.gcloud([...args, '--format=json', ...common]));

const uptimeCommand = (existing: string | undefined, check: UptimeCheck, host: string, project: string): string[] => {
  const settings = [`--path=${check.path}`, `--period=${check.periodMinutes}`];
  const regions = check.regions.join(',');
  const ssl = `--validate-ssl=${check.validateSsl}`;
  return existing === undefined
    ? [
        'monitoring',
        'uptime',
        'create',
        check.displayName,
        '--resource-type=uptime-url',
        `--resource-labels=host=${host},project_id=${project}`,
        `--protocol=${check.protocol}`,
        ...settings,
        `--regions=${regions}`,
        ssl,
      ]
    : ['monitoring', 'uptime', 'update', existing, ...settings, `--set-regions=${regions}`, ssl];
};

const policyCommand = (existing: string | undefined, path: string, channelName: string): string[] =>
  existing === undefined
    ? ['monitoring', 'policies', 'create', `--policy-from-file=${path}`, `--notification-channels=${channelName}`]
    : ['monitoring', 'policies', 'update', existing, `--policy-from-file=${path}`, `--set-notification-channels=${channelName}`];

const given = (value: unknown): value is string => typeof value === 'string' && value !== '';

const bareDomain = (value: string): boolean => /^[\w.-]+$/.test(value);

const uptimeRefusal = (checks: ListedCheck[], uptime: UptimeCheck, host: string): string | undefined => {
  if (checks.length > 1) return `refused: ${checks.length} uptime checks are named "${uptime.displayName}". Delete the extra ones and run again.`;
  if (checks[0] === undefined) return undefined;
  const watched = checks[0].monitoredResource?.labels?.host;
  if (watched === host) return undefined;
  return `refused: the uptime check "${uptime.displayName}" watches ${watched ?? 'no host'}. Delete it and run again.`;
};

const applyUptime = async (deps: Deps, existing: ListedCheck | undefined, uptime: UptimeCheck, host: string, project: string, common: string[]) => {
  await deps.gcloud([...uptimeCommand(existing?.name, uptime, host, project), ...common]);
  deps.log(`uptime ${uptime.displayName}: ${existing === undefined ? 'created' : 'updated'}`);
};

export async function main(argv: string[], deps: Deps): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    strict: false,
    options: { project: { type: 'string' }, channel: { type: 'string' }, host: { type: 'string' } },
  });
  const { project, channel, host } = values;
  if (!given(project) || !given(channel) || !given(host) || !bareDomain(host)) {
    deps.log(USAGE);
    return 2;
  }
  const channelName = channel.startsWith('projects/') ? channel : `projects/${project}/notificationChannels/${channel}`;
  const common = [`--project=${project}`, '--quiet'];
  const metrics = filesOf('metrics', 'name');
  const policies = filesOf('policies', 'displayName');
  const uptime: UptimeCheck = JSON.parse(readFileSync(new URL('./uptime.json', import.meta.url), 'utf8'));

  const existingMetrics = new Set((await listed(deps, ['logging', 'metrics', 'list'], common)).map((metric) => metric.name));
  const existingPolicies = await listed(deps, ['monitoring', 'policies', 'list'], common);
  const existingChecks = (await listed<ListedCheck>(deps, ['monitoring', 'uptime', 'list-configs'], common)).filter(
    (check) => check.displayName === uptime.displayName,
  );
  const refusal = uptimeRefusal(existingChecks, uptime, host);
  if (refusal !== undefined) {
    deps.log(refusal);
    return 1;
  }
  const existingCheck = existingChecks[0];
  const policyNames = new Map<string, string>();
  for (const { key } of policies) {
    const found = existingPolicies.filter((policy) => policy.displayName === key);
    if (found.length > 1) {
      deps.log(`refused: ${found.length} policies are named "${key}". Delete the extra ones and run again.`);
      return 1;
    }
    if (found[0] !== undefined) policyNames.set(key, found[0].name);
  }

  for (const { path, key } of metrics) {
    const verb = existingMetrics.has(key) ? 'update' : 'create';
    await deps.gcloud(['logging', 'metrics', verb, key, `--config-from-file=${path}`, ...common]);
    deps.log(`metric ${key}: ${verb}d`);
  }
  await applyUptime(deps, existingCheck, uptime, host, project, common);
  for (const { path, key } of policies) {
    const existing = policyNames.get(key);
    await deps.gcloud([...policyCommand(existing, path, channelName), ...common]);
    deps.log(`policy ${key}: ${existing === undefined ? 'created' : 'updated'}`);
  }
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = promisify(execFile);
  process.exitCode = await main(process.argv.slice(2), {
    gcloud: async (args) => (await run('gcloud', args)).stdout,
    log: console.log,
  });
}
