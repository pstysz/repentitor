import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { describe, expect, test } from 'vitest';
import { legacyLesson } from '../import-legacy/map.ts';
import { checkSections, loadInputs } from './load.ts';
import { toProfile } from './request.ts';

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
