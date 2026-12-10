import { flattenDoc, type GoogleDoc } from '@repentitor/core/lesson/flatten';
import { splitSections } from '@repentitor/core/lesson/split';
import type { ReadDoc } from '../grant/read-doc.ts';

type DocFailure = { case: 'readError'; status: number } | { case: 'emptyBody' } | { case: 'noSections' } | { case: 'duplicateHeadings' };

export type DocCase = DocFailure['case'];

export type DocRead =
  | {
      ok: true;
      doc: GoogleDoc;
      title: string | undefined;
      text: string;
      sections: ReturnType<typeof splitSections>['sections'];
      ids: string[];
    }
  | { ok: false; failure: DocFailure };

const failed = (failure: DocFailure): DocRead => ({ ok: false, failure });

export const docRead = (read: ReadDoc): DocRead => {
  if ('status' in read) return failed({ case: 'readError', status: read.status });
  const { document } = read;
  const content = document.body?.content;
  const doc = content === undefined ? undefined : ({ body: { content } } as GoogleDoc);
  const text = doc === undefined ? '' : flattenDoc(doc);
  if (doc === undefined || text.trim() === '') return failed({ case: 'emptyBody' });
  const { sections, duplicates } = splitSections(text);
  if (duplicates.length > 0) return failed({ case: 'duplicateHeadings' });
  if (sections.length === 0) return failed({ case: 'noSections' });
  return { ok: true, doc, title: document.title ?? undefined, text, sections, ids: sections.map(({ id }) => id) };
};
