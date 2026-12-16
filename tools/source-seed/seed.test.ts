import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import type { PipelineSettings } from '@repentitor/pipeline/models';
import { planRun, type RunInput, requestOf } from '@repentitor/pipeline/run';
import { describe, expect, test } from 'vitest';
import docFixture from '../../seed/doc-flatten.json' with { type: 'json' };
import homework from '../../seed/H01.json' with { type: 'json' };
import lessonOne from '../../seed/L01.json' with { type: 'json' };
import { missingStates, PLACEHOLDER, refusalOf, seedStates } from './seed.ts';

const UID = 'u1';
const KEY = 'a'.repeat(64);
const SOURCE = `learners/${UID}/sources/${KEY}`;

const SETTINGS: PipelineSettings = {
  allowlist: ['claude-sonnet-5-5'],
  model: 'claude-sonnet-5-5',
  effort: 'medium',
  maxTokens: 32000,
  firstImportSize: 10,
  callTimeoutMs: 300000,
  pendingBatchLifetimeMs: 90_000_000,
  shortSectionThreshold: 0,
  resultRetentionMs: 2_505_600_000,
};

const LESSONS = { L01: lessonSchema.parse(lessonOne), H01: lessonSchema.parse(homework) };

const doc: GoogleDoc = docFixture.doc;

const inputOf = (state: RunInput['state'], previous: RunInput['previous']): Omit<RunInput, 'send'> => ({
  doc,
  state,
  settings: SETTINGS,
  prompt: { version: 3, body: 'Build the lesson.' },
  profile: { firstName: 'Ada', nativeLanguage: 'Polish', level: 'B1', interests: ['music'] },
  date: '2026-12-16',
  runId: 'run1',
  learner: UID,
  previous,
});

describe('seedStates', () => {
  test('gives each lesson id the placeholder hash', () => {
    expect(PLACEHOLDER).toBe('legacy');
    expect(seedStates(['L01', 'H01'])).toEqual({ L01: { hash: 'legacy' }, H01: { hash: 'legacy' } });
  });

  test('gives no state to an empty list of lesson ids', () => {
    expect(seedStates([])).toEqual({});
  });
});

describe('planRun over the seeded states', () => {
  test('sends each seeded section as changed with its stored lesson as the previous JSON', async () => {
    const state = { sections: seedStates(['L01', 'H01']) };
    const plan = await planRun(doc, state, SETTINGS);
    expect(plan.firstImport).toBe(false);
    expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([
      ['L01', 'changed'],
      ['H01', 'changed'],
    ]);
    const input = inputOf(state, (id) => ({ lesson: LESSONS[id as keyof typeof LESSONS] }));
    for (const planned of plan.send) {
      expect(requestOf(input, planned).context.previous).toEqual(LESSONS[planned.section.id as keyof typeof LESSONS]);
    }
  });

  test('a lesson id without a stored lesson gets no state, so its section is new and requestOf never throws', async () => {
    const state = { sections: seedStates(['L01']) };
    expect(state.sections).not.toHaveProperty('H01');
    const plan = await planRun(doc, state, SETTINGS);
    expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([
      ['L01', 'changed'],
      ['H01', 'new'],
    ]);
    const input = inputOf(state, (id) => (id === 'L01' ? { lesson: LESSONS.L01 } : undefined));
    expect(() => plan.send.map((planned) => requestOf(input, planned))).not.toThrow();
  });
});

describe('missingStates', () => {
  const planned = seedStates(['L01', 'H01']);

  test('returns every planned id when nothing is stored', () => {
    expect(missingStates(planned, undefined)).toEqual(planned);
  });

  test('returns only the planned ids that are not stored', () => {
    expect(missingStates(planned, { L01: { hash: 'kept' } })).toEqual({ H01: { hash: 'legacy' } });
  });

  test('returns nothing when every planned id is stored', () => {
    expect(missingStates(planned, { L01: { hash: 'kept' }, H01: {} })).toEqual({});
  });
});

describe('refusalOf', () => {
  const clear = { uid: UID, key: KEY, stored: undefined, docLinkExists: false, sourceIds: [] as string[] };

  test('passes with no source, no Doc link entry and no other source', () => {
    expect(refusalOf(clear)).toBeNull();
  });

  test('passes for the own earlier write, a source with sections only', () => {
    expect(refusalOf({ ...clear, stored: { sections: { L01: { hash: 'legacy' } } }, sourceIds: [KEY] })).toBeNull();
  });

  test('refuses a source with a Doc link and names the source path and the field', () => {
    const refusal = refusalOf({ ...clear, stored: { docId: 'x', sections: {} }, sourceIds: [KEY] });
    expect(refusal).toContain(SOURCE);
    expect(refusal).toContain('docId');
  });

  test('refuses a source with any field besides sections and names each field', () => {
    const refusal = refusalOf({ ...clear, stored: { sections: {}, firstImport: true, sync: {} }, sourceIds: [KEY] });
    expect(refusal).toContain(SOURCE);
    expect(refusal).toContain('firstImport');
    expect(refusal).toContain('sync');
  });

  test('refuses an existing docLinks entry and names its path', () => {
    expect(refusalOf({ ...clear, docLinkExists: true })).toContain(`docLinks/${KEY}`);
  });

  test('refuses another source and names its id', () => {
    expect(refusalOf({ ...clear, sourceIds: ['other-source'] })).toContain('other-source');
  });

  test('does not count the own source as another source', () => {
    expect(refusalOf({ ...clear, stored: { sections: {} }, sourceIds: [KEY] })).toBeNull();
  });
});
