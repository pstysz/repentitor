import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';

type Registration = 'open' | 'closed';

const USAGE = 'usage: node tools/registration.ts open|closed --project <id>';

interface Deps {
  db(projectId: string): Firestore;
  log(line: string): void;
}

export async function setRegistration(db: Firestore, value: Registration): Promise<Registration> {
  const ref = db.doc(platformConfigPath());
  await ref.set({ switches: { registration: value } }, { merge: true });
  return (await ref.get()).get('switches.registration');
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, strict: false, options: { project: { type: 'string' } } });
  const [value, ...extra] = positionals;
  const project = values.project;
  if ((value !== 'open' && value !== 'closed') || extra.length > 0 || typeof project !== 'string' || project === '') {
    deps.log(USAGE);
    return 2;
  }
  deps.log(`registration: ${await setRegistration(deps.db(project), value)}`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), { db: (projectId) => getFirestore(initializeApp({ projectId })), log: console.log });
}
