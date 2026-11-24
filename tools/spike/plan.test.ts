import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lessonJsonSchema } from '@repentitor/core/lesson/json-schema';
import type { Lesson } from '@repentitor/core/lesson/schema';
import { describe, expect, test } from 'vitest';
import { type Inputs, type loadEdits, loadInputs, type SpikeSection } from './load.ts';
import { EFFORTS, MODELS, type PlannedCall, planBatch, planEdits, planFull, planJudge, planPrevious, planSweep, type Run, sample } from './plan.ts';

const seed = <T>(name: string): T => JSON.parse(readFileSync(new URL(`../../seed/${name}`, import.meta.url), 'utf8')) as T;

const seedInputs = (): Inputs => {
  const dir = mkdtempSync(join(tmpdir(), 'plan-'));
  writeFileSync(join(dir, 'doc-export.json'), JSON.stringify(seed<{ doc: unknown }>('doc-flatten.json').doc));
  writeFileSync(join(dir, 'backup.json'), JSON.stringify(seed('legacy-export.json')));
  return loadInputs(dir);
};

const DATE = '2026-01-15';

const synthetic = (kind: 'lesson' | 'homework', lengths: number[]): SpikeSection[] =>
  lengths.map((chars, index) => ({
    id: `${kind === 'lesson' ? 'L' : 'H'}${String(index + 1).padStart(2, '0')}`,
    kind,
    number: index + 1,
    text: 'x'.repeat(chars),
    chars,
  }));

const userTexts = (planned: PlannedCall): string[] => {
  const content = planned.call.messages[0]?.content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => (block.type === 'text' ? [block.text] : []));
};

const legacyOf = (inputs: Inputs, sectionId: string): Lesson => {
  const lesson = inputs.legacy.get(sectionId);
  if (lesson === undefined) throw new Error(`no legacy lesson for ${sectionId}`);
  return lesson;
};

const sweepLessons = (inputs: Inputs, sweep: PlannedCall[]): Map<string, Lesson> =>
  new Map(sweep.map((planned) => [planned.id, legacyOf(inputs, planned.sectionId)]));

const allPlans = (inputs: Inputs): PlannedCall[] => {
  const sweep = planSweep(inputs, DATE);
  return [
    ...planFull(inputs, DATE),
    ...planBatch(inputs, DATE),
    ...sweep,
    ...planPrevious(inputs, DATE),
    ...planJudge(inputs, sweepLessons(inputs, sweep)),
  ];
};

