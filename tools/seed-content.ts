import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { type Lesson, lessonSchema } from '@repentitor/core/lesson/schema';
import { lessonPath } from '@repentitor/core/store/paths';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, type Firestore, getFirestore } from 'firebase-admin/firestore';

const USAGE = 'usage: node tools/seed-content.ts --uid <uid>';
const PROJECT_ID = 'demo-repentitor';
const SEED_IDS = ['L01', 'H01'];

interface Deps {
  env: { FIRESTORE_EMULATOR_HOST?: string };
  db(projectId: string): Firestore;
  lessons(): Lesson[];
  log(line: string): void;
}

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

function parse(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: {
        uid: { type: 'string' },
      },
    });
  } catch {
    return undefined;
  }
}

type Parsed = NonNullable<ReturnType<typeof parse>>;

function usageOk(parsed: Parsed | undefined): parsed is Parsed {
  if (parsed === undefined || parsed.positionals.length > 0) return false;
  const { uid } = parsed.values;
  return typeof uid === 'string' && uid !== '';
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const parsed = parse(argv);
  if (!usageOk(parsed)) {
    deps.log(USAGE);
    return 2;
  }
  const uid = parsed.values.uid as string;
  if (deps.env.FIRESTORE_EMULATOR_HOST === undefined || deps.env.FIRESTORE_EMULATOR_HOST === '') {
    deps.log('refused: FIRESTORE_EMULATOR_HOST is not set');
    return 1;
  }
  try {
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
