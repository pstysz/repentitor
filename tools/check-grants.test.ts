import { describe, expect, test } from 'vitest';
import { main } from './check-grants.ts';

const ARGS = ['--project', 'demo'];
const address = (account: string) => `${account}@demo.iam.gserviceaccount.com`;
const RT = `serviceAccount:${address('functions-runtime')}`;
const DS = `serviceAccount:${address('doc-sync')}`;
const AUTH_ROLE = 'projects/demo/roles/runtimeAuthUsers';
const PERMISSIONS = ['firebaseauth.users.get', 'firebaseauth.users.update', 'firebaseauth.users.delete'];
const JOBS_ROLE = 'projects/demo/roles/runtimeSchedulerJobs';
const JOBS_PERMISSIONS = ['cloudscheduler.jobs.get', 'cloudscheduler.jobs.pause', 'cloudscheduler.jobs.enable'];

const PROJECT = 'projects get-iam-policy demo';
const ROLE = 'iam roles describe runtimeAuthUsers';
const JOBS = 'iam roles describe runtimeSchedulerJobs';
const DELETION_QUEUE = 'tasks queues get-iam-policy deletionPass';
const DELETION_SERVICE = 'run services get-iam-policy deletionpass';
const SYNC_QUEUE = 'tasks queues get-iam-policy syncSource';
const SYNC_SERVICE = 'run services get-iam-policy syncsource';
const TRIGGER_SERVICE = 'run services get-iam-policy deletionsafetynet';
const RUNTIME_ACCOUNT = `iam service-accounts get-iam-policy ${address('functions-runtime')}`;
const DOC_SYNC_ACCOUNT = `iam service-accounts get-iam-policy ${address('doc-sync')}`;
const CONFIG = 'https://identitytoolkit.googleapis.com/admin/v2/projects/demo/config';
const SETTING = 'setting/auth client.permissions.disabledUserDeletion';

const EMPTY_POLICY = { etag: 'ACAB' };
const CONDITION = { title: 'until', expression: 'request.time < timestamp("2030-01-01T00:00:00Z")' };

const policy = (role: string, members: string[], condition?: { title: string; expression: string }) => ({
  bindings: [{ role, members, ...(condition === undefined ? {} : { condition }) }],
  etag: 'BwY=',
});

const held = (): Record<string, object> => ({
  [PROJECT]: {
    bindings: [
      { role: 'roles/datastore.user', members: [RT] },
      { role: AUTH_ROLE, members: [RT] },
      { role: JOBS_ROLE, members: [RT] },
    ],
    etag: 'BwY=',
  },
  [ROLE]: { name: AUTH_ROLE, includedPermissions: PERMISSIONS, stage: 'GA' },
  [JOBS]: { name: JOBS_ROLE, includedPermissions: JOBS_PERMISSIONS, stage: 'GA' },
  [DELETION_QUEUE]: policy('roles/cloudtasks.enqueuer', [RT]),
  [DELETION_SERVICE]: policy('roles/run.invoker', [RT]),
  [SYNC_QUEUE]: policy('roles/cloudtasks.enqueuer', [DS, RT]),
  [SYNC_SERVICE]: policy('roles/run.invoker', [DS, RT]),
  [TRIGGER_SERVICE]: policy('roles/run.invoker', [RT]),
  [RUNTIME_ACCOUNT]: policy('roles/iam.serviceAccountUser', [RT]),
  [DOC_SYNC_ACCOUNT]: policy('roles/iam.serviceAccountUser', [DS]),
  [CONFIG]: { client: { permissions: { disabledUserDeletion: true } } },
});

const OK_LINES = [
  `ok project ${AUTH_ROLE} functions-runtime`,
  `ok project ${JOBS_ROLE} functions-runtime`,
  'ok role/runtimeAuthUsers firebaseauth.users.get',
  'ok role/runtimeAuthUsers firebaseauth.users.update',
  'ok role/runtimeAuthUsers firebaseauth.users.delete',
  'ok role/runtimeSchedulerJobs cloudscheduler.jobs.get',
  'ok role/runtimeSchedulerJobs cloudscheduler.jobs.pause',
  'ok role/runtimeSchedulerJobs cloudscheduler.jobs.enable',
  'ok queue/deletionPass roles/cloudtasks.enqueuer functions-runtime',
  'ok service/deletionpass roles/run.invoker functions-runtime',
  'ok queue/syncSource roles/cloudtasks.enqueuer functions-runtime',
  'ok queue/syncSource roles/cloudtasks.enqueuer doc-sync',
  'ok service/syncsource roles/run.invoker functions-runtime',
  'ok service/syncsource roles/run.invoker doc-sync',
  'ok service/deletionsafetynet roles/run.invoker functions-runtime',
  'ok serviceAccount/functions-runtime roles/iam.serviceAccountUser functions-runtime',
  'ok serviceAccount/doc-sync roles/iam.serviceAccountUser doc-sync',
  `ok ${SETTING}`,
];

