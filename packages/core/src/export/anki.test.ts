import { describe, expect, test } from 'vitest';
import { itemKey } from '../entry/key.ts';
import type { Lesson } from '../lesson/schema.ts';
import type { Word } from '../store/words.ts';
import { ankiText } from './anki.ts';

type Item = Lesson['items'][number];
type Part = Pick<Lesson, 'id' | 'items'>;

const HEADERS = ['#separator:tab', '#html:true', '#deck:RepENtitor', '#tags column:3'];

const vocab = (patch: Partial<Extract<Item, { kind: 'vocab' }>> = {}): Item => ({
  id: 'L03-v01',
  kind: 'vocab',
  native: 'NATIVE: to rent',
  en: 'to rent',
  accept: ['to rent'],
  alt: [],
  context: 'We rent a flat.',
  note: 'regular verb',
  tags: ['housing'],
  source: 'tutor',
  ...patch,
});

const correction = (patch: Partial<Extract<Item, { kind: 'correction' }>> = {}): Item => ({
  id: 'L03-c01',
  kind: 'correction',
  native: 'NATIVE: I have lived here for a year.',
  full: 'I have lived here for a year.',
  answer: 'have lived',
  accept: ['have lived'],
  alt: [],
  note: 'present perfect',
  tags: [],
  source: 'homework',
  ...patch,
});

const word = (patch: Partial<Word> = {}): Word => ({
  native: 'NATIVE: window',
  en: 'window',
  example: 'Open the window.',
  note: 'noun',
  accept: [],
  at: 1,
  ...patch,
});

const lesson = (...items: Item[]): Part => ({ id: 'L03', items });

const body = (text: string): string[] => text.split('\n').slice(4, -1);

const cells = (line: string | undefined): string[] => line?.split('\t') ?? [];

