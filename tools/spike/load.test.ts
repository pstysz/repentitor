import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { toProfile } from '@repentitor/pipeline/request';
import { describe, expect, test } from 'vitest';
import { legacyLesson } from '../import-legacy/map.ts';
import { checkSections, loadEdits, loadInputs } from './load.ts';

const seed = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../seed/${name}`, import.meta.url), 'utf8')) as T;

const titleParagraph = (text: string) => ({
  paragraph: {
    elements: [{ textRun: { content: `${text}\n`, textStyle: { bold: true } } }],
    paragraphStyle: { namedStyleType: 'TITLE' },
  },
});

type Backup = { lessons: Record<string, unknown>[] };

const workDir = (change: { extraTitles?: string[]; backup?: (backup: Backup) => void } = {}): string => {
  const dir = mkdtempSync(join(tmpdir(), 'load-'));
  const { doc } = seed<{ doc: { body: { content: unknown[] } } }>('doc-flatten.json');
  doc.body.content.push(...(change.extraTitles ?? []).map(titleParagraph));
  const backup = seed<Backup>('legacy-export.json');
  change.backup?.(backup);
  writeFileSync(join(dir, 'doc-export.json'), JSON.stringify(doc));
  writeFileSync(join(dir, 'backup.json'), JSON.stringify(backup));
  return dir;
};

describe('loadInputs', () => {
  test('loadInputs reads the seed export', () => {
    const inputs = loadInputs(workDir());
    expect(inputs.sections.map((section) => section.id)).toEqual(seed<Backup>('legacy-export.json').lessons.map((lesson) => lesson.id));
    expect(inputs.profile).toEqual(toProfile(seed<{ learner: Parameters<typeof toProfile>[0] }>('profile.json').learner));
    expect(inputs.prompt.version).toBe(3);
    expect(inputs.prompt.body.length).toBeGreaterThan(0);
    expect(inputs.rubric.length).toBeGreaterThan(0);
    expect(inputs.skipped).toEqual([]);
    expect(inputs.backup.srs).toBeDefined();
    expect(inputs.backup.days).toBeDefined();
  });

  test('an empty section is skipped and counted', () => {
    const inputs = loadInputs(workDir({ extraTitles: ['Lesson 2'] }));
    expect(inputs.skipped).toEqual(['L02']);
    expect(inputs.sections.map((section) => section.id)).not.toContain('L02');
    expect(inputs.allSections.map((section) => section.id)).toContain('L02');
  });

  test('legacy lessons pass lessonSchema after legacyLesson', () => {
    const inputs = loadInputs(workDir());
    expect([...inputs.legacy.keys()]).toEqual(['L01', 'H01']);
    expect(inputs.legacyFailures).toEqual([]);
    for (const raw of seed<Backup>('legacy-export.json').lessons) expect(lessonSchema.safeParse(legacyLesson(raw)).success).toBe(true);
  });

  test('a backup lesson that fails lessonSchema is listed and left out of legacy', () => {
    const inputs = loadInputs(
      workDir({
        backup: (backup) => {
          const [, second] = backup.lessons;
          if (second !== undefined) second.items = 'broken';
        },
      }),
    );
    expect(inputs.legacyFailures).toEqual(['H01']);
    expect([...inputs.legacy.keys()]).toEqual(['L01']);
  });
});

describe('checkSections', () => {
  test('checkSections passes on the seed export', () => {
    expect(checkSections(loadInputs(workDir()))).toEqual({ ok: true, missing: [], extra: [], duplicates: [] });
  });

  test('checkSections names a missing id', () => {
    const result = checkSections(loadInputs(workDir({ backup: (backup) => backup.lessons.push({ id: 'L09' }) })));
    expect(result).toEqual({ ok: false, missing: ['L09'], extra: [], duplicates: [] });
  });

  test('checkSections names an extra id', () => {
    const result = checkSections(loadInputs(workDir({ extraTitles: ['Lesson 2'] })));
    expect(result).toEqual({ ok: false, missing: [], extra: ['L02'], duplicates: [] });
  });

  test('checkSections names a duplicate heading', () => {
    const result = checkSections(loadInputs(workDir({ extraTitles: ['Lesson 1'] })));
    expect(result.ok).toBe(false);
    expect(result.duplicates).toEqual(['L01']);
  });
});

describe('loadEdits', () => {
  type Doc = { body: { content: { paragraph?: { elements: { textRun?: { content: string } }[] } }[] } };

  const previousDoc = (change: (doc: Doc) => void): Doc => {
    const { doc } = seed<{ doc: Doc }>('doc-flatten.json');
    change(doc);
    return doc;
  };

  const editsDir = (previous: Doc | null, lessons: Record<string, unknown> = {}): string => {
    const dir = workDir();
    if (previous !== null) writeFileSync(join(dir, 'previous-export.json'), JSON.stringify(previous));
    mkdirSync(join(dir, 'previous'));
    for (const [id, lesson] of Object.entries(lessons)) writeFileSync(join(dir, 'previous', `${id}.json`), JSON.stringify(lesson));
    return dir;
  };

  const reworded = (doc: Doc): void => {
    for (const element of doc.body.content) {
      for (const run of element.paragraph?.elements ?? []) {
        if (run.textRun?.content === 'Good morning\n') run.textRun.content = 'Good evening\n';
      }
    }
  };

  test('loadEdits keeps only sections whose text differs from the previous export', () => {
    const dir = editsDir(previousDoc(reworded));
    const inputs = loadInputs(dir);
    const edits = loadEdits(dir, inputs);
    expect(edits.sections.map((section) => section.id)).toEqual(['L01']);
    expect(edits.previous.get('legacy')).toBe(inputs.legacy);
    expect([...(edits.previous.get('pipeline') ?? [])]).toEqual([]);
  });

  test('loadEdits reads the pipeline lessons of the previous folder', () => {
    const lesson = seed('L01.json');
    const dir = editsDir(previousDoc(reworded), { L01: lesson });
    expect(loadEdits(dir, loadInputs(dir)).previous.get('pipeline')?.get('L01')).toEqual(lessonSchema.parse(lesson));
  });

  test('loadEdits leaves out a section the previous export does not hold', () => {
    const dir = editsDir(
      previousDoc((doc) => {
        reworded(doc);
        const at = doc.body.content.findIndex((element) => element.paragraph?.elements.some((run) => run.textRun?.content === 'HOMEWORK 1\n'));
        doc.body.content.splice(at);
      }),
    );
    expect(loadEdits(dir, loadInputs(dir)).sections.map((section) => section.id)).toEqual(['L01']);
  });

  test('loadEdits throws when previous-export.json is missing', () => {
    const dir = editsDir(null);
    expect(() => loadEdits(dir, loadInputs(dir))).toThrow('previous-export.json');
  });
});