function setup(changed: Record<string, object> = {}) {
  const answers = { ...held(), ...changed };
  const calls: string[][] = [];
  const gets: string[] = [];
  const lines: string[] = [];
  const errors: string[] = [];
  const deps = {
    gcloud: async (args: string[]): Promise<string> => {
      calls.push(args);
      const key = args.filter((arg) => !arg.startsWith('--')).join(' ');
      const answer = answers[key];
      if (answer === undefined) throw new Error(`unexpected gcloud call: ${args.join(' ')}`);
      if (answer instanceof Error) throw answer;
      return JSON.stringify(answer);
    },
    get: async (url: string): Promise<string> => {
      gets.push(url);
      const answer = answers[url];
      if (answer === undefined) throw new Error(`unexpected GET: ${url}`);
      if (answer instanceof Error) throw answer;
      return JSON.stringify(answer);
    },
    log: (line: string) => lines.push(line),
    error: (line: string) => errors.push(line),
  };
  return { calls, gets, lines, errors, deps };
}

const withLine = (replaced: string): string[] => OK_LINES.map((line) => (line === `ok ${replaced}` ? `missing ${replaced}` : line));

describe('check grants', () => {
  test('no --project prints the usage, returns 2 and makes no gcloud call', async () => {
    const { deps, calls, gets, lines } = setup();
    expect(await main([], deps)).toBe(2);
    expect(await main(['--project'], deps)).toBe(2);
    expect(calls).toEqual([]);
    expect(gets).toEqual([]);
    expect(lines[0]).toContain('usage:');
  });

  test('every grant held returns 0 and prints one ok line per grant and member', async () => {
    const { deps, lines } = setup();
    expect(await main(ARGS, deps)).toBe(0);
    expect(lines).toEqual(OK_LINES);
    expect(lines).toHaveLength(18);
  });

  test('each resource is read once as JSON, a queue and its service in the task queue region and the trigger service in the functions region', async () => {
    const { deps, calls } = setup();
    await main(ARGS, deps);
    expect(calls).toEqual([
      ['projects', 'get-iam-policy', 'demo', '--project=demo', '--format=json'],
      ['iam', 'roles', 'describe', 'runtimeAuthUsers', '--project=demo', '--format=json'],
      ['iam', 'roles', 'describe', 'runtimeSchedulerJobs', '--project=demo', '--format=json'],
      ['tasks', 'queues', 'get-iam-policy', 'deletionPass', '--location=europe-west1', '--project=demo', '--format=json'],
      ['run', 'services', 'get-iam-policy', 'deletionpass', '--region=europe-west1', '--project=demo', '--format=json'],
      ['tasks', 'queues', 'get-iam-policy', 'syncSource', '--location=europe-west1', '--project=demo', '--format=json'],
      ['run', 'services', 'get-iam-policy', 'syncsource', '--region=europe-west1', '--project=demo', '--format=json'],
      ['run', 'services', 'get-iam-policy', 'deletionsafetynet', '--region=europe-west4', '--project=demo', '--format=json'],
      ['iam', 'service-accounts', 'get-iam-policy', address('functions-runtime'), '--project=demo', '--format=json'],
      ['iam', 'service-accounts', 'get-iam-policy', address('doc-sync'), '--project=demo', '--format=json'],
    ]);
  });

  test('every gcloud call is a read', async () => {
    const { deps, calls } = setup();
    await main(ARGS, deps);
    expect(calls.length).toBeGreaterThan(0);
    for (const args of calls) {
      expect(args.some((arg) => arg === 'get-iam-policy' || arg === 'describe')).toBe(true);
      for (const write of ['add-iam-policy-binding', 'set-iam-policy', 'remove-iam-policy-binding', 'create', 'update', 'delete']) {
        expect(args).not.toContain(write);
      }
    }
  });

  test.each([
    ['the project for runtimeAuthUsers', PROJECT, policy(JOBS_ROLE, [RT]), `project ${AUTH_ROLE} functions-runtime`],
    ['the project for runtimeSchedulerJobs', PROJECT, policy(AUTH_ROLE, [RT]), `project ${JOBS_ROLE} functions-runtime`],
    ['a queue with an empty policy', DELETION_QUEUE, EMPTY_POLICY, 'queue/deletionPass roles/cloudtasks.enqueuer functions-runtime'],
    ['a service with an empty policy', DELETION_SERVICE, EMPTY_POLICY, 'service/deletionpass roles/run.invoker functions-runtime'],
    ['a queue with one of two members', SYNC_QUEUE, policy('roles/cloudtasks.enqueuer', [RT]), 'queue/syncSource roles/cloudtasks.enqueuer doc-sync'],
    ['a service with one of two members', SYNC_SERVICE, policy('roles/run.invoker', [DS]), 'service/syncsource roles/run.invoker functions-runtime'],
    ['the trigger service with an empty policy', TRIGGER_SERVICE, EMPTY_POLICY, 'service/deletionsafetynet roles/run.invoker functions-runtime'],
    [
      'the trigger service with another member',
      TRIGGER_SERVICE,
      policy('roles/run.invoker', [DS]),
      'service/deletionsafetynet roles/run.invoker functions-runtime',
    ],
    ['a service account', RUNTIME_ACCOUNT, EMPTY_POLICY, 'serviceAccount/functions-runtime roles/iam.serviceAccountUser functions-runtime'],
    [
      'a service account with another member',
      DOC_SYNC_ACCOUNT,
      policy('roles/iam.serviceAccountUser', [RT]),
      'serviceAccount/doc-sync roles/iam.serviceAccountUser doc-sync',
    ],
    [
      'a queue with the member under another role',
      DELETION_QUEUE,
      policy('roles/cloudtasks.viewer', [RT]),
      'queue/deletionPass roles/cloudtasks.enqueuer functions-runtime',
    ],
  ])('%s without the grant returns 1 and prints its missing line', async (_, key, answer, line) => {
    const { deps, lines } = setup({ [key]: answer });
    expect(await main(ARGS, deps)).toBe(1);
    expect(lines).toEqual(withLine(line));
  });

  describe.each([
    ['runtimeAuthUsers', ROLE, AUTH_ROLE, PERMISSIONS],
    ['runtimeSchedulerJobs', JOBS, JOBS_ROLE, JOBS_PERMISSIONS],
  ])('the custom role %s', (role, key, name, permissions) => {
    test('without one permission returns 1 and names that permission', async () => {
      const { deps, lines } = setup({ [key]: { name, includedPermissions: permissions.slice(0, -1), stage: 'GA' } });
      expect(await main(ARGS, deps)).toBe(1);
      expect(lines).toEqual(withLine(`role/${role} ${permissions.at(-1)}`));
    });

    test('marked deleted returns 1 and holds no permission', async () => {
      const { deps, lines } = setup({ [key]: { name, includedPermissions: permissions, stage: 'GA', deleted: true } });
      expect(await main(ARGS, deps)).toBe(1);
      expect(lines.filter((line) => line.startsWith('missing '))).toEqual(permissions.map((permission) => `missing role/${role} ${permission}`));
    });

    test('with the stage DISABLED returns 1 and holds no permission', async () => {
      const { deps, lines } = setup({ [key]: { name, includedPermissions: permissions, stage: 'DISABLED' } });
      expect(await main(ARGS, deps)).toBe(1);
      expect(lines.filter((line) => line.startsWith('missing '))).toEqual(permissions.map((permission) => `missing role/${role} ${permission}`));
    });
  });

  test('a failed read returns 1, prints the missing line of each grant of that read and one error line, and reads the next resources', async () => {
    const failure = Object.assign(
      new Error('Command failed: gcloud tasks queues get-iam-policy\nERROR: [someone@example.com] does not have permission'),
      {
        code: 1,
      },
    );
    const { deps, calls, lines, errors } = setup({ [SYNC_QUEUE]: failure });
    expect(await main(ARGS, deps)).toBe(1);
    expect(lines).toEqual(OK_LINES.map((line) => (line.startsWith('ok queue/syncSource ') ? line.replace('ok ', 'missing ') : line)));
    expect(calls).toHaveLength(10);
    expect(errors).toEqual(['read failed (1): gcloud tasks queues get-iam-policy syncSource --location=europe-west1 --project=demo --format=json']);
    expect([...lines, ...errors].join('\n')).not.toContain('someone');
  });

  test.each([
    ['runtimeAuthUsers', AUTH_ROLE, JOBS_ROLE],
    ['runtimeSchedulerJobs', JOBS_ROLE, AUTH_ROLE],
  ])('a binding of the project for %s with a condition does not count and returns 1', async (_, role, other) => {
    const { deps, lines } = setup({
      [PROJECT]: {
        bindings: [
          { role: other, members: [RT] },
          { role, members: [RT], condition: CONDITION },
        ],
      },
    });
    expect(await main(ARGS, deps)).toBe(1);
    expect(lines).toEqual(withLine(`project ${role} functions-runtime`));
  });

  test.each([
    ['a queue', DELETION_QUEUE, 'roles/cloudtasks.enqueuer', 'queue/deletionPass roles/cloudtasks.enqueuer functions-runtime'],
    ['a service', DELETION_SERVICE, 'roles/run.invoker', 'service/deletionpass roles/run.invoker functions-runtime'],
    ['the trigger service', TRIGGER_SERVICE, 'roles/run.invoker', 'service/deletionsafetynet roles/run.invoker functions-runtime'],
    [
      'a service account',
      RUNTIME_ACCOUNT,
      'roles/iam.serviceAccountUser',
      'serviceAccount/functions-runtime roles/iam.serviceAccountUser functions-runtime',
    ],
  ])('a binding of %s with a condition does not count and returns 1', async (_, key, role, line) => {
    const { deps, lines } = setup({ [key]: policy(role, [RT], CONDITION) });
    expect(await main(ARGS, deps)).toBe(1);
    expect(lines).toEqual(withLine(line));
  });

  test('a binding without a condition counts next to one with a condition for the same role', async () => {
    const { deps, lines } = setup({
      [DELETION_QUEUE]: {
        bindings: [
          { role: 'roles/cloudtasks.enqueuer', members: [RT], condition: { title: 'until', expression: 'false' } },
          { role: 'roles/cloudtasks.enqueuer', members: [RT] },
        ],
      },
    });
    expect(await main(ARGS, deps)).toBe(0);
    expect(lines).toEqual(OK_LINES);
  });

  test('the Auth config is read once with one GET', async () => {
    const { deps, gets } = setup();
    await main(ARGS, deps);
    expect(gets).toEqual([CONFIG]);
  });

  test.each([
    ['absent', { client: { permissions: {} } }],
    ['absent with no client', {}],
    ['false', { client: { permissions: { disabledUserDeletion: false } } }],
    ['the text true', { client: { permissions: { disabledUserDeletion: 'true' } } }],
  ])('the Auth setting with the value %s returns 1 and prints its missing line', async (_, config) => {
    const { deps, lines } = setup({ [CONFIG]: config });
    expect(await main(ARGS, deps)).toBe(1);
    expect(lines).toEqual(withLine(SETTING));
  });

  test('a failed read of the Auth config returns 1, prints its missing line and one error line, and runs every gcloud read', async () => {
    const failure = Object.assign(new Error('request failed'), { code: 403 });
    const { deps, calls, gets, lines, errors } = setup({ [CONFIG]: failure });
    expect(await main(ARGS, deps)).toBe(1);
    expect(lines).toEqual(withLine(SETTING));
    expect(errors).toEqual([`read failed (403): GET ${CONFIG}`]);
    expect(calls).toHaveLength(10);
    expect(gets).toEqual([CONFIG]);
  });

  test('a failed read of the Auth config prints only the code of its error', async () => {
    const failure = Object.assign(new Error('request failed with the header Bearer demo-token-text'), { code: 401 });
    const { deps, lines, errors } = setup({ [CONFIG]: failure });
    expect(await main(ARGS, deps)).toBe(1);
    expect(errors).toEqual([`read failed (401): GET ${CONFIG}`]);
    expect([...lines, ...errors].join('\n')).not.toContain('demo-token-text');
    expect([...lines, ...errors].join('\n')).not.toContain('Bearer');
  });

  test('no output line holds another field of the Auth config', async () => {
    const { deps, lines, errors } = setup({
      [CONFIG]: {
        client: { apiKey: 'demo-key', permissions: { disabledUserDeletion: true } },
        authorizedDomains: ['demo.example.com'],
      },
    });
    expect(await main(ARGS, deps)).toBe(0);
    expect(lines).toEqual(OK_LINES);
    expect([...lines, ...errors].join('\n')).not.toContain('demo-key');
    expect([...lines, ...errors].join('\n')).not.toContain('example.com');
  });

  test('no output line holds another member of a policy', async () => {
    const other = 'user:someone@example.com';
    const { deps, lines } = setup({
      [PROJECT]: {
        bindings: [
          { role: AUTH_ROLE, members: [other, RT] },
          { role: 'roles/owner', members: [other] },
        ],
      },
      [SYNC_QUEUE]: policy('roles/cloudtasks.enqueuer', [other, RT]),
      [DOC_SYNC_ACCOUNT]: policy('roles/iam.serviceAccountUser', [other]),
    });
    expect(await main(ARGS, deps)).toBe(1);
    expect(lines).toHaveLength(OK_LINES.length);
    expect(lines.join('\n')).not.toContain('someone');
    expect(lines.join('\n')).not.toContain('example.com');
  });
});
