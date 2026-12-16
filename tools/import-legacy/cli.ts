import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { runImport } from './run.ts';
import { readStored, verifyExport } from './verify.ts';

const { values } = parseArgs({
  options: {
    project: { type: 'string' },
    uid: { type: 'string' },
    file: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    verify: { type: 'boolean', default: false },
  },
});

if (values.project === undefined || values.uid === undefined || values.file === undefined || (values.verify && values['dry-run'])) {
  console.error('usage: node tools/import-legacy/cli.ts --project <id> --uid <uid> --file <export.json> [--dry-run | --verify]');
  process.exit(2);
}

const parsed = (path: string): unknown => {
  const text = readFileSync(path, 'utf8');
  try {
    return JSON.parse(text);
  } catch {
    console.error(`${path} is not valid JSON`);
    process.exit(1);
  }
};

const dryRun = values['dry-run'];
const data = parsed(values.file);
const db = getFirestore(initializeApp({ projectId: values.project }));
if (values.verify) {
  const differences = verifyExport(data, await readStored(db, values.uid));
  for (const difference of differences) console.log(difference);
  console.log(`differences: ${differences.length}`);
  if (differences.length > 0) process.exitCode = 1;
} else {
  const { report, written } = await runImport(db, { uid: values.uid, data, dryRun });
  console.log(JSON.stringify({ dryRun, written, ...report }, null, 2));
  process.exitCode = Object.keys(report.failures).length > 0 ? 1 : 0;
}
