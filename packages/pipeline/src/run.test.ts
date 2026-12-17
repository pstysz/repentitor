import { flattenDoc, type GoogleDoc } from '@repentitor/core/lesson/flatten';
import { hashSection } from '@repentitor/core/lesson/hash';
import { lessonSchema } from '@repentitor/core/lesson/schema';
import { splitSections } from '@repentitor/core/lesson/split';
import { describe, expect, test } from 'vitest';
import docFixture from '../../../seed/doc-flatten.json' with { type: 'json' };
import lessonSeed from '../../../seed/L01.json' with { type: 'json' };
import { type Outcome, timedOut } from './failure.ts';
import type { PipelineSettings } from './models.ts';
import {
  type BatchRecord,
  HOLD_AFTER,
  isFirstImport,
  planRun,
  type RunInput,
  type RunRequest,
  type RunResult,
  runSource,
  type SectionOutcome,
  type SectionState,
  type SendPort,
  type SourceState,
  type StoredLesson,
} from './run.ts';

const docOf = (lines: string[]): GoogleDoc => ({
  body: {
    content: lines.map((line) => ({
      paragraph: { elements: [{ textRun: { content: `${line}\n`, textStyle: {} } }], paragraphStyle: {} },
    })),
  },
});

const LINES = ['# Lesson 1', 'apple', '# Lesson 2', 'banana', '# HOMEWORK 1', 'cherry', '# Lesson 3', 'date'];

const limitsOf = (firstImportSize: number) => ({ firstImportSize, shortSectionThreshold: 0 });

const hashesOf = async (texts: Record<string, string>): Promise<SourceState> => {
  const sections: SourceState['sections'] = {};
  for (const [id, text] of Object.entries(texts)) sections[id] = { hash: await hashSection(text) };
  return { sections };
};

const storedState = (): Promise<SourceState> =>
  hashesOf({ L01: '# Lesson 1\napple', L02: '# Lesson 2\nbanana', H01: '# HOMEWORK 1\ncherry', L03: '# Lesson 3\ndate' });

