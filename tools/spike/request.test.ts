import { readFileSync } from 'node:fs';
import { splitSections } from '@repentitor/core/lesson/split';
import { describe, expect, test } from 'vitest';
import { applyCodeFields, type CodeFields, codeFields } from './request.ts';

const seedSections = () => {
  const { lines } = JSON.parse(readFileSync(new URL('../../seed/source.json', import.meta.url), 'utf8')) as { lines: string[] };
  return splitSections(lines.join('\n')).sections;
};

const sectionsOf = (text: string) => splitSections(text).sections;

const fields: CodeFields = { id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 };

describe('codeFields', () => {
  test('codeFields sets the fields of the first seed lesson', () => {
    expect(codeFields(seedSections(), 0)).toStrictEqual({ id: 'L01', kind: 'lesson', number: 1, title: 'Lesson 1', order: 1 });
  });

  test('codeFields places the seed homework half a step after its lesson', () => {
    expect(codeFields(seedSections(), 1)).toStrictEqual({ id: 'H01', kind: 'homework', number: 1, title: 'Homework 1', order: 1.5 });
  });

  test('codeFields orders the later seed lessons by their number', () => {
    const sections = seedSections();
    expect(codeFields(sections, 2).order).toBe(2);
    expect(codeFields(sections, 3).order).toBe(3);
  });

  test('codeFields adds a tenth for each earlier homework after the same lesson', () => {
    const sections = sectionsOf('# Lesson 4\na\n# HOMEWORK 4\nb\n# HOMEWORK 5\nc\n# HOMEWORK 6\nd');
    expect([1, 2, 3].map((index) => codeFields(sections, index).order)).toStrictEqual([4.5, 4.6, 4.7]);
  });

  test('codeFields orders a homework before any lesson at 0.5', () => {
    expect(codeFields(sectionsOf('# HOMEWORK 1\na\n# Lesson 1\nb'), 0)).toStrictEqual({
      id: 'H01',
      kind: 'homework',
      number: 1,
      title: 'Homework 1',
      order: 0.5,
    });
  });
});

describe('applyCodeFields', () => {
  test('applyCodeFields reports no difference when the output matches and keeps other keys', () => {
    const output = { ...fields, date: '2026-01-12', items: [] };
    expect(applyCodeFields(output, fields)).toStrictEqual({ lesson: output, differed: [] });
  });

  test('applyCodeFields replaces a string number and a wrong order', () => {
    const { lesson, differed } = applyCodeFields({ ...fields, number: '1', order: 2 }, fields);
    expect(lesson).toStrictEqual(fields);
    expect(differed).toStrictEqual(['number', 'order']);
  });

  test('applyCodeFields sets a missing title and counts it', () => {
    const { title: _title, ...output } = fields;
    const { lesson, differed } = applyCodeFields(output, fields);
    expect(lesson.title).toBe('Lesson 1');
    expect(differed).toStrictEqual(['title']);
  });

  test('applyCodeFields does not mutate the output', () => {
    const output = { ...fields, number: '1' };
    applyCodeFields(output, fields);
    expect(output).toStrictEqual({ ...fields, number: '1' });
  });
});
