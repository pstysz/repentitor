import { describe, expect, test } from 'vitest';
import source from '../../../../seed/source.json' with { type: 'json' };
import { splitSections } from '../index.ts';

const text = source.lines.join('\n');

describe('splitSections', () => {
  test('splits the source fixture into sections', () => {
    const result = splitSections(text);
    expect(result.sections.map((s) => s.id)).toEqual(['L01', 'H01', 'L02', 'L03']);
    expect(result.sections.map((s) => s.kind)).toEqual(['lesson', 'homework', 'lesson', 'lesson']);
    expect(result.sections.map((s) => s.number)).toEqual([1, 1, 2, 3]);
    expect(result.sections.map((s) => s.chars)).toEqual([88, 59, 0, 31]);
    expect(result.duplicates).toEqual([]);
  });

  test('keeps the heading line and strips the section text', () => {
    const { sections } = splitSections(text);
    expect(sections[0]?.text).toBe('# Lesson 1\nPresent Simple and daily routines.\nI WAKE UP at seven every day.\nShe WORKS in an office.');
    expect(sections[2]?.text).toBe('# Lesson 2');
  });

  test('returns text before the first heading as the preamble', () => {
    expect(splitSections(text).preamble).toBe('Notes for the synthetic learner.');
  });

  test('treats \\r\\n and \\r as \\n', () => {
    const expected = splitSections(text);
    expect(splitSections(source.lines.join('\r\n'))).toEqual(expected);
    expect(splitSections(source.lines.join('\r'))).toEqual(expected);
  });

  test('keeps \\v inside a line', () => {
    const { sections } = splitSections('# Lesson 1\nA\vB');
    expect(sections).toHaveLength(1);
    expect(sections[0]?.text).toBe('# Lesson 1\nA\vB');
  });

  test('pads the number to two digits', () => {
    expect(splitSections('# Lesson 7').sections[0]?.id).toBe('L07');
    expect(splitSections('# HOMEWORK 12').sections[0]?.id).toBe('H12');
    const padded = splitSections('# Lesson 007').sections[0];
    expect(padded?.id).toBe('L07');
    expect(padded?.number).toBe(7);
  });

  test('matches headings case-sensitively', () => {
    for (const heading of ['# lesson 1', '# Homework 1']) {
      const result = splitSections(heading);
      expect(result.sections).toEqual([]);
      expect(result.preamble).toBe(heading);
    }
  });

  test('strips like Python str.strip', () => {
    expect(splitSections('# Lesson 1\nA\u001c\u0085').sections[0]?.text).toBe('# Lesson 1\nA');
    expect(splitSections('# Lesson 1\nA\ufeff').sections[0]?.text).toBe('# Lesson 1\nA\ufeff');
  });

  test('reports repeated ids with no sections', () => {
    const result = splitSections('# Lesson 1\nA\n# Lesson 1\nB');
    expect(result.sections).toEqual([]);
    expect(result.duplicates).toEqual(['L01']);
  });

  test('returns no sections without a heading', () => {
    expect(splitSections('Free notes.')).toEqual({
      sections: [],
      preamble: 'Free notes.',
      duplicates: [],
    });
  });
});
