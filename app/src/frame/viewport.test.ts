import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pinViewport } from './viewport.ts';

type FakeViewport = EventTarget & { height: number; offsetTop: number; scale: number };

const fullHeight = 874;
const root = document.documentElement;

let viewport: FakeViewport;
let scrollTo: ReturnType<typeof vi.fn>;
let win: Window;
let cleanup: () => void = () => {};

const layoutHeight = (height: number): void => {
  Object.defineProperty(root, 'clientHeight', { configurable: true, value: height });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  layoutHeight(fullHeight);
  viewport = Object.assign(new EventTarget(), { height: fullHeight, offsetTop: 0, scale: 1 });
  scrollTo = vi.fn();
  win = {
    document,
    innerHeight: fullHeight,
    visualViewport: viewport,
    performance: { now: () => Date.now() },
    requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 16),
    cancelAnimationFrame: clearTimeout,
    setTimeout,
    scrollTo,
  } as unknown as Window;
});

afterEach(() => {
  cleanup();
  cleanup = () => {};
  root.removeAttribute('style');
  delete root.dataset.keyboard;
  Reflect.deleteProperty(root, 'clientHeight');
  document.body.replaceChildren();
  vi.useRealTimers();
});

const resize = (height: number, offsetTop = 0, scale = 1): void => {
  Object.assign(viewport, { height, offsetTop, scale });
  viewport.dispatchEvent(new Event('resize'));
  vi.advanceTimersByTime(100);
};

const openKeyboard = (): void => resize(500, 30);

const field = (): HTMLInputElement & { scrollIntoView: ReturnType<typeof vi.fn> } => {
  const input = Object.assign(document.createElement('input'), { scrollIntoView: vi.fn() });
  document.body.append(input);
  return input;
};

const expectUnpinned = (): void => {
  expect(root.style.getPropertyValue('--app-top')).toBe('');
  expect(root.style.getPropertyValue('--app-h')).toBe('');
  expect(root.hasAttribute('data-keyboard')).toBe(false);
};

test('pins the root to the visible area while the keyboard is open', () => {
  cleanup = pinViewport(win);
  openKeyboard();
  expect(root.style.getPropertyValue('--app-top')).toBe('30px');
  expect(root.style.getPropertyValue('--app-h')).toBe('500px');
  expect(root.hasAttribute('data-keyboard')).toBe(true);
});

test('pins the root when iOS pans the page and the inner height shrinks with it', () => {
  layoutHeight(647);
  cleanup = pinViewport(win);
  Object.assign(win, { innerHeight: 473 });
  resize(344, 174.5);
  expect(root.style.getPropertyValue('--app-top')).toBe('174.5px');
  expect(root.style.getPropertyValue('--app-h')).toBe('344px');
  expect(root.hasAttribute('data-keyboard')).toBe(true);
});

test('unpins the root and scrolls the page to the top when the keyboard closes', () => {
  cleanup = pinViewport(win);
  openKeyboard();
  resize(fullHeight);
  expectUnpinned();
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
});

test('ignores pinch zoom', () => {
  cleanup = pinViewport(win);
  resize(437, 0, 2);
  expectUnpinned();
});