describe('ankiText', () => {
  test('starts with the four header lines and ends with a line feed', () => {
    const text = ankiText([lesson(vocab())], [], new Set());
    expect(text.split('\n').slice(0, 4)).toEqual(HEADERS);
    expect(text.endsWith('\n')).toBe(true);
    expect(body(text)).toHaveLength(1);
  });

  test('gives only the headers with no lessons and no words', () => {
    expect(ankiText([], [], new Set())).toBe(`${HEADERS.join('\n')}\n`);
  });

  test('writes a vocab line with the bold answer, context, note and tags', () => {
    const [line] = body(ankiText([lesson(vocab())], [], new Set()));
    expect(line).toBe(
      'NATIVE: to rent\t<b>to rent</b><br>We rent a flat.<br><small>regular verb</small>\trepentitor::L03 type::vocab source::tutor tag::housing',
    );
  });

  test('adds the cloze to the front of a correction', () => {
    const [line] = body(ankiText([lesson(correction({ cloze: 'I ___ here for a year.' }))], [], new Set()));
    expect(line).toBe(
      'NATIVE: I have lived here for a year.<br>I ___ here for a year.\t<b>have lived</b><br>I have lived here for a year.<br><small>present perfect</small>\trepentitor::L03 type::correction source::homework',
    );
  });

  test('adds the wrong sentence to the front of a correction', () => {
    const item = correction({ wrong: 'I live here for a year.' });
    const [line] = body(ankiText([lesson(item)], [], new Set()));
    expect(cells(line)[0]).toBe('NATIVE: I have lived here for a year.<br>I live here for a year.');
  });

  test('adds no note markup for an empty note', () => {
    const [line] = body(ankiText([lesson(correction({ cloze: 'I ___ here for a year.', note: '' }))], [], new Set()));
    expect(cells(line)[1]).toBe('<b>have lived</b><br>I have lived here for a year.');
  });

  test('writes an own word line with the example in the context slot', () => {
    const [line] = body(ankiText([], [word()], new Set()));
    expect(line).toBe('NATIVE: window\t<b>window</b><br>Open the window.<br><small>noun</small>\trepentitor::own type::vocab source::own');
  });

  test('adds no break for an empty example', () => {
    const [line] = body(ankiText([], [word({ example: '' })], new Set()));
    expect(cells(line)[1]).toBe('<b>window</b><br><small>noun</small>');
  });

  test('adds no break for a vocab item without a context', () => {
    const item: Item = {
      id: 'L03-v02',
      kind: 'vocab',
      native: 'NATIVE: to rent',
      en: 'to rent',
      accept: ['to rent'],
      alt: [],
      note: 'regular verb',
      tags: [],
      source: 'tutor',
    };
    const [line] = body(ankiText([lesson(item)], [], new Set()));
    expect(cells(line)[1]).toBe('<b>to rent</b><br><small>regular verb</small>');
  });

  test('escapes the five characters in the front and the back', () => {
    const item = vocab({ native: `a & b < c > "d" 'e'`, en: `&<>"'`, context: '<i>x</i>', note: '"q"' });
    const [line] = body(ankiText([lesson(item)], [], new Set()));
    expect(cells(line)[0]).toBe('a &amp; b &lt; c &gt; &quot;d&quot; &#39;e&#39;');
    expect(cells(line)[1]).toBe('<b>&amp;&lt;&gt;&quot;&#39;</b><br>&lt;i&gt;x&lt;/i&gt;<br><small>&quot;q&quot;</small>');
  });

  test('turns each run of tabs and line breaks into one space and trims each part', () => {
    const item = vocab({ native: ' a\t\tb\r\nc ', en: 'd\ne', context: '\tf\r\rg', note: 'h\t\ti ' });
    const own = word({ native: 'x\ty', en: 'z\nw', example: 'e\te', note: 'n\tn' });
    const [itemLine, ownLine] = body(ankiText([lesson(item)], [own], new Set()));
    expect(cells(itemLine)).toHaveLength(3);
    expect(cells(itemLine).slice(0, 2)).toEqual(['a b c', '<b>d e</b><br>f g<br><small>h i</small>']);
    expect(cells(ownLine)).toHaveLength(3);
    expect(cells(ownLine).slice(0, 2)).toEqual(['x y', '<b>z w</b><br>e e<br><small>n n</small>']);
  });

  test('writes one tag per lesson tag without escaping', () => {
    const item = vocab({ tags: ['a<b', 'e'] });
    const [line] = body(ankiText([lesson(item)], [], new Set()));
    expect(cells(line)[2]).toBe('repentitor::L03 type::vocab source::tutor tag::a<b tag::e');
  });

  test('joins the words of a lesson tag into one Anki tag', () => {
    const item = vocab({ tags: ['phrasal verb', ' c \t\r\n d ', 'e\u00a0f\u3000g'] });
    const [line] = body(ankiText([lesson(item)], [], new Set()));
    expect(cells(line)[2]?.split(' ')).toEqual(['repentitor::L03', 'type::vocab', 'source::tutor', 'tag::phrasal_verb', 'tag::c_d', 'tag::e_f_g']);
  });

  test('leaves out a removed item and keeps the others of its lesson', () => {
    const items = [vocab({ id: 'L03-v01', native: 'one' }), vocab({ id: 'L03-v02', native: 'two' }), correction({ cloze: 'I ___ here for a year.' })];
    const lines = body(ankiText([lesson(...items)], [], new Set([itemKey('L03', 'L03-v01')])));
    expect(lines.map((line) => cells(line)[0])).toEqual(['two', 'NATIVE: I have lived here for a year.<br>I ___ here for a year.']);
  });

  test('lists the lessons in the given order, then the own words', () => {
    const older: Part = { id: 'L02', items: [vocab({ id: 'L02-v01', native: 'older' })] };
    const lines = body(ankiText([lesson(vocab({ native: 'newer' })), older], [word({ native: 'w1' }), word({ native: 'w2' })], new Set()));
    expect(lines.map((line) => cells(line)[0])).toEqual(['newer', 'older', 'w1', 'w2']);
  });
});
