import type { EntryState } from '@repentitor/core/srs/state';
import { DAY } from '@repentitor/core/srs/time';
import type { LessonDoc } from '@repentitor/core/store/lesson';
import { progressPath } from '@repentitor/core/store/paths';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest';
import { App } from '../App.tsx';
import type { LearnerData, LearnerPort } from '../learner/port.ts';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';

const NOW = Date.parse('2026-12-04T12:00:00+01:00');
const LINE = 'You often miss this task lately.';
const BUTTON_HEIGHT = 44;

const layout = { buttonTop: 100, rowTop: 600 };

const rectOf = (top: number, height: number): DOMRect =>
  ({ x: 0, y: top, top, bottom: top + height, left: 0, right: 320, width: 320, height, toJSON: () => ({}) }) as DOMRect;

let rects: MockInstance<() => DOMRect>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  layout.buttonTop = 100;
  layout.rowTop = 600;
  rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.tagName === 'BUTTON' && this.textContent === 'Mark as tricky') return rectOf(layout.buttonTop, BUTTON_HEIGHT);
    if ([...this.children].some((child) => child.tagName === 'BUTTON' && child.textContent === 'Next')) return rectOf(layout.rowTop, BUTTON_HEIGHT);
    return rectOf(0, 0);
  });
});

afterEach(() => {
  rects.mockRestore();
  vi.useRealTimers();
});

const wrongAt = (t: number): EntryState['recent'][number] => ({ t, o: 'wrong' });

const reviewed = (wrongs: number): EntryState => ({
  state: 2,
  scheduleStatus: 'review',
  stability: 2,
  stabilityFast: 2,
  difficulty: 5,
  scheduledDays: 2,
  learningStep: 0,
  reps: 3,
  lapses: 0,
  lastReviewAt: NOW - 3 * DAY,
  dueAt: NOW - DAY,
  v: 1,
  recent: Array.from({ length: wrongs }, (_, i) => wrongAt(NOW - (5 - i) * DAY)),
  hard: null,
});

const getUp: LessonDoc['items'][number] = {
  id: 'v1',
  kind: 'vocab',
  native: 'wstawać',
  en: 'get up',
  accept: ['get up'],
  alt: [],
  context: 'I GET UP at seven.',
  note: '',
  tags: [],
  source: 'tutor',
};

const lesson: LessonDoc = {
  schemaVersion: 1,
  id: 'L03',
  kind: 'lesson',
  number: 3,
  title: 'Lesson 3',
  topic: 'Future plans',
  date: '2026-01-12',
  dateApprox: false,
  order: 3,
  items: [getUp],
  grammar: [],
  exercises: [],
  updatedAt: 1,
};

const dataOf = (state: EntryState): LearnerData => ({
  lessons: { L03: lesson },
  progress: { L03: { schemaVersion: 1, updatedAt: null, items: { v1: state }, exercises: {} } },
  words: {},
  removed: {},
  stats: {},
});

const hardWrites = (port: LearnerPort): unknown[] =>
  vi
    .mocked(port.write)
    .mock.calls.flatMap(([ops]) => ops.filter((op) => op.path === progressPath('learner-1', 'L03')).flatMap((op) => op.fields))
    .flatMap(({ path, value }) => (path.join('.') === 'items.v1.hard' && value.kind === 'value' ? [value.value] : []));

async function startSession(state: EntryState): Promise<{ port: LearnerPort; user: UserEvent }> {
  history.replaceState(null, '', '#/review');
  const port = fakeLearner({ status: 'fresh', data: dataOf(state) });
  render(<App learner={port} auth={signedIn} profile={fakeProfile({ status: 'present', data: presentData })} />);
  const start = screen.getByRole<HTMLButtonElement>('button', { name: 'Start' });
  await waitFor(() => expect(start.disabled).toBe(false));
  const user = userEvent.setup();
  await user.click(start);
  return { port, user };
}

const answerWrong = async (user: UserEvent): Promise<void> => {
  await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'go out{Enter}');
};

const suggestionButton = (): HTMLElement => screen.getByRole('button', { name: 'Mark as tricky' });

