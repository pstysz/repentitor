import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { runImport } from './run.ts';

const { values } = parseArgs({
  options: {
    project: { type: 'string' },
    uid: { type: 'string' },
    file: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
  },
});

if (values.project === undefined || values.uid === undefined || values.file === undefined) {
  console.error('usage: node tools/import-legacy/cli.ts --project <id> --uid <uid> --file <export.json> [--dry-run]');
  process.exit(2);
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    console.error('the export file is not valid JSON');
    process.exit(1);
  }
};

const dryRun = values['dry-run'];
const data = parsed(readFileSync(values.file, 'utf8'));
const db = getFirestore(initializeApp({ projectId: values.project }));
const { report, written } = await runImport(db, { uid: values.uid, data, dryRun });
console.log(JSON.stringify({ dryRun, written, ...report }, null, 2));
if (Object.keys(report.failures).length > 0) process.exitCode = 1;