describe('planRun', () => {
  test('an unchanged source plans nothing to send', async () => {
    const plan = await planRun(docOf(LINES), await storedState(), limitsOf(2));
    expect(plan.firstImport).toBe(false);
    expect(plan.send).toEqual([]);
    expect(plan.unchanged).toEqual(['L01', 'L02', 'H01', 'L03']);
  });

  test('a state of the hash of every section of the Doc fixture sends nothing', async () => {
    const fixtureDoc: GoogleDoc = docFixture.doc;
    const sections: SourceState['sections'] = {};
    for (const { id, text } of splitSections(flattenDoc(fixtureDoc)).sections) sections[id] = { hash: await hashSection(text) };
    const plan = await planRun(fixtureDoc, { sections }, limitsOf(10));
    expect(plan.send).toEqual([]);
    expect(plan.firstImport).toBe(false);
    expect(plan.unchanged).toEqual(['L01', 'H01']);
  });

  test('only new or changed sections are sent', async () => {
    const lines = [...LINES.slice(0, 3), 'blueberry', ...LINES.slice(4), '# Lesson 4', 'elderberry'];
    const plan = await planRun(docOf(lines), await storedState(), limitsOf(2));
    expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([
      ['L02', 'changed'],
      ['L04', 'new'],
    ]);
    expect(plan.send[0]?.hash).toBe(await hashSection('# Lesson 2\nblueberry'));
    expect(plan.send[1]?.fields).toEqual({ id: 'L04', kind: 'lesson', number: 4, title: 'Lesson 4', order: 4 });
    expect(plan.unchanged).toEqual(['L01', 'H01', 'L03']);
  });

  test('a first import takes the sections with the highest order', async () => {
    const plan = await planRun(docOf(LINES), { sections: {} }, limitsOf(2));
    expect(plan.firstImport).toBe(true);
    expect(plan.send.map(({ fields, change }) => [fields.id, fields.order, change])).toEqual([
      ['L03', 3, 'new'],
      ['H01', 2.5, 'new'],
    ]);
    expect(plan.notImported).toEqual(['L02', 'L01']);
    expect(plan.state).toEqual({ firstImport: true, sections: { L02: { notImported: true }, L01: { notImported: true } } });
  });

  test('a first import orders a homework at the top of a Doc by its number', async () => {
    const plan = await planRun(docOf(['# HOMEWORK 8', 'fig', '# Lesson 2', 'grape']), { sections: {} }, limitsOf(1));
    expect(plan.send.map(({ fields }) => [fields.id, fields.order])).toEqual([['H08', 8.5]]);
    expect(plan.notImported).toEqual(['L02']);
  });

  test('a first import whose sends all failed is still a first import', async () => {
    const state: SourceState = {
      firstImport: true,
      sections: {
        L03: { failures: { hash: await hashSection('# Lesson 3\ndate'), count: 1 } },
        H01: { failures: { hash: await hashSection('# HOMEWORK 1\ncherry'), count: 1 } },
        L02: { notImported: true },
        L01: { notImported: true },
      },
    };
    const plan = await planRun(docOf(LINES), state, limitsOf(2));
    expect(plan.firstImport).toBe(true);
    expect(plan.send.map(({ section }) => section.id)).toEqual(['L03', 'H01']);
    expect(plan.notImported).toEqual(['L01', 'L02']);
    expect(plan.state.firstImport).toBe(true);
  });

  test('a first import with an edited failed section is still a first import', async () => {
    const plan = await planRun(docOf(LINES), { firstImport: true, sections: { L03: {} } }, limitsOf(2));
    expect(plan.firstImport).toBe(true);
    expect(plan.state.firstImport).toBe(true);
  });

  test('a marked source with a stored hash is not a first import', async () => {
    const state: SourceState = { firstImport: true, sections: { L03: { hash: await hashSection('# Lesson 3\ndate') } } };
    const plan = await planRun(docOf(LINES), state, limitsOf(2));
    expect(plan.firstImport).toBe(false);
    expect(plan.state).not.toHaveProperty('firstImport');
  });

  test('a legacy source whose sections all failed is not a first import', async () => {
    const state: SourceState = { sections: { L01: { failures: { hash: 'x', count: 1 } }, H01: { failures: { hash: 'y', count: 1 } } } };
    const plan = await planRun(docOf(LINES), state, limitsOf(1));
    expect(plan.firstImport).toBe(false);
    expect(plan.notImported).toEqual([]);
  });

  test('a legacy source without hashes is not a first import', async () => {
    const plan = await planRun(docOf(LINES.slice(0, 6)), { sections: { L01: {}, H01: {} } }, limitsOf(1));
    expect(plan.firstImport).toBe(false);
    expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([
      ['L01', 'new'],
      ['L02', 'new'],
      ['H01', 'new'],
    ]);
    expect(plan.notImported).toEqual([]);
  });

  test('a not imported section is skipped after a text change', async () => {
    const state = await storedState();
    state.sections.L01 = { notImported: true };
    const lines = ['# Lesson 1', 'apricot', ...LINES.slice(2)];
    const plan = await planRun(docOf(lines), state, limitsOf(2));
    expect(plan.notImported).toEqual(['L01']);
    expect(plan.send).toEqual([]);
    expect(plan.state.sections.L01).toEqual({ notImported: true });
  });

  test('an empty section is skipped and counted', async () => {
    const lines = [...LINES, '# Lesson 4'];
    const first = await planRun(docOf(lines), { sections: {} }, limitsOf(10));
    expect(first.empty).toEqual(['L04']);
    expect(first.send.map(({ section }) => section.id)).toEqual(['L03', 'H01', 'L02', 'L01']);
    expect(first.state.sections.L04).toBeUndefined();
    const later = await planRun(docOf(lines), await storedState(), limitsOf(10));
    expect(later.empty).toEqual(['L04']);
    expect(later.send).toEqual([]);
    expect(later.state.sections.L04).toBeUndefined();
  });

  test('a held section is skipped while its text is the same', async () => {
    const state = await storedState();
    const hash = await hashSection('# Lesson 2\nblueberry');
    state.sections.L02 = { hash: 'old', failures: { hash, count: HOLD_AFTER } };
    const lines = [...LINES.slice(0, 3), 'blueberry', ...LINES.slice(4)];
    const plan = await planRun(docOf(lines), state, limitsOf(2));
    expect(plan.held).toEqual(['L02']);
    expect(plan.send).toEqual([]);
  });

  test('a held section is sent when its text changes', async () => {
    const state = await storedState();
    const hash = await hashSection('# Lesson 2\nblueberry');
    state.sections.L02 = { hash: 'old', failures: { hash, count: HOLD_AFTER } };
    state.sections.L03 = { hash: 'old', failures: { hash: await hashSection('# Lesson 3\nfig'), count: HOLD_AFTER - 1 } };
    const lines = [...LINES.slice(0, 3), 'cranberry', ...LINES.slice(4, 7), 'fig'];
    const plan = await planRun(docOf(lines), state, limitsOf(2));
    expect(plan.held).toEqual([]);
    expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([
      ['L02', 'changed'],
      ['L03', 'changed'],
    ]);
  });

  test('duplicate headings throw', async () => {
    await expect(planRun(docOf([...LINES, '# Lesson 1', 'again', '# HOMEWORK 1', 'again']), { sections: {} }, limitsOf(2))).rejects.toThrow(
      'duplicate section headings: L01, H01',
    );
  });

  test('a stored section absent from the doc stays in the state with the missing mark', async () => {
    const state = await storedState();
    state.sections.L09 = { notImported: true };
    const before = structuredClone(state);
    const plan = await planRun(docOf(LINES.slice(0, 4)), state, limitsOf(2));
    expect(plan.state).toEqual({
      sections: {
        L01: state.sections.L01,
        L02: state.sections.L02,
        H01: { ...state.sections.H01, missing: true },
        L03: { ...state.sections.L03, missing: true },
        L09: { notImported: true, missing: true },
      },
    });
    expect(plan.unchanged).toEqual(['L01', 'L02']);
    expect(state).toEqual(before);
  });

  test('the missing mark goes when the section returns', async () => {
    const state = await storedState();
    state.sections.L03 = { ...state.sections.L03, missing: true };
    state.sections.L09 = { notImported: true, missing: true };
    const plan = await planRun(docOf([...LINES, '# Lesson 9', 'grape']), state, limitsOf(2));
    expect(plan.state.sections.L03).toEqual({ hash: await hashSection('# Lesson 3\ndate') });
    expect(plan.state.sections.L09).toEqual({ notImported: true });
    expect(plan.unchanged).toContain('L03');
    expect(plan.notImported).toEqual(['L09']);
  });

  test('a section another source holds is skipped and listed', async () => {
    const state = await storedState();
    state.sections.L03 = { inOtherSource: true };
    const plan = await planRun(docOf([...LINES.slice(0, 7), 'fig']), state, limitsOf(2));
    expect(plan.inOtherSource).toEqual(['L03']);
    expect(plan.send).toEqual([]);
    expect(plan.state.sections.L03).toEqual({ inOtherSource: true });
  });

  test('a mark of another source absent from the doc gets no missing mark', async () => {
    const state = await storedState();
    state.sections.L09 = { inOtherSource: true };
    const plan = await planRun(docOf(LINES), state, limitsOf(2));
    expect(plan.state.sections.L09).toEqual({ inOtherSource: true });
    expect(plan.inOtherSource).toEqual([]);
  });

  test('a section another source holds is outside the first import', async () => {
    const plan = await planRun(docOf(LINES), { sections: { L03: { inOtherSource: true } } }, limitsOf(2));
    expect(plan.firstImport).toBe(true);
    expect(plan.send.map(({ section }) => section.id)).toEqual(['H01', 'L02']);
    expect(plan.notImported).toEqual(['L01']);
    expect(plan.inOtherSource).toEqual(['L03']);
    expect(plan.state).toEqual({ firstImport: true, sections: { L03: { inOtherSource: true }, L01: { notImported: true } } });
  });

  test('a source whose only states are marks of another source is a first import', () => {
    expect(isFirstImport({ sections: { L01: { inOtherSource: true }, L02: { inOtherSource: true } } })).toBe(true);
    expect(isFirstImport({ firstImport: true, sections: { L01: { inOtherSource: true }, L02: {} } })).toBe(true);
    expect(isFirstImport({ sections: { L01: { inOtherSource: true }, L02: { hash: 'h' } } })).toBe(false);
  });

  test('a copied state with the same hash is unchanged and drops the missing mark', async () => {
    const hash = await hashSection('# Lesson 3\ndate');
    const plan = await planRun(docOf(LINES), { sections: { L03: { hash, missing: true } } }, limitsOf(2));
    expect(plan.firstImport).toBe(false);
    expect(plan.unchanged).toEqual(['L03']);
    expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([
      ['L01', 'new'],
      ['L02', 'new'],
      ['H01', 'new'],
    ]);
    expect(plan.state.sections.L03).toEqual({ hash });
  });

  test('planRun keeps the batch record in the state', async () => {
    const batch: BatchRecord = {
      runId: 'run0',
      model: 'claude-sonnet-5-5',
      promptVersion: 2,
      submittedAt: '2026-11-25T10:00:00+01:00',
      batchId: 'msgbatch_1',
      sections: { L02: { hash: 'h', fields: { id: 'L02', kind: 'lesson', number: 2, title: 'Lesson 2', order: 2 }, change: 'changed' } },
    };
    const state = { ...(await storedState()), batch };
    const plan = await planRun(docOf(LINES), state, limitsOf(2));
    expect(plan.state.batch).toEqual(batch);
  });

  describe('short sections', () => {
    const CHANGED = [...LINES.slice(0, 3), 'blueberry', ...LINES.slice(4)];
    const limits = (shortSectionThreshold: number) => ({ firstImportSize: 2, shortSectionThreshold });

    test('a changed section under the threshold is skipped and keeps its hash', async () => {
      const state = await storedState();
      const clone = structuredClone(state);
      const plan = await planRun(docOf(CHANGED), state, limits(10));
      expect(plan.short).toEqual(['L02']);
      expect(plan.send).toEqual([]);
      expect(plan.state.sections.L02).toEqual({ hash: await hashSection('# Lesson 2\nbanana'), short: true });
      expect(state).toEqual(clone);
    });

    test('a changed section at the threshold is sent', async () => {
      const plan = await planRun(docOf(CHANGED), await storedState(), limits(9));
      expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([['L02', 'changed']]);
      expect(plan.short).toEqual([]);
    });

    test('a new short section is sent', async () => {
      const plan = await planRun(docOf([...LINES, '# Lesson 4', 'elderberry']), await storedState(), limits(100));
      expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([['L04', 'new']]);
      expect(plan.short).toEqual([]);
    });

    test('a short section drops its cleared failures', async () => {
      const hash = await hashSection('# Lesson 2\nbanana');
      const state: SourceState = { sections: { ...(await storedState()).sections, L02: { hash, failures: { hash: 'other', count: 2 } } } };
      const plan = await planRun(docOf(CHANGED), state, limits(10));
      expect(plan.state.sections.L02).toEqual({ hash, short: true });
    });

    test('the short mark goes when the section is unchanged', async () => {
      const hash = await hashSection('# Lesson 2\nbanana');
      const state: SourceState = { sections: { ...(await storedState()).sections, L02: { hash, short: true } } };
      const plan = await planRun(docOf(LINES), state, limits(10));
      expect(plan.unchanged).toContain('L02');
      expect(plan.state.sections.L02).toEqual({ hash });
    });

    test('the short mark goes when the section is sent', async () => {
      const hash = await hashSection('# Lesson 2\nbanana');
      const state: SourceState = { sections: { ...(await storedState()).sections, L02: { hash, short: true } } };
      const plan = await planRun(docOf(CHANGED), state, limits(0));
      expect(plan.send.map(({ section }) => section.id)).toEqual(['L02']);
      expect(plan.state.sections.L02).toEqual({ hash });
      expect(plan.state.sections.L02).not.toHaveProperty('short');
    });

    test('an emptied short section drops the mark', async () => {
      const hash = await hashSection('# Lesson 2\nbanana');
      const state: SourceState = { sections: { ...(await storedState()).sections, L02: { hash, short: true } } };
      const plan = await planRun(docOf([...LINES.slice(0, 3), ...LINES.slice(4)]), state, limits(10));
      expect(plan.empty).toEqual(['L02']);
      expect(plan.short).toEqual([]);
      expect(plan.state.sections.L02).toEqual({ hash });
    });
  });

  describe('regenerate marks', () => {
    const CHANGED = [...LINES.slice(0, 3), 'blueberry', ...LINES.slice(4)];
    const regenerating = (shortSectionThreshold = 0) => ({ firstImportSize: 2, shortSectionThreshold, regenerate: true });
    const marked = async (id: string, state: SectionState = {}): Promise<SourceState> => {
      const stored = await storedState();
      return { sections: { ...stored.sections, [id]: { ...stored.sections[id], ...state, regenerate: true } } };
    };

    test('a marked section with a matching hash is sent as changed', async () => {
      const plan = await planRun(docOf(LINES), await marked('L02'), regenerating());
      expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([['L02', 'changed']]);
      expect(plan.unchanged).toEqual(['L01', 'H01', 'L03']);
    });

    test('a marked short section with a changed hash is sent', async () => {
      const plan = await planRun(docOf(CHANGED), await marked('L02'), regenerating(10));
      expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([['L02', 'changed']]);
      expect(plan.short).toEqual([]);
    });

    test('a marked section that is held, not imported, empty or in another source is skipped as before', async () => {
      const hash = await hashSection('# Lesson 1\napple');
      const state: SourceState = {
        sections: {
          L01: { hash, regenerate: true, failures: { hash, count: HOLD_AFTER } },
          L02: { notImported: true, regenerate: true },
          H01: { hash: await hashSection('# HOMEWORK 1\ncherry'), regenerate: true },
          L03: { inOtherSource: true, regenerate: true },
        },
      };
      const lines = ['# Lesson 1', 'apple', '# Lesson 2', 'banana', '# HOMEWORK 1', '# Lesson 3', 'date'];
      const plan = await planRun(docOf(lines), state, regenerating());
      expect(plan.held).toEqual(['L01']);
      expect(plan.notImported).toEqual(['L02']);
      expect(plan.empty).toEqual(['H01']);
      expect(plan.inOtherSource).toEqual(['L03']);
      expect(plan.send).toEqual([]);
      for (const id of ['L01', 'L02', 'H01', 'L03']) expect(plan.state.sections[id]?.regenerate).toBe(true);
    });

    test('without the option a marked matching section is unchanged and keeps its mark', async () => {
      const plan = await planRun(docOf(LINES), await marked('L02'), { firstImportSize: 2, shortSectionThreshold: 0, regenerate: false });
      expect(plan.send).toEqual([]);
      expect(plan.unchanged).toContain('L02');
      expect(plan.state.sections.L02).toEqual({ hash: await hashSection('# Lesson 2\nbanana'), regenerate: true });
    });

    test('without the option a marked changed section is sent and keeps its mark until the write', async () => {
      const plan = await planRun(docOf(CHANGED), await marked('L02'), limitsOf(2));
      expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([['L02', 'changed']]);
      expect(plan.state.sections.L02).toEqual({ hash: await hashSection('# Lesson 2\nbanana'), regenerate: true });
    });

    test('a marked section missing from the Doc is marked missing and loses the mark', async () => {
      const plan = await planRun(docOf(LINES.slice(0, 2)), await marked('L02'), regenerating());
      expect(plan.state.sections.L02).toEqual({ hash: await hashSection('# Lesson 2\nbanana'), missing: true });
    });
  });
});

