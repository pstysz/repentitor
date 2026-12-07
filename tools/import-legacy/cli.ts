import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { runImport } from './run.ts';
import { exitCodeOf, type SeedInput, seedInput, seedState } from './seed.ts';
import { readSource, readStored, verifyExport, verifySource } from './verify.ts';

const { values } = parseArgs({
  options: {
    project: { type: 'string' },
    uid: { type: 'string' },
    file: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    verify: { type: 'boolean', default: false },
    doc: { type: 'string' },
    'doc-meta': { type: 'string' },
  },
});

if (
  values.project === undefined ||
  values.uid === undefined ||
  values.file === undefined ||
  (values.verify && values['dry-run']) ||
  (values.doc === undefined) !== (values['doc-meta'] === undefined)
) {
  console.error(
    'usage: node tools/import-legacy/cli.ts --project <id> --uid <uid> --file <export.json> [--doc <doc.json> --doc-meta <doc-meta.json>] [--dry-run | --verify]',
  );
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

const sourceOf = async (docPath: string | undefined, metaPath: string | undefined): Promise<SeedInput | undefined> => {
  if (docPath === undefined || metaPath === undefined) return undefined;
  try {
    return await seedInput(parsed(docPath), parsed(metaPath));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
};

const dryRun = values['dry-run'];
const data = parsed(values.file);
const source = await sourceOf(values.doc, values['doc-meta']);
const db = getFirestore(initializeApp({ projectId: values.project }));
if (values.verify) {
  const differences = verifyExport(data, await readStored(db, values.uid));
  if (source !== undefined) {
    differences.push(...verifySource((await seedState(source.doc, data)).state, await readSource(db, values.uid, source.key)));
  }
  for (const difference of differences) console.log(difference);
  console.log(`differences: ${differences.length}`);
  if (differences.length > 0) process.exitCode = 1;
} else {
  const { report, written } = await runImport(db, { uid: values.uid, data, dryRun, ...(source === undefined ? {} : { source }) });
  console.log(JSON.stringify({ dryRun, written, ...report }, null, 2));
  process.exitCode = exitCodeOf({
    dryRun,
    failures: Object.keys(report.failures).length,
    condition: report.source?.condition ?? null,
    refusal: report.source?.refusal ?? null,
  });
}
