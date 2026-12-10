import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { type Auth, getAuth } from 'firebase-admin/auth';

const USAGE = 'usage: node tools/set-admin.ts --email <email> --project <id> [--check]';

interface Deps {
  auth(projectId: string): Auth;
  log(line: string): void;
}

function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

interface Result {
  uid: string;
  claims: Record<string, unknown>;
  lastRefreshTime: string | null;
}

export async function setAdmin(auth: Auth, email: string, check: boolean): Promise<Result> {
  const { uid, customClaims, metadata } = await auth.getUserByEmail(email);
  const lastRefreshTime = metadata.lastRefreshTime ?? null;
  const claims = customClaims ?? {};
  if (check || claims.admin === true) return { uid, claims, lastRefreshTime };
  const updated = { ...claims, admin: true };
  await auth.setCustomUserClaims(uid, updated);
  return { uid, claims: updated, lastRefreshTime };
}

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: { email: { type: 'string' }, project: { type: 'string' }, check: { type: 'boolean' } },
    });
  } catch {
    return undefined;
  }
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const parsed = parse(argv);
  if (parsed === undefined) {
    deps.log(USAGE);
    return 2;
  }
  const { values, positionals } = parsed;
  const { email, project } = values;
  if (typeof email !== 'string' || email === '' || typeof project !== 'string' || project === '' || positionals.length > 0) {
    deps.log(USAGE);
    return 2;
  }
  try {
    const { uid, claims, lastRefreshTime } = await setAdmin(deps.auth(project), email, values.check === true);
    deps.log(`uid: ${uid}`);
    deps.log(`claims: ${JSON.stringify(claims)}`);
    deps.log(`lastRefreshTime: ${lastRefreshTime ?? 'none'}`);
    return 0;
  } catch (error) {
    const code = errorCode(error);
    if (code === 'auth/user-not-found') {
      deps.log('no account for this email');
      return 1;
    }
    deps.log(`failed: ${code ?? 'unknown'}`);
    return 3;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), { auth: (projectId) => getAuth(initializeApp({ projectId })), log: console.log });
}