const lesson = lessonSchema.parse(lessonSeed);

const SETTINGS: PipelineSettings = {
  allowlist: ['claude-sonnet-5-5'],
  model: 'claude-sonnet-5-5',
  effort: 'medium',
  maxTokens: 32000,
  firstImportSize: 2,
  callTimeoutMs: 300000,
  pendingBatchLifetimeMs: 90_000_000,
  shortSectionThreshold: 0,
  resultRetentionMs: 2_505_600_000,
};

const CHANGED_L02 = [...LINES.slice(0, 3), 'blueberry', ...LINES.slice(4)];

const stubSend = (
  outcomeOf: (request: RunRequest) => Omit<SectionOutcome, 'id'> = () => ({ outcome: { kind: 'lesson', lesson, cleaned: false } }),
) => {
  const calls: Parameters<SendPort>[0][] = [];
  const send: SendPort = async (call) => {
    calls.push(call);
    return { ok: true, outcomes: call.requests.map((request) => ({ id: request.id, ...outcomeOf(request) })) };
  };
  return { calls, send };
};

const storedLesson = (hash: string): StoredLesson => ({ lesson, hash, promptVersion: 2 });

const inputOf = (overrides: Partial<RunInput> & Pick<RunInput, 'doc' | 'state' | 'send'>): RunInput => ({
  settings: SETTINGS,
  prompt: { version: 3, body: 'Build the lesson.' },
  profile: { firstName: 'Ada', nativeLanguage: 'Polish', level: 'B1', interests: ['music'] },
  date: '2026-11-25',
  runId: 'run1',
  learner: 'learner1',
  previous: () => storedLesson('stored'),
  ...overrides,
});

