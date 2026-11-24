import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flattenDoc, type GoogleDoc } from '@repentitor/core/lesson/flatten';
import { type Lesson, lessonSchema } from '@repentitor/core/lesson/schema';
import { splitSections } from '@repentitor/core/lesson/split';
import { type LearnerProfile, loadPrompt, toProfile } from '@repentitor/pipeline/request';
import { legacyLesson } from '../import-legacy/map.ts';
import type { LegacyActivity } from './inactive.ts';

export type SpikeSection = ReturnType<typeof splitSections>['sections'][number];

export type PreviousSource = 'legacy' | 'pipeline';

export type Inputs = {
  sections: SpikeSection[];
  allSections: SpikeSection[];
  skipped: string[];
  duplicates: readonly string[];
  legacy: Map<string, Lesson>;
  legacyFailures: string[];
  backup: LegacyActivity;
  backupIds: string[];
  profile: LearnerProfile;
  prompt: { version: number; body: string };
  rubric: string;
};

type Backup = LegacyActivity & { lessons: { id: string }[] };

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

const readText = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8');

export function loadInputs(dir: string): Inputs {
  const split = splitSections(flattenDoc(readJson(join(dir, 'doc-export.json')) as GoogleDoc));
  const backup = readJson(join(dir, 'backup.json')) as Backup;
  const legacy = new Map<string, Lesson>();
  const legacyFailures: string[] = [];
  for (const raw of backup.lessons) {
    const result = lessonSchema.safeParse(legacyLesson(raw));
    if (result.success) legacy.set(result.data.id, result.data);
    else legacyFailures.push(raw.id);
  }
  return {
    sections: split.sections.filter((section) => section.chars > 0),
    allSections: [...split.sections],
    skipped: split.sections.filter((section) => section.chars === 0).map((section) => section.id),
    duplicates: split.duplicates,
    legacy,
    legacyFailures,
    backup,
    backupIds: backup.lessons.map((lesson) => lesson.id),
    profile: toProfile((JSON.parse(readText('../../seed/profile.json')) as { learner: Parameters<typeof toProfile>[0] }).learner),
    prompt: loadPrompt(readText('./lesson-prompt.md')),
    rubric: readText('./judge-rubric.md'),
  };
}

export function checkSections(inputs: Inputs): { ok: boolean; missing: string[]; extra: string[]; duplicates: readonly string[] } {
  const split = new Set(inputs.allSections.map((section) => section.id));
  const backup = new Set(inputs.backupIds);
  const missing = inputs.backupIds.filter((id) => !split.has(id));
  const extra = [...split].filter((id) => !backup.has(id));
  return { ok: missing.length === 0 && extra.length === 0 && inputs.duplicates.length === 0, missing, extra, duplicates: inputs.duplicates };
}

const sectionsOf = (path: string): SpikeSection[] => [...splitSections(flattenDoc(readJson(path) as GoogleDoc)).sections];

export function loadEdits(dir: string, inputs: Inputs): { sections: SpikeSection[]; previous: Map<PreviousSource, Map<string, Lesson>> } {
  const exportPath = join(dir, 'previous-export.json');
  if (!existsSync(exportPath)) throw new Error('previous-export.json is missing in the folder');
  const before = new Map(sectionsOf(exportPath).map((section) => [section.id, section.text]));
  const sections = inputs.sections.filter((section) => before.has(section.id) && before.get(section.id) !== section.text);
  const pipeline = new Map<string, Lesson>();
  for (const { id } of sections) {
    const path = join(dir, 'previous', `${id}.json`);
    if (existsSync(path)) pipeline.set(id, lessonSchema.parse(readJson(path)));
  }
  return {
    sections,
    previous: new Map<PreviousSource, Map<string, Lesson>>([
      ['legacy', inputs.legacy],
      ['pipeline', pipeline],
    ]),
  };
}
