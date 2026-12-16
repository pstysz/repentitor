import { parseArgs } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { runSeed } from './run.ts';

const { values } = parseArgs({
  options: {
    project: { type: 'string' },
    uid: { type: 'string' },
    'doc-id': { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
  },
});

if (values.project === undefined || values.uid === undefined || values['doc-id'] === undefined) {
  console.error('usage: node tools/source-seed/cli.ts --project <id> --uid <uid> --doc-id <docId> [--dry-run]');
  process.exit(2);
}

const dryRun = values['dry-run'];
const { refusal, ...result } = await runSeed(getFirestore(initializeApp({ projectId: values.project })), {
  uid: values.uid,
  docId: values['doc-id'],
  dryRun,
});
if (refusal === null) {
  console.log(JSON.stringify({ dryRun, ...result }, null, 2));
} else {
  console.error(refusal);
  process.exitCode = 1;
}
