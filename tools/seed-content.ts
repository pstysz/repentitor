import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { type Lesson, lessonSchema } from '@repentitor/core/lesson/schema';
import { learnerPath, lessonPath, progressPath, statsSummaryPath } from '@repentitor/core/store/paths';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';

const USAGE = 'usage: node tools/seed-content.ts --uid <uid> | --inventory|--remove|--check --project <id> --uid <uid>';
const PROJECT_ID = 'demo-repentitor';
const SEED_IDS = ['L01', 'H01'];

interface Deps {
  env: { FIRESTORE_EMULATOR_HOST?: string };
  db(projectId: string): Firestore;
  lessons(): Lesson[];
  log(line: string): void;
  remove?(db: Firestore, uid: string): Promise<void>;
  check?(db: Firestore, uid: string): Promise<string[]>;
}

const INVENTORY_FLAGS = ['inventory', 'remove', 'check'] as const;

export function readSeedLessons(): Lesson[] {
  return SEED_IDS.map((id) => lessonSchema.parse(JSON.parse(readFileSync(new URL(`../seed/${id}.json`, import.meta.url), 'utf8'))));
}

export async function seedContent(db: Firestore, uid: string, lessons: Lesson[]): Promise<string[]> {
  const paths = lessons.map((lesson) => lessonPath(uid, lesson.id));
  const batch = db.batch();
  lessons.forEach((lesson, index) => {
    batch.set(db.doc(paths[index] as string), { ...lesson, updatedAt: FieldValue.serverTimestamp() });
  });
  await batch.commit();
  return lessons.map((lesson) => lesson.id);
}

export async function removeInventory(db: Firestore, uid: string): Promise<void> {
  const batch = db.batch();
  for (const path of [lessonPath(uid, 'L01'), progressPath(uid, 'L01'), statsSummaryPath(uid)]) batch.delete(db.doc(path));
  for (const ref of await db.collection(`${learnerPath(uid)}/reviewLog`).listDocuments()) batch.delete(ref);
  for (const ref of await db.collection(`${learnerPath(uid)}/stats`).listDocuments()) {
    if (ref.id !== 'summary') batch.update(ref, { days: FieldValue.delete(), activeDays: FieldValue.delete() });
  }
  await batch.commit();
}

const filled = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : typeof value === 'object' && value !== null && Object.keys(value).length > 0;

export async function checkInventory(db: Firestore, uid: string): Promise<string[]> {
  const base = `${learnerPath(uid)}/`;
  const remaining: string[] = [];
  for (const path of [lessonPath(uid, 'L01'), progressPath(uid, 'L01'), statsSummaryPath(uid)]) {
    if ((await db.doc(path).get()).exists) remaining.push(path.slice(base.length));
  }
  for (const doc of (await db.collection(`${base}reviewLog`).get()).docs) remaining.push(`reviewLog/${doc.id}`);
  for (const doc of (await db.collection(`${base}stats`).get()).docs) {
    if (doc.id === 'summary') continue;
    for (const field of ['days', 'activeDays']) {
      if (filled(doc.get(field))) remaining.push(`stats/${doc.id}.${field}`);
    }
  }
  return remaining;
}

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        uid: { type: 'string' },
        project: { type: 'string' },
        inventory: { type: 'boolean' },
        remove: { type: 'boolean' },
        check: { type: 'boolean' },
      },
    });
  } catch {
    return undefined;
  }
}

type Parsed = NonNullable<ReturnType<typeof parse>>;

function usageOk(parsed: Parsed | undefined): parsed is Parsed {
  if (parsed === undefined || parsed.positionals.length > 0) return false;
  const { uid, project } = parsed.values;
  const flags = INVENTORY_FLAGS.filter((flag) => parsed.values[flag] === true);
  if (typeof uid !== 'string' || uid === '' || flags.length > 1 || project === '') return false;
  return (project !== undefined) === (flags.length === 1);
}

async function runFlag(flag: (typeof INVENTORY_FLAGS)[number], project: string, uid: string, deps: Deps): Promise<number> {
  const db = deps.db(project);
  if (flag === 'inventory') {
    const ids = await seedContent(
      db,
      uid,
      deps.lessons().filter((lesson) => lesson.id === 'L01'),
    );
    deps.log(`seeded: ${ids.join(', ')}`);
    return 0;
  }
  if (flag === 'remove') {
    await (deps.remove ?? removeInventory)(db, uid);
    deps.log('removed');
    return 0;
  }
  const remaining = await (deps.check ?? checkInventory)(db, uid);
  for (const path of remaining) deps.log(`remaining: ${path}`);
  if (remaining.length > 0) return 1;
  deps.log('clean');
  return 0;
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const parsed = parse(argv);
  if (!usageOk(parsed)) {
    deps.log(USAGE);
    return 2;
  }
  const uid = parsed.values.uid as string;
  const flag = INVENTORY_FLAGS.find((name) => parsed.values[name] === true);
  const emulator = deps.env.FIRESTORE_EMULATOR_HOST !== undefined && deps.env.FIRESTORE_EMULATOR_HOST !== '';
  if (flag !== undefined && emulator) {
    deps.log('refused: FIRESTORE_EMULATOR_HOST is set');
    return 1;
  }
  if (flag === undefined && !emulator) {
    deps.log('refused: FIRESTORE_EMULATOR_HOST is not set');
    return 1;
  }
  try {
    if (flag !== undefined) return await runFlag(flag, parsed.values.project as string, uid, deps);
    const lessons = deps.lessons();
    const ids = await seedContent(deps.db(PROJECT_ID), uid, lessons);
    deps.log(`seeded: ${ids.join(', ')}`);
    return 0;
  } catch (error) {
    deps.log(`failed: ${error instanceof Error ? error.message : 'unknown'}`);
    return 3;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), {
    env: process.env,
    db: (projectId) => getFirestore(initializeApp({ projectId })),
    lessons: readSeedLessons,
    log: console.log,
  });
}
