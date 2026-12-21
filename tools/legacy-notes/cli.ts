import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createSdk, readKey } from '@repentitor/pipeline/client';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { flowCost } from '../pipeline/cli.ts';
import { accounts, apply, propose } from './run.ts';

const USAGE = [
  'usage: node tools/legacy-notes/cli.ts accounts --project <id>',
  '       node tools/legacy-notes/cli.ts propose --project <id> --uid <uid> --match <text> [--match <text> ...] --key <key file> --dir <ledger dir> --ceiling <USD> --out <proposals.json> [--dry-run] [--owner-approved]',
  '       node tools/legacy-notes/cli.ts apply --project <id> --uid <uid> --file <proposals.json> [--dry-run]',
].join('\n');

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    project: { type: 'string' },
    uid: { type: 'string' },
    match: { type: 'string', multiple: true },
    key: { type: 'string' },
    dir: { type: 'string' },
    ceiling: { type: 'string' },
    out: { type: 'string' },
    file: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    'owner-approved': { type: 'boolean', default: false },
  },
});

const [command] = positionals;
const { project, uid, match, key, dir, ceiling, out, file } = values;

if (positionals.length !== 1 || project === undefined) {
  console.error(USAGE);
  process.exit(2);
}
const db = getFirestore(initializeApp({ projectId: project }));
const dryRun = values['dry-run'];

if (command === 'accounts') {
  process.exitCode = await accounts(db, console.log);
} else if (uid === undefined) {
  console.error(USAGE);
  process.exit(2);
} else if (command === 'apply' && file !== undefined) {
  process.exitCode = await apply(db, console.log, { uid, file, dryRun });
} else if (command === 'propose' && match !== undefined && key !== undefined && dir !== undefined && ceiling !== undefined && out !== undefined) {
  const limit = Number(ceiling);
  if (!Number.isFinite(limit) || limit <= 0) {
    console.error('--ceiling must be a positive number');
    process.exit(2);
  }
  process.exitCode = await propose(
    db,
    { log: console.log, messages: createSdk(readKey(key)).messages, cost: flowCost(fileURLToPath(new URL('../../', import.meta.url))) },
    { uid, terms: match, dir, ceiling: limit, out, dryRun, ownerApproved: values['owner-approved'] },
  );
} else {
  console.error(USAGE);
  process.exit(2);
}
