import { parseArgs } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { runLinkedAt } from './run.ts';

const { values } = parseArgs({
  options: {
    project: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
  },
});

if (values.project === undefined) {
  console.error('usage: node tools/linked-at/cli.ts --project <id> [--dry-run]');
  process.exit(2);
}

const dryRun = values['dry-run'];
const result = await runLinkedAt(getFirestore(initializeApp({ projectId: values.project })), { dryRun });
console.log(JSON.stringify({ dryRun, ...result }, null, 2));
