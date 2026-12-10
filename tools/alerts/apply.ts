import { execFile } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const USAGE = 'usage: node tools/alerts/apply.ts --project <id> --channel <id>';

interface Deps {
  gcloud(args: string[]): Promise<string>;
  log(line: string): void;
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

const listed = async (deps: Deps, args: string[], common: string[]): Promise<{ name: string; displayName?: string }[]> =>
  JSON.parse(await deps.gcloud([...args, 'list', '--format=json', ...common]));

const policyCommand = (existing: string | undefined, path: string, channelName: string): string[] =>
  existing === undefined
    ? ['monitoring', 'policies', 'create', `--policy-from-file=${path}`, `--notification-channels=${channelName}`]
    : ['monitoring', 'policies', 'update', existing, `--policy-from-file=${path}`, `--set-notification-channels=${channelName}`];

export async function main(argv: string[], deps: Deps): Promise<number> {
  const { values } = parseArgs({ args: argv, strict: false, options: { project: { type: 'string' }, channel: { type: 'string' } } });
  const { project, channel } = values;
  if (typeof project !== 'string' || project === '' || typeof channel !== 'string' || channel === '') {
    deps.log(USAGE);
    return 2;
  }
  const channelName = channel.startsWith('projects/') ? channel : `projects/${project}/notificationChannels/${channel}`;
  const common = [`--project=${project}`, '--quiet'];
  const metrics = filesOf('metrics', 'name');
  const policies = filesOf('policies', 'displayName');

  const existingMetrics = new Set((await listed(deps, ['logging', 'metrics'], common)).map((metric) => metric.name));
  const existingPolicies = await listed(deps, ['monitoring', 'policies'], common);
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
