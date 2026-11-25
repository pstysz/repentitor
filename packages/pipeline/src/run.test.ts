import type { GoogleDoc } from '@repentitor/core/lesson/flatten';
import { hashSection } from '@repentitor/core/lesson/hash';
import { describe, expect, test } from 'vitest';
import { HOLD_AFTER, planRun, type SourceState } from './run.ts';

const docOf = (lines: string[]): GoogleDoc => ({
  body: {
    content: lines.map((line) => ({
      paragraph: { elements: [{ textRun: { content: `${line}\n`, textStyle: {} } }], paragraphStyle: {} },
    })),
  },
});

const LINES = ['# Lesson 1', 'apple', '# Lesson 2', 'banana', '# HOMEWORK 1', 'cherry', '# Lesson 3', 'date'];

const hashesOf = async (texts: Record<string, string>): Promise<SourceState> => {
  const sections: SourceState['sections'] = {};
  for (const [id, text] of Object.entries(texts)) sections[id] = { hash: await hashSection(text) };
  return { sections };
};

const storedState = (): Promise<SourceState> =>
  hashesOf({ L01: '# Lesson 1\napple', L02: '# Lesson 2\nbanana', H01: '# HOMEWORK 1\ncherry', L03: '# Lesson 3\ndate' });

describe('planRun', () => {
  test('an unchanged source plans nothing to send', async () => {
    const plan = await planRun(docOf(LINES), await storedState(), 2);
    expect(plan.firstImport).toBe(false);
    expect(plan.send).toEqual([]);
    expect(plan.unchanged).toEqual(['L01', 'L02', 'H01', 'L03']);
  });

  test('only new or changed sections are sent', async () => {
    const lines = [...LINES.slice(0, 3), 'blueberry', ...LINES.slice(4), '# Lesson 4', 'elderberry'];
    const plan = await planRun(docOf(lines), await storedState(), 2);
    expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([
      ['L02', 'changed'],
      ['L04', 'new'],
    ]);
    expect(plan.send[0]?.hash).toBe(await hashSection('# Lesson 2\nblueberry'));
    expect(plan.send[1]?.fields).toEqual({ id: 'L04', kind: 'lesson', number: 4, title: 'Lesson 4', order: 4 });
    expect(plan.unchanged).toEqual(['L01', 'H01', 'L03']);
  });

  test('a first import takes the sections with the highest order', async () => {
    const plan = await planRun(docOf(LINES), { sections: {} }, 2);
    expect(plan.firstImport).toBe(true);
    expect(plan.send.map(({ fields, change }) => [fields.id, fields.order, change])).toEqual([
      ['L03', 3, 'new'],
      ['H01', 2.5, 'new'],
    ]);
    expect(plan.notImported).toEqual(['L02', 'L01']);
    expect(plan.state).toEqual({ sections: { L02: { notImported: true }, L01: { notImported: true } } });
  });

  test('a legacy source without hashes is not a first import', async () => {
    const plan = await planRun(docOf(LINES.slice(0, 6)), { sections: { L01: {}, H01: {} } }, 1);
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
    const plan = await planRun(docOf(lines), state, 2);
    expect(plan.notImported).toEqual(['L01']);
    expect(plan.send).toEqual([]);
    expect(plan.state.sections.L01).toEqual({ notImported: true });
  });

  test('an empty section is skipped and counted', async () => {
    const lines = [...LINES, '# Lesson 4'];
    const first = await planRun(docOf(lines), { sections: {} }, 10);
    expect(first.empty).toEqual(['L04']);
    expect(first.send.map(({ section }) => section.id)).toEqual(['L03', 'H01', 'L02', 'L01']);
    expect(first.state.sections.L04).toBeUndefined();
    const later = await planRun(docOf(lines), await storedState(), 10);
    expect(later.empty).toEqual(['L04']);
    expect(later.send).toEqual([]);
    expect(later.state.sections.L04).toBeUndefined();
  });

  test('a held section is skipped while its text is the same', async () => {
    const state = await storedState();
    const hash = await hashSection('# Lesson 2\nblueberry');
    state.sections.L02 = { hash: 'old', failures: { hash, count: HOLD_AFTER } };
    const lines = [...LINES.slice(0, 3), 'blueberry', ...LINES.slice(4)];
    const plan = await planRun(docOf(lines), state, 2);
    expect(plan.held).toEqual(['L02']);
    expect(plan.send).toEqual([]);
  });

  test('a held section is sent when its text changes', async () => {
    const state = await storedState();
    const hash = await hashSection('# Lesson 2\nblueberry');
    state.sections.L02 = { hash: 'old', failures: { hash, count: HOLD_AFTER } };
    state.sections.L03 = { hash: 'old', failures: { hash: await hashSection('# Lesson 3\nfig'), count: HOLD_AFTER - 1 } };
    const lines = [...LINES.slice(0, 3), 'cranberry', ...LINES.slice(4, 7), 'fig'];
    const plan = await planRun(docOf(lines), state, 2);
    expect(plan.held).toEqual([]);
    expect(plan.send.map(({ section, change }) => [section.id, change])).toEqual([
      ['L02', 'changed'],
      ['L03', 'changed'],
    ]);
  });

  test('duplicate headings throw', async () => {
    await expect(planRun(docOf([...LINES, '# Lesson 1', 'again', '# HOMEWORK 1', 'again']), { sections: {} }, 2)).rejects.toThrow(
      'duplicate section headings: L01, H01',
    );
  });

  test('a stored section missing from the doc stays in the state', async () => {
    const state = await storedState();
    state.sections.L09 = { notImported: true };
    const plan = await planRun(docOf(LINES.slice(0, 4)), state, 2);
    expect(plan.state).toEqual(state);
    expect(plan.unchanged).toEqual(['L01', 'L02']);
  });
});