describe('Hard entry suggestion after 3 or more mistakes, with a decline', () => {
  test.skip('the third wrong answer shows the suggestion between the plate and the correct answer', async () => {
    const { user } = await startSession(reviewed(1));
    await answerWrong(user);
    expect(screen.queryByText(LINE)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await answerWrong(user);
    const line = screen.getByText(LINE);
    const band = screen.getByRole('region', { name: 'Not quite' });
    const plate = band.firstElementChild as Element;
    const answer = screen.getByText(/Correct answer/);
    expect(band.contains(line)).toBe(true);
    expect(plate.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.compareDocumentPosition(suggestionButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(suggestionButton().compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test.skip('the status text announces the suggestion after the verdict and drops it after a mark', async () => {
    const { user } = await startSession(reviewed(2));
    await answerWrong(user);
    const statuses = (): string[] => screen.getAllByRole('status').map((each) => each.textContent ?? '');
    expect(statuses()).toContain(`Not quite ${LINE}`);
    await user.click(suggestionButton());
    expect(statuses()).toContain('Not quite');
    expect(statuses()).not.toContain(`Not quite ${LINE}`);
  });

  test.skip('the suggestion button marks the entry, closes the suggestion and leaves Next without a decline', async () => {
    const { port, user } = await startSession(reviewed(2));
    await answerWrong(user);
    await user.click(suggestionButton());
    expect(hardWrites(port)).toEqual([{ state: 'hard', at: NOW, auto: false }]);
    expect(screen.queryByText(LINE)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(hardWrites(port)).toEqual([{ state: 'hard', at: NOW, auto: false }]);
  });

  test.skip('a mark from More closes a seen suggestion and Next writes no decline', async () => {
    const { port, user } = await startSession(reviewed(2));
    await answerWrong(user);
    expect(screen.getByText(LINE)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mark as tricky' }));
    expect(screen.queryByText(LINE)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(hardWrites(port)).toEqual([{ state: 'hard', at: NOW, auto: false }]);
  });

  test.skip('Next declines when the whole button sat above the action row when the suggestion showed', async () => {
    const { port, user } = await startSession(reviewed(2));
    await answerWrong(user);
    expect(screen.getByText(LINE)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(hardWrites(port)).toEqual([{ state: 'off', at: NOW, auto: false }]);
  });

  test.skip('Remove this task in More after a seen suggestion writes no decline', async () => {
    const { port, user } = await startSession(reviewed(2));
    await answerWrong(user);
    expect(screen.getByText(LINE)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove this task' }));
    expect(hardWrites(port)).toEqual([]);
  });

  test.skip('Next writes nothing while the button sat past the viewport bottom above the row, and a later scroll into view makes Next decline', async () => {
    layout.buttonTop = window.innerHeight - BUTTON_HEIGHT / 2;
    layout.rowTop = window.innerHeight + BUTTON_HEIGHT;
    const { port, user } = await startSession(reviewed(2));
    await answerWrong(user);
    expect(screen.getByText(LINE)).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(hardWrites(port)).toEqual([]);
    const afterUnmount = rects.mock.calls.length;
    fireEvent.scroll(window);
    expect(rects.mock.calls.length).toBe(afterUnmount);

    await answerWrong(user);
    expect(screen.getByText(LINE)).toBeDefined();
    fireEvent.scroll(window);
    expect(hardWrites(port)).toEqual([]);
    layout.buttonTop = 100;
    layout.rowTop = 600;
    fireEvent.scroll(screen.getByText(LINE));
    const afterSeen = rects.mock.calls.length;
    fireEvent.scroll(window);
    fireEvent(window, new Event('resize'));
    expect(rects.mock.calls.length).toBe(afterSeen);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(hardWrites(port)).toEqual([{ state: 'off', at: NOW, auto: false }]);
  });

  test.skip('a button above the viewport top is not seen, and a resize that brings it into view makes Next decline', async () => {
    layout.buttonTop = -20;
    const { port, user } = await startSession(reviewed(2));
    await answerWrong(user);
    fireEvent.scroll(window);
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(hardWrites(port)).toEqual([]);
    await answerWrong(user);
    expect(screen.getByText(LINE)).toBeDefined();
    fireEvent.scroll(window);
    layout.buttonTop = 100;
    fireEvent(window, new Event('resize'));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(hardWrites(port)).toEqual([{ state: 'off', at: NOW, auto: false }]);
  });
});