test('scrolls the focused field into view when the keyboard opens', () => {
  cleanup = pinViewport(win);
  const input = field();
  input.focus();
  openKeyboard();
  expect(input.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
});

test('stops revealing the field after the keyboard has settled', () => {
  cleanup = pinViewport(win);
  const input = field();
  input.focus();
  openKeyboard();
  vi.advanceTimersByTime(600);
  input.scrollIntoView.mockClear();
  viewport.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(100);
  expect(input.scrollIntoView).not.toHaveBeenCalled();
});

test('reveals a newly focused field while the keyboard stays open', () => {
  cleanup = pinViewport(win);
  const first = field();
  first.focus();
  openKeyboard();
  vi.advanceTimersByTime(600);
  const second = field();
  second.focus();
  vi.advanceTimersByTime(100);
  expect(second.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
});

type Scrollable<T extends HTMLElement> = T & { scrollIntoView: ReturnType<typeof vi.fn> };

const view = (insideMain: boolean): { input: Scrollable<HTMLInputElement>; row: Scrollable<HTMLDivElement> } => {
  const input = Object.assign(document.createElement('input'), { scrollIntoView: vi.fn() });
  const row = Object.assign(document.createElement('div'), { scrollIntoView: vi.fn() });
  row.dataset.reveal = '';
  const main = document.createElement('main');
  main.append(row);
  if (insideMain) main.prepend(input);
  else document.body.append(input);
  document.body.append(main);
  return { input, row };
};

test('scrolls the marked row into view before the focused field', () => {
  cleanup = pinViewport(win);
  const { input, row } = view(true);
  input.focus();
  openKeyboard();
  expect(row.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  expect(input.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  const rowCall = row.scrollIntoView.mock.invocationCallOrder[0] ?? Infinity;
  const inputCall = input.scrollIntoView.mock.invocationCallOrder[0] ?? 0;
  expect(rowCall).toBeLessThan(inputCall);
});

test('leaves the marked row of a view that does not hold the focused field', () => {
  cleanup = pinViewport(win);
  const { input, row } = view(false);
  input.focus();
  openKeyboard();
  expect(input.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  expect(row.scrollIntoView).not.toHaveBeenCalled();
});

const openDialog = (role: string): { input: Scrollable<HTMLInputElement>; row: Scrollable<HTMLDivElement> } => {
  const { input, row } = view(false);
  const dialog = document.createElement('div');
  dialog.setAttribute('role', role);
  dialog.append(input);
  document.body.append(dialog);
  return { input, row };
};

test.each(['dialog', 'alertdialog'])('scrolls the marked row of an open %s into view before the focused field', (role) => {
  cleanup = pinViewport(win);
  const { input, row } = openDialog(role);
  input.parentElement?.append(row);
  input.focus();
  openKeyboard();
  expect(row.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  expect(input.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  const rowCall = row.scrollIntoView.mock.invocationCallOrder[0] ?? Infinity;
  const inputCall = input.scrollIntoView.mock.invocationCallOrder[0] ?? 0;
  expect(rowCall).toBeLessThan(inputCall);
});

test('leaves the marked row of the view behind a dialog that holds the focused field', () => {
  cleanup = pinViewport(win);
  const { input, row } = openDialog('alertdialog');
  input.focus();
  openKeyboard();
  expect(input.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  expect(row.scrollIntoView).not.toHaveBeenCalled();
});

const form = (role: string, count: number): { inputs: HTMLInputElement[]; order: string[] } => {
  const order: string[] = [];
  const track = (element: HTMLElement, name: string): void => {
    Object.assign(element, { scrollIntoView: () => order.push(name) });
  };
  const container = document.createElement(role === 'main' ? 'main' : 'div');
  if (role !== 'main') container.setAttribute('role', role);
  const inputs = Array.from({ length: count }, (_, index) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.id = `field-${index + 1}`;
    label.htmlFor = input.id;
    track(label, `label ${index + 1}`);
    track(input, `field ${index + 1}`);
    container.append(label, input);
    return input;
  });
  const row = document.createElement('div');
  row.dataset.reveal = '';
  track(row, 'row');
  container.append(row);
  document.body.append(container);
  return { inputs, order };
};

test.each(['dialog', 'alertdialog'])('lets the action row of a %s yield to the fields around the focused one and to its label', (role) => {
  cleanup = pinViewport(win);
  const { inputs, order } = form(role, 3);
  openKeyboard();
  vi.advanceTimersByTime(600);
  order.length = 0;
  inputs[1]?.focus();
  vi.advanceTimersByTime(20);
  expect(order).toEqual(['row', 'label 1', 'field 1', 'label 3', 'field 3', 'label 2', 'field 2']);
});

test.each([
  [0, ['row', 'label 2', 'field 2', 'label 1', 'field 1']],
  [2, ['row', 'label 2', 'field 2', 'label 3', 'field 3']],
])('reveals the one neighbour of the dialog field at index %i', (index, expected) => {
  cleanup = pinViewport(win);
  const { inputs, order } = form('dialog', 3);
  openKeyboard();
  vi.advanceTimersByTime(600);
  order.length = 0;
  inputs[index]?.focus();
  vi.advanceTimersByTime(20);
  expect(order).toEqual(expected);
});

test('leaves the labels and the other fields of a view outside a dialog', () => {
  cleanup = pinViewport(win);
  const { inputs, order } = form('main', 3);
  openKeyboard();
  vi.advanceTimersByTime(600);
  order.length = 0;
  inputs[1]?.focus();
  vi.advanceTimersByTime(20);
  expect(order).toEqual(['row', 'field 2']);
});

test('scrolls nothing on later viewport events once the keyboard has settled', () => {
  cleanup = pinViewport(win);
  const { input, row } = view(true);
  input.focus();
  openKeyboard();
  vi.advanceTimersByTime(600);
  input.scrollIntoView.mockClear();
  row.scrollIntoView.mockClear();
  viewport.dispatchEvent(new Event('scroll'));
  viewport.dispatchEvent(new Event('resize'));
  vi.advanceTimersByTime(100);
  expect(input.scrollIntoView).not.toHaveBeenCalled();
  expect(row.scrollIntoView).not.toHaveBeenCalled();
});

test('stops listening after cleanup', () => {
  const stop = pinViewport(win);
  vi.advanceTimersByTime(100);
  stop();
  openKeyboard();
  expectUnpinned();
});

test('applies nothing once cleanup lands before the settle timer', () => {
  const stop = pinViewport(win);
  viewport.dispatchEvent(new Event('resize'));
  vi.advanceTimersByTime(20);
  stop();
  Object.assign(viewport, { height: 500, offsetTop: 30 });
  vi.advanceTimersByTime(100);
  expectUnpinned();
});
