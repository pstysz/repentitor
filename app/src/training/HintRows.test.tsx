import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageProvider.tsx';
import { HintRows } from './HintRows.tsx';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const rows = (pattern: string | undefined, used = false, spent = false) => (
  <LanguageProvider>
    <HintRows
      step={pattern === undefined ? undefined : { pattern, hints: 'initials' }}
      used={used}
      availability={{ status: 'on' }}
      description={undefined}
      spent={spent}
      noteId="note"
    />
  </LanguageProvider>
);

const show = (pattern: string | undefined, language = 'en-US') => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language]);
  return render(rows(pattern));
};

const wait = (ms = 300): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

const lettersRegion = (): HTMLElement => screen.getAllByRole('status')[0] as HTMLElement;

const spoken = (region: Element): string => {
  const copy = region.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return copy.textContent ?? '';
};

test.each([
  ['h___ l____', 'Letters, h, 3 blanks, next word, l, 4 blanks'],
  ["d____'_", "Letters, d, 4 blanks, ', 1 blank"],
  ['a', 'Letters, a'],
  ['w___-_____, y__', 'Letters, w, 3 blanks, -, 5 blanks, ,, next word, y, 2 blanks'],
  ['I w___ f___ h___.', 'Letters, I, next word, w, 3 blanks, next word, f, 3 blanks, next word, h, 3 blanks, .'],
])('the pattern %s is spoken as %s', (pattern, text) => {
  show(pattern);
  wait();
  expect(spoken(lettersRegion())).toBe(text);
});

test.each([
  ['h___ l____', 'Litery, h, 3 puste miejsca, następne słowo, l, 4 puste miejsca'],
  ["d____'_", "Litery, d, 4 puste miejsca, ', 1 puste miejsce"],
  ['1_ m______', 'Litery, 1, 1 puste miejsce, następne słowo, m, 6 pustych miejsc'],
])('in Polish the pattern %s is spoken as %s', (pattern, text) => {
  show(pattern, 'pl');
  wait();
  expect(spoken(lettersRegion())).toBe(text);
});

test('the letters and the punctuation are English and the words are not', () => {
  show("d____'_ w__", 'pl');
  const english = Array.from(lettersRegion().querySelectorAll('[lang="en"]:not([aria-hidden="true"])'), (part) => part.textContent);
  expect(english).toEqual(['d', "'", 'w']);
});

test('the region is empty before the first step and then holds its text', () => {
  const { rerender } = show(undefined);
  const region = lettersRegion();
  expect(region.textContent).toBe('');
  rerender(rows('h___'));
  wait();
  expect(lettersRegion()).toBe(region);
  expect(spoken(region)).toBe('Letters, h, 3 blanks');
});

test('a later step puts a new line in the same region', () => {
  const { rerender } = show('h___');
  const region = lettersRegion();
  const line = region.firstElementChild;
  rerender(rows('h__e'));
  wait();
  expect(lettersRegion()).toBe(region);
  expect(region.firstElementChild).not.toBe(line);
  expect(spoken(region)).toBe('Letters, h, 2 blanks, e');
});

test('each line is exposed 300 ms after it appears, also after the next step', () => {
  const { rerender } = show('h___');
  expect(spoken(lettersRegion())).toBe('');
  wait(299);
  expect(spoken(lettersRegion())).toBe('');
  wait(1);
  expect(spoken(lettersRegion())).toBe('Letters, h, 3 blanks');
  rerender(rows('h__e'));
  expect(spoken(lettersRegion())).toBe('');
  wait();
  expect(spoken(lettersRegion())).toBe('Letters, h, 2 blanks, e');
});

test('an empty pattern puts the note in the region with no label', () => {
  show('');
  expect(spoken(lettersRegion())).toBe('');
  wait();
  expect(spoken(lettersRegion())).toBe('No word to add. Change the word order or the form.');
  expect(screen.queryByText('Letters')).toBeNull();
});

test('the used note is in the second region and is exposed 300 ms after it appears', () => {
  const { rerender } = show('h');
  const region = screen.getAllByRole('status')[1] as HTMLElement;
  rerender(rows('h', true, true));
  wait(299);
  expect(region.textContent).toBe('Letter hints are used up.');
  expect(spoken(region)).toBe('');
  wait(1);
  expect(spoken(region)).toBe('Letter hints are used up.');
});

test('the visible row is hidden from a screen reader and keeps one box per character', () => {
  const { container } = show('h___ l_');
  const boxes = Array.from(container.querySelectorAll('[data-slot]'));
  expect(boxes.map((box) => box.textContent)).toEqual(['h', '', '', '', '', 'l', '']);
  expect(boxes[0]?.parentElement?.getAttribute('aria-hidden')).toBe('true');
  expect(screen.queryByRole('img')).toBeNull();
});
