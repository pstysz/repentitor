import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { FUNCTIONS_REGION, TASK_QUEUE_REGION } from '@repentitor/core/platform/client-error';
import { applicationDefault } from 'firebase-admin/app';

const USAGE = 'usage: node tools/check-grants.ts --project <id>';

const RUNTIME = 'functions-runtime';
const DOC_SYNC = 'doc-sync';
const CUSTOM_ROLES = [
  { name: 'runtimeAuthUsers', permissions: ['firebaseauth.users.get', 'firebaseauth.users.update', 'firebaseauth.users.delete'] },
  { name: 'runtimeSchedulerJobs', permissions: ['cloudscheduler.jobs.get', 'cloudscheduler.jobs.pause', 'cloudscheduler.jobs.enable'] },
];
const AUTH_SETTING = 'client.permissions.disabledUserDeletion';
const TASK_FUNCTIONS = [
  { name: 'deletionPass', accounts: [RUNTIME] },
  { name: 'syncSource', accounts: [RUNTIME, DOC_SYNC] },
];
const DELETION_TRIGGER = 'deletionSafetyNet';

interface Deps {
  gcloud(args: string[]): Promise<string>;
  get(url: string): Promise<string>;
  log(line: string): void;
  error(line: string): void;
}

interface Answer {
  bindings?: { role: string; members?: string[]; condition?: unknown }[];
  includedPermissions?: string[];
  deleted?: boolean;
  stage?: string;
  client?: { permissions?: { disabledUserDeletion?: unknown } };
}

interface Line {
  held: boolean;
  text: string;
}

interface Check {
  read: string[] | string;
  lines(answer: Answer): Line[];
}

const checksOf = (project: string): Check[] => {
  const email = (account: string) => `${account}@${project}.iam.gserviceaccount.com`;
  const trigger = DELETION_TRIGGER.toLowerCase();
  const bindings = (resource: string, read: string[], roles: string[], accounts: string[]): Check => ({
    read,
    lines: (policy) =>
      roles.flatMap((role) =>
        accounts.map((account) => ({
          held: (policy.bindings ?? []).some(
            (binding) =>
              binding.role === role && binding.condition === undefined && (binding.members ?? []).includes(`serviceAccount:${email(account)}`),
          ),
          text: `${resource} ${role} ${account}`,
        })),
      ),
  });
  return [
    bindings(
      'project',
      ['projects', 'get-iam-policy', project],
      CUSTOM_ROLES.map(({ name }) => `projects/${project}/roles/${name}`),
      [RUNTIME],
    ),
    ...CUSTOM_ROLES.map(
      ({ name, permissions }): Check => ({
        read: ['iam', 'roles', 'describe', name],
        lines: (role) =>
          permissions.map((permission) => ({
            held: role.deleted !== true && role.stage !== 'DISABLED' && (role.includedPermissions ?? []).includes(permission),
            text: `role/${name} ${permission}`,
          })),
      }),
    ),
    ...TASK_FUNCTIONS.flatMap(({ name, accounts }) => {
      const service = name.toLowerCase();
      return [
        bindings(
          `queue/${name}`,
          ['tasks', 'queues', 'get-iam-policy', name, `--location=${TASK_QUEUE_REGION}`],
          ['roles/cloudtasks.enqueuer'],
          accounts,
        ),
        bindings(
          `service/${service}`,
          ['run', 'services', 'get-iam-policy', service, `--region=${TASK_QUEUE_REGION}`],
          ['roles/run.invoker'],
          accounts,
        ),
      ];
    }),
    bindings(`service/${trigger}`, ['run', 'services', 'get-iam-policy', trigger, `--region=${FUNCTIONS_REGION}`], ['roles/run.invoker'], [RUNTIME]),
    ...[RUNTIME, DOC_SYNC].map((account) =>
      bindings(
        `serviceAccount/${account}`,
        ['iam', 'service-accounts', 'get-iam-policy', email(account)],
        ['roles/iam.serviceAccountUser'],
        [account],
      ),
    ),
    {
      read: `https://identitytoolkit.googleapis.com/admin/v2/projects/${project}/config`,
      lines: (config) => [{ held: config.client?.permissions?.disabledUserDeletion === true, text: `setting/auth ${AUTH_SETTING}` }],
    },
  ];
};

async function answerOf(read: string[] | string, deps: Deps): Promise<Answer> {
  try {
    return JSON.parse(await (typeof read === 'string' ? deps.get(read) : deps.gcloud(read)));
  } catch (cause) {
    const code = cause instanceof Error && 'code' in cause ? ` (${String(cause.code)})` : '';
    deps.error(`read failed${code}: ${typeof read === 'string' ? `GET ${read}` : `gcloud ${read.join(' ')}`}`);
    return {};
  }
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const { values } = parseArgs({ args: argv, strict: false, options: { project: { type: 'string' } } });
  const { project } = values;
  if (typeof project !== 'string' || project === '') {
    deps.log(USAGE);
    return 2;
  }
  let code = 0;
  for (const { read, lines } of checksOf(project)) {
    const answer = await answerOf(typeof read === 'string' ? read : [...read, `--project=${project}`, '--format=json'], deps);
    for (const { held, text } of lines(answer)) {
      if (!held) code = 1;
      deps.log(`${held ? 'ok' : 'missing'} ${text}`);
    }
  }
  return code;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = promisify(execFile);
  process.exitCode = await main(process.argv.slice(2), {
    gcloud: async (args) => (await run('gcloud', args)).stdout,
    get: async (url) => {
      const { access_token: token } = await applicationDefault().getAccessToken();
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw Object.assign(new Error('GET failed'), { code: response.status });
      return response.text();
    },
    log: console.log,
    error: console.error,
  });
}