describe('plans', () => {
  test('every planned id is unique across all runs', () => {
    const ids = allPlans(seedInputs()).map((planned) => planned.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('each plan labels its calls with its run', () => {
    const inputs = seedInputs();
    const sweep = planSweep(inputs, DATE);
    const runs: [Run, PlannedCall[]][] = [
      ['full', planFull(inputs, DATE)],
      ['batch', planBatch(inputs, DATE)],
      ['sweep', sweep],
      ['previous', planPrevious(inputs, DATE)],
      ['judge', planJudge(inputs, sweepLessons(inputs, sweep))],
    ];
    for (const [run, planned] of runs) expect(new Set(planned.map((call) => call.run))).toEqual(new Set([run]));
  });

  test('batch ids fit the batch custom id pattern', () => {
    for (const planned of planBatch(seedInputs(), DATE)) expect(planned.id).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
  });

  test('sample picks shortest, median and longest per kind', () => {
    const lessons = synthetic('lesson', [50, 10, 70, 30, 90, 20, 60]);
    const homework = synthetic('homework', [40, 10, 30, 20]);
    const picked = sample([...homework, ...lessons]);
    expect(picked.map((section) => section.id)).toEqual(['L02', 'L01', 'L05', 'H02', 'H04', 'H01']);
  });

  test('sample breaks ties by section order', () => {
    const lessons = synthetic('lesson', [10, 10, 10]);
    expect(sample(lessons).map((section) => section.id)).toEqual(['L01', 'L02', 'L03']);
  });

  test('sample lists a section once when a kind has fewer than 3', () => {
    expect(sample(synthetic('lesson', [10])).map((section) => section.id)).toEqual(['L01']);
  });

  test('the sweep has 9 calls per sample section', () => {
    const inputs = seedInputs();
    const sweep = planSweep(inputs, DATE);
    expect(sweep).toHaveLength(sample(inputs.sections).length * 9);
    expect(sweep.slice(0, 9).map((planned) => [planned.model, planned.effort])).toEqual(
      Object.values(MODELS).flatMap((model) => EFFORTS.map((effort) => [model, effort])),
    );
    expect(sweep[0]?.id).toBe(`sweep-${sweep[0]?.sectionId}-haiku-low`);
  });

  test('full and sweep send no previous JSON, previous sends the mapped legacy lesson', () => {
    const inputs = seedInputs();
    for (const planned of [...planFull(inputs, DATE), ...planSweep(inputs, DATE)]) {
      expect(userTexts(planned).some((text) => text.startsWith('Previous JSON:'))).toBe(false);
    }
    const previous = planPrevious(inputs, DATE);
    expect(previous.length).toBeGreaterThan(0);
    for (const planned of previous) {
      expect(userTexts(planned)).toContain(`Previous JSON:\n${JSON.stringify(inputs.legacy.get(planned.sectionId))}`);
    }
  });

  test('every lesson call sets the lesson JSON schema as format', () => {
    const inputs = seedInputs();
    const lessonCalls = [...planFull(inputs, DATE), ...planBatch(inputs, DATE), ...planSweep(inputs, DATE), ...planPrevious(inputs, DATE)];
    for (const planned of lessonCalls) expect(planned.call.format).toEqual({ type: 'json_schema', schema: lessonJsonSchema });
  });

  test('every lesson call carries the code fields of its section', () => {
    const inputs = seedInputs();
    for (const planned of planFull(inputs, DATE)) {
      const section = inputs.allSections.find((candidate) => candidate.id === planned.sectionId);
      expect(planned.fields?.id).toBe(planned.sectionId);
      expect(planned.fields?.kind).toBe(section?.kind);
    }
  });

  test('judge calls of one section are adjacent and use the rubric and the profile first name', () => {
    const inputs = seedInputs();
    const sweep = planSweep(inputs, DATE);
    const judge = planJudge(inputs, sweepLessons(inputs, sweep));
    expect(judge.map((planned) => planned.judged)).toEqual(sweep.map((planned) => planned.id));
    expect(judge.map((planned) => planned.id)).toEqual(sweep.map((planned) => `judge-${planned.id}`));
    for (const planned of judge) {
      expect(planned.run).toBe('judge');
      expect(planned.model).toBe('claude-opus-5-5');
      expect(planned.effort).toBe('medium');
      const system = planned.call.system as { text: string }[];
      expect(system[0]?.text).toBe(inputs.rubric);
      expect(system[1]?.text).toContain(inputs.profile.firstName);
    }
  });

  test('planJudge keeps only the sweep calls whose outcome is a lesson', () => {
    const inputs = seedInputs();
    const first = planSweep(inputs, DATE)[0] as PlannedCall;
    const lessons = new Map<string, Lesson>([[first.id, legacyOf(inputs, first.sectionId)]]);
    expect(planJudge(inputs, lessons).map((planned) => planned.judged)).toEqual([first.id]);
  });

  test('a sweep section without a legacy lesson gets no judge call', () => {
    const inputs = seedInputs();
    const sweep = planSweep(inputs, DATE);
    const lessons = sweepLessons(inputs, sweep);
    inputs.legacy.delete('H01');
    expect(new Set(planJudge(inputs, lessons).map((planned) => planned.sectionId))).toEqual(new Set(['L01']));
  });

  test('full and batch use Sonnet at high', () => {
    const inputs = seedInputs();
    for (const planned of [...planFull(inputs, DATE), ...planBatch(inputs, DATE)]) {
      expect(planned.model).toBe(MODELS.sonnet);
      expect(planned.call.model).toBe(MODELS.sonnet);
      expect(planned.effort).toBe('high');
      expect(planned.call.effort).toBe('high');
    }
    expect(planFull(inputs, DATE).map((planned) => planned.id)).toEqual(inputs.sections.map((section) => `full-${section.id}`));
    expect(planBatch(inputs, DATE).map((planned) => planned.id)).toEqual(inputs.sections.map((section) => section.id));
  });

  test('previous uses Sonnet at high', () => {
    for (const planned of planPrevious(seedInputs(), DATE)) {
      expect(planned.model).toBe(MODELS.sonnet);
      expect(planned.effort).toBe('high');
      expect(planned.id).toBe(`previous-${planned.sectionId}`);
    }
  });
});

describe('planEdits', () => {
  const editsOf = (inputs: Inputs, sources: Record<string, string[]>): ReturnType<typeof loadEdits> => ({
    sections: inputs.sections,
    previous: new Map(
      Object.entries(sources).map(([source, ids]) => [source as 'legacy' | 'pipeline', new Map(ids.map((id) => [id, legacyOf(inputs, id)]))]),
    ),
  });

  test('planEdits plans 3 calls per section and source, with the source lesson as the previous JSON', () => {
    const inputs = seedInputs();
    const planned = planEdits(inputs, editsOf(inputs, { legacy: ['L01', 'H01'], pipeline: ['L01'] }), DATE);
    expect(planned.map((call) => call.id)).toEqual(
      [1, 2, 3].flatMap((n) => [`edits-L01-legacy-${n}`, `edits-L01-pipeline-${n}`, `edits-H01-legacy-${n}`]),
    );
    for (const call of planned) {
      expect(call).toMatchObject({ run: 'edits', model: MODELS.sonnet, effort: 'high' });
      expect(call.call.maxTokens).toBe(32000);
      expect(call.call.format).toEqual({ type: 'json_schema', schema: lessonJsonSchema });
      expect(userTexts(call)).toContain(`Previous JSON:\n${JSON.stringify(legacyOf(inputs, call.sectionId))}`);
    }
  });

  test('planEdits skips a source without a lesson for the section', () => {
    const inputs = seedInputs();
    const planned = planEdits(inputs, editsOf(inputs, { legacy: ['L01'], pipeline: [] }), DATE);
    expect(planned.map((call) => call.id)).toEqual(['edits-L01-legacy-1', 'edits-L01-legacy-2', 'edits-L01-legacy-3']);
  });
});
