import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { type Auth, getAuth, type UserRecord } from 'firebase-admin/auth';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';
import { adminUid, type Copy, compare, copyOf, type Plan, planResync, statesOf, writeResync } from './resync.ts';

const USAGE = 'usage: node tools/source-seed/resync-cli.ts --project <project> (--dry-run | --write --expect <n> --before <file> | --compare <file>)';
const NOTHING_LEFT = 'No target was left in the transaction. An earlier attempt may have written. The before file is kept. Check with a dry run.';

interface Deps {
  connect(project: string): { db: Firestore; auth: Pick<Auth, 'listUsers'> };
  log(line: string): void;
  error(line: string): void;
}

type Mode = { kind: 'dryRun' } | { kind: 'write'; expect: number; before: string } | { kind: 'compare'; file: string };

const parse = (argv: string[]): { project: string; mode: Mode } | undefined => {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        project: { type: 'string' },
        'dry-run': { type: 'boolean' },
        write: { type: 'boolean' },
        expect: { type: 'string' },
        before: { type: 'string' },
        compare: { type: 'string' },
      },
    });
    const { project, expect, before, write, compare: file } = values;
    const modes = [values['dry-run'], write, file].filter((mode) => mode !== undefined);
    if (!project || modes.length !== 1) return undefined;
    if (write) return /^\d+$/.test(expect ?? '') && before ? { project, mode: { kind: 'write', expect: Number(expect), before } } : undefined;
    if (expect !== undefined || before !== undefined) return undefined;
    if (file === undefined) return { project, mode: { kind: 'dryRun' } };
    return file ? { project, mode: { kind: 'compare', file } } : undefined;
  } catch {
    return undefined;
  }
};

const findAdmin = async (auth: Pick<Auth, 'listUsers'>): Promise<string | undefined> => {
  const users: UserRecord[] = [];
  let pageToken: string | undefined;
  do {
    const page = await auth.listUsers(1000, pageToken);
    users.push(...page.users);
    pageToken = page.pageToken;
  } while (pageToken !== undefined);
  return adminUid(users);
};

const run = async (db: Firestore, uid: string, mode: Mode, deps: Deps): Promise<number> => {
  const print = (value: unknown): number => {
    deps.log(JSON.stringify(value, null, 2));
    return 0;
  };
  const refuse = (refusal: string): number => {
    deps.error(refusal);
    return 1;
  };
  if (mode.kind === 'compare') {
    const before = JSON.parse(readFileSync(mode.file, 'utf8')) as Copy;
    const after = await copyOf(db, uid, Object.keys(before.lessons), Date.now());
    return print(compare(before, after, await statesOf(db, uid)));
  }
  const plan: Plan = await planResync(db, uid);
  if (plan.refusal !== null) return refuse(plan.refusal);
  const count = plan.targets.length;
  if (mode.kind === 'dryRun') {
    const { monthCost } = await copyOf(db, uid, [], Date.now());
    return print({ dryRun: true, ...plan, count, monthCost });
  }
  if (count === 0) return print({ ...plan, written: false });
  if (count !== mode.expect) return refuse(`count is ${count}, not ${mode.expect}`);
  writeFileSync(mode.before, JSON.stringify(await copyOf(db, uid, plan.targets, Date.now())), { flag: 'wx' });
  print({ writeAt: new Date().toISOString() });
  const result = await writeResync(db, uid, plan.targets);
  if (result.refusal !== null) {
    rmSync(mode.before);
    return refuse(result.refusal);
  }
  print(result);
  if (!result.written) deps.log(NOTHING_LEFT);
  return 0;
};

export async function main(argv: string[], deps: Deps): Promise<number> {
  const parsed = parse(argv);
  if (parsed === undefined) {
    deps.error(USAGE);
    return 2;
  }
  try {
    const { db, auth } = deps.connect(parsed.project);
    const uid = await findAdmin(auth);
    if (uid === undefined) {
      deps.error('no single admin account');
      return 1;
    }
    return await run(db, uid, parsed.mode, deps);
  } catch (error) {
    const { code, name } = error as { code?: unknown; name?: unknown };
    deps.error(`failed: ${String(code ?? name)}`);
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), {
    connect: (projectId) => {
      const app = initializeApp({ projectId });
      return { db: getFirestore(app), auth: getAuth(app) };
    },
    log: console.log,
    error: console.error,
  });
}
