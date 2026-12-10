import type { docs_v1 } from '@googleapis/docs';
import { describe, expect, test } from 'vitest';
import { readDoc } from '../grant/read-doc.ts';
import { docRead } from './doc-read.ts';

const heading = (text: string): docs_v1.Schema$StructuralElement => ({
  paragraph: { elements: [{ textRun: { content: `${text}\n`, textStyle: {} } }], paragraphStyle: { namedStyleType: 'HEADING_1' } },
});

const line = (text: string): docs_v1.Schema$StructuralElement => ({
  paragraph: { elements: [{ textRun: { content: `${text}\n`, textStyle: {} } }], paragraphStyle: { namedStyleType: 'NORMAL_TEXT' } },
});

const document = (title: string | undefined, ...content: docs_v1.Schema$StructuralElement[]): docs_v1.Schema$Document => ({
  ...(title === undefined ? {} : { title }),
  body: { content: [{ sectionBreak: {} }, ...content] },
});

describe('docRead', () => {
  test('a Doc gives its title, text and section ids', () => {
    const result = docRead({ document: document('English', heading('Lesson 1'), line('hello'), heading('HOMEWORK 1'), line('write')) });
    expect(result).toMatchObject({ ok: true, title: 'English', ids: ['L01', 'H01'] });
    if (!result.ok) throw new Error('expected a Doc');
    expect(result.text).toContain('# Lesson 1');
    expect(result.sections.map(({ id }) => id)).toEqual(['L01', 'H01']);
    expect(result.doc.body.content).toHaveLength(5);
  });

  test('a Doc without a title gives no title', () => {
    const result = docRead({ document: document(undefined, heading('Lesson 1'), line('hello')) });
    expect(result).toMatchObject({ ok: true, title: undefined });
  });

  test('a failed call gives readError with its status', () => {
    expect(docRead({ status: 404 })).toEqual({ ok: false, failure: { case: 'readError', status: 404 } });
  });

  test.each(['none', 'refused'] as const)('a grant that is %s gives readError 401', async (grant) => {
    const read = await readDoc({ grantToken: async () => grant, docs: () => ({ documents: { get: async () => ({ data: {} }) } }) }, 'uid-1', 'doc-1');
    expect(docRead(read)).toEqual({ ok: false, failure: { case: 'readError', status: 401 } });
  });

  test('a body of whitespace gives emptyBody', () => {
    expect(docRead({ document: document('English', line('   '), line('')) })).toEqual({ ok: false, failure: { case: 'emptyBody' } });
  });

  test('a Doc without a body gives emptyBody', () => {
    expect(docRead({ document: { title: 'English' } })).toEqual({ ok: false, failure: { case: 'emptyBody' } });
  });

  test('a text without a section heading gives noSections', () => {
    expect(docRead({ document: document('English', heading('Notes'), line('hello')) })).toEqual({ ok: false, failure: { case: 'noSections' } });
  });

  test('a repeated heading gives duplicateHeadings before noSections', () => {
    expect(docRead({ document: document('English', heading('Lesson 1'), line('a'), heading('Lesson 1'), line('b')) })).toEqual({
      ok: false,
      failure: { case: 'duplicateHeadings' },
    });
  });
});
