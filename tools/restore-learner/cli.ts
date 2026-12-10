import { parseArgs } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { runRestore } from './run.ts';

const { values } = parseArgs({
  options: {
    project: { type: 'string' },
    from: { type: 'string' },
    uid: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
  },
});

if (values.project === undefined || values.from === undefined || values.uid === undefined) {
  console.error('usage: node tools/restore-learner/cli.ts --project <id> --from <restore id> --uid <uid> [--dry-run]');
  process.exit(2);
}

const dryRun = values['dry-run'];
const app = initializeApp({ projectId: values.project });
const { refusal, balance, written } = await runRestore(getFirestore(app), getFirestore(app, values.from), {
  uid: values.uid,
  from: values.from,
  dryRun,
});
if (refusal === null) {
  console.log(JSON.stringify({ dryRun, written, merge: balance }, null, 2));
} else {
  console.error(refusal);
  process.exitCode = 1;
}
