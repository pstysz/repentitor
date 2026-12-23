import { itemKey } from '../entry/key.ts';
import type { Lesson } from '../lesson/schema.ts';
import type { Word } from '../store/words.ts';

const HEADERS = ['#separator:tab', '#html:true', '#deck:RepENtitor', '#tags column:3'];

const clean = (text: string): string => text.replace(/[\t\r\n]+/g, ' ').trim();

const html = (text: string): string =>
  clean(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const front = (native: string, extra?: string): string => [html(native), html(extra ?? '')].filter(Boolean).join('<br>');

const back = (answer: string, context: string, note: string): string => {
  const noteHtml = html(note);
  return [`<b>${html(answer)}</b>`, html(context), noteHtml && `<small>${noteHtml}</small>`].filter(Boolean).join('<br>');
};

const lessonTag = (tag: string): string => `tag::${tag.trim().replace(/\s+/g, '_')}`;

const line = (frontHtml: string, backHtml: string, tags: readonly string[]): string => `${frontHtml}\t${backHtml}\t${tags.map(clean).join(' ')}`;

const itemLine = (lessonId: string, item: Lesson['items'][number]): string => {
  const tags = [`repentitor::${lessonId}`, `type::${item.kind}`, `source::${item.source}`, ...item.tags.map(lessonTag)];
  if (item.kind === 'vocab') return line(front(item.native), back(item.en, item.context ?? '', item.note), tags);
  return line(front(item.native, item.cloze ?? item.wrong), back(item.answer, item.full, item.note), tags);
};

const wordLine = (word: Word): string =>
  line(front(word.native), back(word.en, word.example, word.note), ['repentitor::own', 'type::vocab', 'source::own']);

export const ankiText = (lessons: readonly Pick<Lesson, 'id' | 'items'>[], words: readonly Word[], removed: ReadonlySet<string>): string => {
  const items = lessons.flatMap((lesson) =>
    lesson.items.filter((item) => !removed.has(itemKey(lesson.id, item.id))).map((item) => itemLine(lesson.id, item)),
  );
  return `${[...HEADERS, ...items, ...words.map(wordLine)].join('\n')}\n`;
};