const okResult = (result: RunResult): Extract<RunResult, { ok: true }> => {
  if (!result.ok) throw new Error('the run was refused');
  return result;
};

const failWith =
  (outcome: Outcome): (() => Omit<SectionOutcome, 'id'>) =>
  () => ({ outcome });

describe('runSource', () => {
  test('an unchanged source sends nothing', async () => {
    const state = await storedState();
    const stub = stubSend();
    const result = okResult(await runSource(inputOf({ doc: docOf(LINES), state, send: stub.send })));
    expect(stub.calls).toEqual([]);
    expect(result.state).toEqual(state);
    expect(result.lessons).toEqual([]);
    expect(result.report).toEqual({
      firstImport: false,
      sent: [],
      unchanged: ['L01', 'L02', 'H01', 'L03'],
      empty: [],
      notImported: [],
      held: [],
      short: [],
      inOtherSource: [],
      failures: [],
      written: [],
      checks: { codeFields: { id: 0, kind: 0, number: 0, title: 0, order: 0 }, cleaned: 0 },
    });
  });

  test('a section another source holds sends no request and is listed', async () => {
    const stub = stubSend();
    const state = await storedState();
    state.sections.L02 = { inOtherSource: true };
    const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
    expect(stub.calls).toEqual([]);
    expect(result.report.inOtherSource).toEqual(['L02']);
    expect(result.report.notImported).toEqual([]);
    expect(result.state.sections.L02).toEqual({ inOtherSource: true });
  });

  test('a copied state with another hash sends the previous lesson', async () => {
    const stub = stubSend();
    const state: SourceState = { sections: { L02: { hash: await hashSection('# Lesson 2\nbanana'), missing: true } } };
    const previous = (sectionId: string) => (sectionId === 'L02' ? { lesson } : undefined);
    const doc = docOf(['# Lesson 2', 'blueberry']);
    const result = okResult(await runSource(inputOf({ doc, state, send: stub.send, previous })));
    const requests = stub.calls[0]?.requests ?? [];
    expect(requests.map(({ sectionId }) => sectionId)).toEqual(['L02']);
    expect(requests[0]?.context.previous).toEqual(lesson);
    expect(JSON.stringify(requests[0]?.call.messages)).toContain('Previous JSON');
    expect(stub.calls[0]?.budget).toBe('sync');
    expect(result.state.sections.L02).toEqual({ hash: await hashSection('# Lesson 2\nblueberry') });
  });

  test('a short section sends nothing and is listed', async () => {
    const stub = stubSend();
    const state = await storedState();
    const result = okResult(
      await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send, settings: { ...SETTINGS, shortSectionThreshold: 10 } })),
    );
    expect(stub.calls).toEqual([]);
    expect(result.report.short).toEqual(['L02']);
    expect(result.report.sent).toEqual([]);
    expect(result.state.sections.L02).toEqual({ hash: state.sections.L02?.hash, short: true });
  });

  test('the single path sends no marked section with a matching hash and keeps the mark', async () => {
    const stub = stubSend();
    const state = await storedState();
    state.sections.L02 = { ...state.sections.L02, regenerate: true };
    const result = okResult(await runSource(inputOf({ doc: docOf(LINES), state, send: stub.send })));
    expect(stub.calls).toEqual([]);
    expect(result.state.sections.L02).toEqual({ hash: state.sections.L02?.hash, regenerate: true });
  });

  test('a lesson write drops the mark', async () => {
    const stub = stubSend();
    const state = await storedState();
    state.sections.L02 = { ...state.sections.L02, regenerate: true };
    const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
    expect(result.report.written).toEqual(['L02']);
    expect(result.state.sections.L02).toEqual({ hash: await hashSection('# Lesson 2\nblueberry') });
  });

  test('a failure keeps the mark', async () => {
    const stub = stubSend(failWith({ kind: 'schema', paths: ['items'] }));
    const state = await storedState();
    state.sections.L02 = { ...state.sections.L02, regenerate: true };
    const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
    expect(result.state.sections.L02?.regenerate).toBe(true);
    expect(result.state.sections.L02?.failures?.count).toBe(1);
  });

  test('only new or changed sections reach a request', async () => {
    const stub = stubSend();
    const previous = (sectionId: string) => (sectionId === 'L02' ? storedLesson('stored') : undefined);
    const lines = [...CHANGED_L02, '# Lesson 4', 'elderberry'];
    const result = okResult(await runSource(inputOf({ doc: docOf(lines), state: await storedState(), send: stub.send, previous })));
    const requests = stub.calls[0]?.requests ?? [];
    expect(requests.map(({ id, sectionId }) => [id, sectionId])).toEqual([
      ['run1-L02', 'L02'],
      ['run1-L04', 'L04'],
    ]);
    expect(requests[0]?.hash).toBe(await hashSection('# Lesson 2\nblueberry'));
    expect(requests[0]?.context).toEqual({ fields: { id: 'L02', kind: 'lesson', number: 2, title: 'Lesson 2', order: 2 }, previous: lesson });
    expect(requests[1]?.context.previous).toBeNull();
    expect(requests[0]?.call.model).toBe('claude-sonnet-5-5');
    expect(JSON.stringify(requests[0]?.call.messages)).toContain('Previous JSON');
    expect(JSON.stringify(requests[1]?.call.messages)).not.toContain('Previous JSON');
    expect(result.report.sent).toEqual(['L02', 'L04']);
  });

  test('a new section with a stored lesson sends that lesson as the previous JSON', async () => {
    const stub = stubSend();
    const state = await storedState();
    const previous = (sectionId: string) => (sectionId === 'L04' ? storedLesson('stored') : undefined);
    const doc = docOf([...LINES, '# Lesson 4', 'elderberry']);
    okResult(await runSource(inputOf({ doc, state, send: stub.send, previous })));
    const requests = stub.calls[0]?.requests ?? [];
    expect(requests.map(({ sectionId }) => sectionId)).toEqual(['L04']);
    expect(requests[0]?.context.previous).toEqual(lesson);
    expect(JSON.stringify(requests[0]?.call.messages)).toContain('Previous JSON');
  });

  test('a new section with no stored lesson sends no previous JSON', async () => {
    const stub = stubSend();
    const doc = docOf([...LINES, '# Lesson 4', 'elderberry']);
    okResult(await runSource(inputOf({ doc, state: await storedState(), send: stub.send, previous: () => undefined })));
    const requests = stub.calls[0]?.requests ?? [];
    expect(requests[0]?.context.previous).toBeNull();
    expect(JSON.stringify(requests[0]?.call.messages)).not.toContain('Previous JSON');
  });

  test('a first import reserves on the first import budget', async () => {
    const stub = stubSend();
    const result = okResult(await runSource(inputOf({ doc: docOf(LINES), state: { sections: {} }, send: stub.send })));
    expect(stub.calls.map(({ learner, budget }) => [learner, budget])).toEqual([['learner1', 'firstImport']]);
    expect(result.report.firstImport).toBe(true);
    expect(result.report.notImported).toEqual(['L02', 'L01']);
    expect(result.state.sections.L02).toEqual({ notImported: true });
  });

  test('a first import whose sends all failed retries on the first import budget', async () => {
    const stub = stubSend(failWith({ kind: 'schema', paths: ['items'] }));
    const first = okResult(await runSource(inputOf({ doc: docOf(LINES), state: { sections: {} }, send: stub.send })));
    const second = okResult(await runSource(inputOf({ doc: docOf(LINES), state: first.state, send: stub.send })));
    expect(stub.calls.map(({ budget }) => budget)).toEqual(['firstImport', 'firstImport']);
    expect(second.report.sent).toEqual(['L03', 'H01']);
  });

  test('a first import with only API failures retries on the first import budget', async () => {
    const stub = stubSend(failWith({ kind: 'api', type: 'overloaded_error' }));
    const first = okResult(await runSource(inputOf({ doc: docOf(LINES), state: { sections: {} }, send: stub.send })));
    await runSource(inputOf({ doc: docOf(LINES), state: first.state, send: stub.send }));
    expect(stub.calls.map(({ budget }) => budget)).toEqual(['firstImport', 'firstImport']);
  });

  test('a later run reserves on the sync budget', async () => {
    const stub = stubSend();
    await runSource(inputOf({ doc: docOf(CHANGED_L02), state: await storedState(), send: stub.send }));
    expect(stub.calls.map(({ budget }) => budget)).toEqual(['sync']);
  });

  test('a refused reservation returns the remaining budget and keeps the state', async () => {
    const send: SendPort = async () => ({ ok: false, remaining: 0.25, outcomes: [] });
    const state: SourceState = { sections: {} };
    const result = await runSource(inputOf({ doc: docOf(LINES), state, send }));
    if (result.ok || 'error' in result || 'pending' in result) throw new Error('the run was not refused');
    expect(result.remaining).toBe(0.25);
    expect(result.lessons).toEqual([]);
    expect(result.report.sent).toEqual([]);
    expect(result.state).toEqual({ firstImport: true, sections: { L02: { notImported: true }, L01: { notImported: true } } });
    expect(state).toEqual({ sections: {} });
  });

  test('a refusal keeps the lessons of the finished calls', async () => {
    const state = await storedState();
    const lines = ['# Lesson 1', 'apricot', '# Lesson 2', 'blueberry', '# HOMEWORK 1', 'cherry', '# Lesson 3', 'date'];
    const send: SendPort = async ({ requests }) => ({
      ok: false,
      remaining: 0.1,
      outcomes: requests.slice(0, 1).map(({ id }) => ({ id, outcome: { kind: 'lesson', lesson, cleaned: false } })),
    });
    const result = await runSource(inputOf({ doc: docOf(lines), state, send }));
    if (result.ok || 'error' in result || 'pending' in result) throw new Error('the run was not refused');
    const hash = await hashSection('# Lesson 1\napricot');
    expect(result.remaining).toBe(0.1);
    expect(result.lessons).toEqual([{ sectionId: 'L01', stored: { lesson, hash, promptVersion: 3 } }]);
    expect(result.state.sections.L01).toEqual({ hash });
    expect(result.state.sections.L02).toEqual(state.sections.L02);
    expect(result.report.sent).toEqual(['L01']);
    expect(result.report.written).toEqual(['L01']);
  });

  test('an error from the request path keeps the lessons of the finished calls', async () => {
    const state = await storedState();
    const lines = ['# Lesson 1', 'apricot', '# Lesson 2', 'blueberry', '# HOMEWORK 1', 'cherry', '# Lesson 3', 'date'];
    const error = new Error('store down');
    const send: SendPort = async ({ requests }) => ({
      ok: false,
      error,
      outcomes: requests.slice(0, 1).map(({ id }) => ({ id, outcome: { kind: 'lesson', lesson, cleaned: false } })),
    });
    const result = await runSource(inputOf({ doc: docOf(lines), state, send }));
    if (result.ok) throw new Error('the run did not stop');
    const hash = await hashSection('# Lesson 1\napricot');
    expect('error' in result && result.error === error).toBe(true);
    expect(result.lessons).toEqual([{ sectionId: 'L01', stored: { lesson, hash, promptVersion: 3 } }]);
    expect(result.state.sections.L01).toEqual({ hash });
    expect(result.state.sections.L02).toEqual(state.sections.L02);
    expect(result.report.sent).toEqual(['L01']);
    expect(result.report.written).toEqual(['L01']);
  });

  test('a passing lesson is written with its hash and the prompt version', async () => {
    const state = await storedState();
    state.sections.L02 = { hash: state.sections.L02?.hash ?? '', failures: { hash: 'other', count: 2 } };
    const before = structuredClone(state);
    const stub = stubSend(() => ({ outcome: { kind: 'lesson', lesson, cleaned: true }, differed: ['title'] }));
    const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
    const hash = await hashSection('# Lesson 2\nblueberry');
    expect(result.lessons).toEqual([{ sectionId: 'L02', stored: { lesson, hash, promptVersion: 3 } }]);
    expect(result.state.sections.L02).toEqual({ hash });
    expect(result.report.written).toEqual(['L02']);
    expect(result.report.failures).toEqual([]);
    expect(result.report.checks).toEqual({ codeFields: { id: 0, kind: 0, number: 0, title: 1, order: 0 }, cleaned: 1 });
    expect(state).toEqual(before);
  });

  test('a failure keeps the stored hash and records its class', async () => {
    const state = await storedState();
    const stub = stubSend(failWith({ kind: 'refusal', category: 'cyber' }));
    const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
    expect(result.state.sections.L02).toEqual({
      hash: state.sections.L02?.hash,
      failures: { hash: await hashSection('# Lesson 2\nblueberry'), count: 1, class: 'refusal' },
    });
    expect(result.report.failures).toEqual([{ sectionId: 'L02', kind: 'refusal' }]);
    expect(result.report.written).toEqual([]);
    expect(result.lessons).toEqual([]);
  });

  test('a section that fails in 3 runs in a row is held', async () => {
    const stub = stubSend(failWith({ kind: 'schema', paths: ['items'] }));
    let state = await storedState();
    const held: string[][] = [];
    for (let run = 0; run < HOLD_AFTER; run += 1) {
      const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
      state = result.state;
      held.push(result.report.held);
    }
    expect(held).toEqual([[], [], ['L02']]);
    expect(state.sections.L02?.failures?.count).toBe(HOLD_AFTER);
    const fourth = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
    expect(stub.calls).toHaveLength(HOLD_AFTER);
    expect(fourth.report.held).toEqual(['L02']);
    expect(fourth.report.sent).toEqual([]);
  });

  test('a new section that fails in 3 runs in a row is held without a hash', async () => {
    const stub = stubSend(failWith({ kind: 'schema', paths: ['items'] }));
    const lines = [...LINES, '# Lesson 4', 'elderberry'];
    let state = await storedState();
    const runs: [string[], string[]][] = [];
    for (let run = 0; run < HOLD_AFTER; run += 1) {
      const result = okResult(await runSource(inputOf({ doc: docOf(lines), state, send: stub.send })));
      state = result.state;
      runs.push([result.report.sent, result.report.held]);
    }
    expect(runs).toEqual([
      [['L04'], []],
      [['L04'], []],
      [['L04'], ['L04']],
    ]);
    expect(state.sections.L04).toEqual({ failures: { hash: await hashSection('# Lesson 4\nelderberry'), count: HOLD_AFTER, class: 'schema' } });
    const fourth = okResult(await runSource(inputOf({ doc: docOf(lines), state, send: stub.send })));
    expect(stub.calls).toHaveLength(HOLD_AFTER);
    expect(fourth.report.sent).toEqual([]);
    expect(fourth.report.held).toEqual(['L04']);
  });

  test('a held section whose text changes is sent and its count restarts', async () => {
    const state = await storedState();
    const oldHash = state.sections.L02?.hash ?? '';
    state.sections.L02 = { hash: oldHash, failures: { hash: await hashSection('# Lesson 2\nblueberry'), count: HOLD_AFTER } };
    const stub = stubSend(failWith({ kind: 'truncated', outputTokens: 32000, thinkingTokens: 100 }));
    const lines = [...LINES.slice(0, 3), 'cranberry', ...LINES.slice(4)];
    const result = okResult(await runSource(inputOf({ doc: docOf(lines), state, send: stub.send })));
    expect(result.report.sent).toEqual(['L02']);
    expect(result.report.held).toEqual([]);
    expect(result.state.sections.L02).toEqual({
      hash: oldHash,
      failures: { hash: await hashSection('# Lesson 2\ncranberry'), count: 1, class: 'truncated' },
    });
  });

  test('a different text clears the failures of a section', async () => {
    const state = await storedState();
    const hash = state.sections.L02?.hash ?? '';
    state.sections.L02 = { hash, failures: { hash: await hashSection('# Lesson 2\nblueberry'), count: HOLD_AFTER } };
    const before = structuredClone(state);
    const stub = stubSend();
    const first = okResult(await runSource(inputOf({ doc: docOf(LINES), state, send: stub.send })));
    expect(first.state.sections.L02).toEqual({ hash });
    expect(first.report.unchanged).toContain('L02');
    expect(state).toEqual(before);
    const second = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state: first.state, send: stub.send })));
    expect(second.report.sent).toEqual(['L02']);
    expect(second.report.held).toEqual([]);
  });

  test('three API failures in a row hold nothing', async () => {
    const stub = stubSend(failWith({ kind: 'api', type: 'overloaded_error' }));
    const start = await storedState();
    let state = start;
    for (let run = 0; run < HOLD_AFTER; run += 1) {
      const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
      expect(result.report.failures).toEqual([{ sectionId: 'L02', kind: 'api' }]);
      expect(result.report.held).toEqual([]);
      state = result.state;
    }
    expect(state).toEqual(start);
    await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send }));
    expect(stub.calls).toHaveLength(HOLD_AFTER + 1);
  });

  test('three timeouts in a row hold the section', async () => {
    const stub = stubSend(failWith(timedOut));
    let state = await storedState();
    const held: string[][] = [];
    for (let run = 0; run < HOLD_AFTER; run += 1) {
      const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
      expect(result.report.failures).toEqual([{ sectionId: 'L02', kind: 'api' }]);
      state = result.state;
      held.push(result.report.held);
    }
    expect(held).toEqual([[], [], ['L02']]);
    expect(state.sections.L02?.failures?.count).toBe(HOLD_AFTER);
    const fourth = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stub.send })));
    expect(stub.calls).toHaveLength(HOLD_AFTER);
    expect(fourth.report.sent).toEqual([]);
  });

  test.each([
    ['refusal', { kind: 'refusal', category: 'cyber' }],
    ['truncated', { kind: 'truncated', outputTokens: 32000, thinkingTokens: 100 }],
    ['stopped', { kind: 'stopped', stopReason: 'pause_turn' }],
    ['schema', { kind: 'schema', paths: ['items'] }],
    ['api', timedOut],
  ] as [string, Outcome][])('a %s failure is stored with its class on the section state', async (kind, outcome) => {
    const stub = stubSend(failWith(outcome));
    const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state: await storedState(), send: stub.send })));
    expect(result.state.sections.L02?.failures).toEqual({ hash: await hashSection('# Lesson 2\nblueberry'), count: 1, class: kind });
  });

  test('a later failure of the same text replaces the class', async () => {
    let state = await storedState();
    for (const outcome of [
      { kind: 'schema', paths: ['items'] },
      { kind: 'refusal', category: 'cyber' },
    ] as Outcome[]) {
      state = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stubSend(failWith(outcome)).send }))).state;
    }
    expect(state.sections.L02?.failures).toEqual({ hash: await hashSection('# Lesson 2\nblueberry'), count: 2, class: 'refusal' });
  });

  test('a held section keeps the class of its last failure', async () => {
    let state = await storedState();
    for (const outcome of [
      { kind: 'schema', paths: ['items'] },
      { kind: 'schema', paths: ['items'] },
      { kind: 'refusal', category: 'cyber' },
    ] as Outcome[]) {
      state = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stubSend(failWith(outcome)).send }))).state;
    }
    const held = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state, send: stubSend().send })));
    expect(held.report.held).toEqual(['L02']);
    expect(held.state.sections.L02?.failures).toEqual({ hash: await hashSection('# Lesson 2\nblueberry'), count: HOLD_AFTER, class: 'refusal' });
  });

  test('an API failure other than a timeout stores no class', async () => {
    const start = await storedState();
    const stub = stubSend(failWith({ kind: 'api', type: 'overloaded_error' }));
    const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state: start, send: stub.send })));
    expect(result.state).toEqual(start);
  });

  test('a changed section without a stored lesson throws', async () => {
    const stub = stubSend();
    const input = inputOf({ doc: docOf(CHANGED_L02), state: await storedState(), send: stub.send, previous: () => undefined });
    await expect(runSource(input)).rejects.toThrow('no stored lesson for the changed section "L02"');
    expect(stub.calls).toEqual([]);
  });

  test('a model outside the allowlist sends no request', async () => {
    const stub = stubSend();
    const settings = { ...SETTINGS, model: 'claude-opus-5-5' };
    const input = inputOf({ doc: docOf(CHANGED_L02), state: await storedState(), send: stub.send, settings });
    await expect(runSource(input)).rejects.toThrow('the model "claude-opus-5-5" is not in the allowlist');
    expect(stub.calls).toEqual([]);
  });

  test('a run stopped at the deadline keeps the stored state of the unsent sections', async () => {
    const state = await storedState();
    const lines = ['# Lesson 1', 'apricot', '# Lesson 2', 'blueberry', '# HOMEWORK 1', 'cherry', '# Lesson 3', 'date'];
    const send: SendPort = async ({ requests }) => ({
      ok: true,
      stopped: true,
      outcomes: requests.slice(0, 1).map(({ id }) => ({ id, outcome: { kind: 'lesson', lesson, cleaned: false } })),
    });
    const result = okResult(await runSource(inputOf({ doc: docOf(lines), state, send })));
    expect(result.report.sent).toEqual(['L01']);
    expect(result.report.written).toEqual(['L01']);
    expect(result.state.sections.L01).toEqual({ hash: await hashSection('# Lesson 1\napricot') });
    expect(result.state.sections.L02).toEqual(state.sections.L02);
    expect(result.report.stopped).toBe(true);
  });

  test('a run stopped before its first request reports the stop with nothing sent', async () => {
    const send: SendPort = async () => ({ ok: true, stopped: true, outcomes: [] });
    const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state: await storedState(), send })));
    expect(result.report.sent).toEqual([]);
    expect(result.report.written).toEqual([]);
    expect(result.report.stopped).toBe(true);
  });

  test('a run that sends every request reports no stop', async () => {
    const result = okResult(await runSource(inputOf({ doc: docOf(CHANGED_L02), state: await storedState(), send: stubSend().send })));
    expect(result.report.stopped).toBeUndefined();
  });

  test('a request with no outcome throws', async () => {
    const send: SendPort = async () => ({ ok: true, outcomes: [] });
    const input = inputOf({ doc: docOf(CHANGED_L02), state: await storedState(), send });
    await expect(runSource(input)).rejects.toThrow('no outcome for the request "run1-L02"');
  });
});
