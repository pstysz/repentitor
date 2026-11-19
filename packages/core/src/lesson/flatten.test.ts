import { describe, expect, test } from 'vitest';
import fixture from '../../../../seed/doc-flatten.json' with { type: 'json' };
import { flattenDoc, type GoogleDoc } from './flatten.ts';
import { splitSections } from './split.ts';

type Block = GoogleDoc['body']['content'][number];
type Paragraph = NonNullable<Block['paragraph']>;
type Element = Paragraph['elements'][number];

const run = (content: string, bold?: boolean): Element => ({ textRun: { content, textStyle: bold === undefined ? {} : { bold } } });

const paragraph = (elements: Element[], namedStyleType?: string, bullet?: Paragraph['bullet']): Block => ({
  paragraph: { elements, paragraphStyle: namedStyleType === undefined ? {} : { namedStyleType }, ...(bullet && { bullet }) },
});

const line = (text: string, namedStyleType?: string): Block => paragraph([run(`${text}\n`)], namedStyleType);

const cell = (...content: Block[]) => ({ content });

const flat = (...content: Block[]): string => flattenDoc({ body: { content } });

describe('flattenDoc', () => {
  test('flattens the fixture to its expected text', () => {
    expect(flattenDoc(fixture.doc)).toBe(fixture.text.join('\n'));
  });

  test('gives text that splits into the fixture sections', () => {
    const result = splitSections(flattenDoc(fixture.doc));
    expect(result.sections.map((s) => s.id)).toEqual(fixture.sections);
    expect(result.duplicates).toEqual([]);
  });

  test('flattens the blocks of the body in order', () => {
    expect(flat(line('First'), line('Second'))).toBe('First\nSecond\n');
  });

  test('gives nothing for a section break', () => {
    expect(flat({ sectionBreak: {} }, line('Text'), { sectionBreak: {} })).toBe('Text\n');
  });

  test('ends a paragraph with one newline', () => {
    expect(flat(paragraph([run('Alex '), run('reads.\n')]))).toBe('Alex reads.\n');
  });

  test('gives an empty line for an empty paragraph', () => {
    expect(flat(line(''), line('Text'))).toBe('\nText\n');
  });

  test('gives an empty line for an empty heading or list paragraph', () => {
    expect(flat(line('', 'TITLE'), paragraph([run('\n')], 'NORMAL_TEXT', { listId: 'list', nestingLevel: 1 }))).toBe('\n\n');
  });

  test('keeps the prefix of a whitespace-only paragraph', () => {
    expect(flat(line(' ', 'HEADING_2'), paragraph([run('\t\n')], 'NORMAL_TEXT', { listId: 'list' }))).toBe('##  \n- \t\n');
  });

  test('keeps a paragraph without a final newline', () => {
    expect(flat(paragraph([run('No newline')]))).toBe('No newline\n');
  });

  test('turns a soft line break into a newline', () => {
    expect(flat(line('One\u000bTwo'))).toBe('One\nTwo\n');
  });

  test('keeps a soft line break at the end of a paragraph', () => {
    expect(flat(line('One\u000b'))).toBe('One\n\n');
  });

  test('keeps a tab', () => {
    expect(flat(line('word\tmeaning'))).toBe('word\tmeaning\n');
  });

  test('prefixes TITLE and HEADING_1 with one hash', () => {
    expect(flat(line('Lesson 1', 'TITLE'), line('HOMEWORK 1', 'HEADING_1'))).toBe('# Lesson 1\n# HOMEWORK 1\n');
  });

  test('prefixes HEADING_2 to HEADING_6 with as many hashes as the level', () => {
    const headings = [2, 3, 4, 5, 6].map((level) => line('Topic', `HEADING_${level}`));
    expect(flat(...headings)).toBe('## Topic\n### Topic\n#### Topic\n##### Topic\n###### Topic\n');
  });

  test('gives no prefix for other named styles', () => {
    expect(flat(line('Normal', 'NORMAL_TEXT'), line('Subtitle', 'SUBTITLE'), line('Unstyled'))).toBe('Normal\nSubtitle\nUnstyled\n');
  });

  test('indents a list paragraph two spaces per nesting level', () => {
    const item = (text: string, nestingLevel?: number) =>
      paragraph([run(`${text}\n`)], 'NORMAL_TEXT', { listId: 'list', ...(nestingLevel === undefined ? {} : { nestingLevel }) });
    expect(flat(item('Zero'), item('Zero again', 0), item('One', 1), item('Two', 2))).toBe('- Zero\n- Zero again\n  - One\n    - Two\n');
  });

  test('puts the heading prefix after the list marker', () => {
    const item = paragraph([run('Greetings\n')], 'HEADING_2', { listId: 'list', nestingLevel: 1 });
    expect(flat(item)).toBe('  - ## Greetings\n');
  });

  test('wraps bold text in markers', () => {
    expect(flat(paragraph([run('I '), run('wake', true), run(' early.\n', false)]))).toBe('I **wake** early.\n');
  });

  test('wraps adjacent bold runs in one pair of markers', () => {
    expect(flat(paragraph([run('a', true), run('b', true), run('\n')]))).toBe('**ab**\n');
  });

  test('wraps bold text per line across a soft line break', () => {
    expect(flat(paragraph([run('a\u000b', true), run('b\n')]))).toBe('**a**\nb\n');
    expect(flat(paragraph([run('a\u000bb', true), run('\n')]))).toBe('**a**\n**b**\n');
  });

  test('wraps a bold final run without its final newline', () => {
    expect(flat(paragraph([run('Plain '), run('bold\n', true)]))).toBe('Plain **bold**\n');
  });

  test('keeps the whitespace of bold text outside the markers', () => {
    expect(flat(paragraph([run('The meeting is'), run(' on ', true), run('Friday.\n')]))).toBe('The meeting is **on** Friday.\n');
  });

  test('keeps whitespace-only bold text plain', () => {
    expect(flat(paragraph([run('Two'), run(' \t ', true), run('words.\n')]))).toBe('Two \t words.\n');
  });

  test('puts no bold markers in a heading', () => {
    expect(flat(paragraph([run('Lesson ', true), run('1\n', true)], 'TITLE'))).toBe('# Lesson 1\n');
    expect(flat(paragraph([run('Phrases\n', true)], 'HEADING_3', { listId: 'list' }))).toBe('- ### Phrases\n');
  });

  test('ignores other text styles and gives the text of a link', () => {
    const styled = [
      { textRun: { content: 'italic ', textStyle: { italic: true } } },
      { textRun: { content: 'link\n', textStyle: { link: { url: 'https://example.com' }, underline: true } } },
    ] as unknown as Element[];
    expect(flat(paragraph(styled))).toBe('italic link\n');
  });

  test('gives three dashes for a horizontal rule', () => {
    expect(flat(paragraph([{ horizontalRule: {} }, run('\n')]))).toBe('---\n');
  });

  test('gives nothing for an inline object', () => {
    expect(flat(paragraph([run('A picture'), { inlineObjectElement: { inlineObjectId: 'object' } }, run('.\n')]))).toBe('A picture.\n');
  });

  test('gives one line per table row', () => {
    const table: Block = {
      table: {
        tableRows: [{ tableCells: [cell(line('Word')), cell(line('Meaning'))] }, { tableCells: [cell(line('commute')), cell(line('travel'))] }],
      },
    };
    expect(flat(table, line('After'))).toBe('| Word | Meaning |\n| commute | travel |\nAfter\n');
  });

  test('joins the paragraphs of a table cell with a space', () => {
    const table: Block = { table: { tableRows: [{ tableCells: [cell(line('travel to work'), line('every day'))] }] } };
    expect(flat(table)).toBe('| travel to work every day |\n');
  });

  test('replaces the newlines of a nested table in a cell with spaces', () => {
    const inner: Block = { table: { tableRows: [{ tableCells: [cell(line('a'))] }, { tableCells: [cell(line('b'))] }] } };
    const table: Block = { table: { tableRows: [{ tableCells: [cell(inner)] }] } };
    expect(flat(table)).toBe('| | a | | b | |\n');
  });

  test('gives nothing for other elements', () => {
    const others = [{ pageBreak: {} }, { footnoteReference: { footnoteId: 'note' } }, { columnBreak: {} }] as unknown as Element[];
    expect(flat(paragraph([run('Text'), ...others, run('.\n')]))).toBe('Text.\n');
    expect(flat({ tableOfContents: { content: [] } } as unknown as Block, line('Text'))).toBe('Text\n');
  });
});
