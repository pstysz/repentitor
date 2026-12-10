import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useKeyboardInset } from './keyboard-inset.ts';

type Listener = () => void;

const stubViewport = (height: number, offsetTop = 0) => {
  const listeners = new Map<string, Set<Listener>>();
  const viewport = {
    height,
    offsetTop,
    addEventListener: vi.fn((type: string, listener: Listener) => {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
    }),
    removeEventListener: vi.fn((type: string, listener: Listener) => {
      listeners.get(type)?.delete(listener);
    }),
  };
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  const fire = (type: string): void => listeners.get(type)?.forEach((listener) => void listener());
  return { viewport, fire, count: (type: string): number => listeners.get(type)?.size ?? 0 };
};

beforeEach(() => {
  vi.stubGlobal('innerHeight', 852);
});

afterEach(() => {
  Reflect.deleteProperty(window, 'visualViewport');
  vi.unstubAllGlobals();
});

test('without a visual viewport the inset is 0', () => {
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: null });
  const { result } = renderHook(() => useKeyboardInset());
  expect(result.current).toBe(0);
});

test('a visual viewport that fills the window gives 0', () => {
  stubViewport(852);
  const { result } = renderHook(() => useKeyboardInset());
  expect(result.current).toBe(0);
});

test('a resize to 516 gives 336', () => {
  const { viewport, fire } = stubViewport(852);
  const { result } = renderHook(() => useKeyboardInset());
  viewport.height = 516;
  act(() => fire('resize'));
  expect(result.current).toBe(336);
});

test('the offset of a panned viewport is subtracted', () => {
  const { viewport, fire } = stubViewport(852);
  const { result } = renderHook(() => useKeyboardInset());
  viewport.height = 516;
  viewport.offsetTop = 100;
  act(() => fire('scroll'));
  expect(result.current).toBe(236);
});

test('a viewport that extends past the window gives 0', () => {
  const { viewport, fire } = stubViewport(852);
  const { result } = renderHook(() => useKeyboardInset());
  viewport.offsetTop = 40;
  act(() => fire('scroll'));
  expect(result.current).toBe(0);
});

test('a pinch zoom that shrinks the viewport gives 0', () => {
  const { viewport, fire } = stubViewport(852);
  const { result } = renderHook(() => useKeyboardInset());
  viewport.height = 426;
  Object.defineProperty(viewport, 'scale', { configurable: true, value: 2 });
  act(() => fire('resize'));
  expect(result.current).toBe(0);
});

test('unmounting removes the listeners', () => {
  const { count } = stubViewport(852);
  const { unmount } = renderHook(() => useKeyboardInset());
  expect(count('resize')).toBe(1);
  expect(count('scroll')).toBe(1);
  unmount();
  expect(count('resize')).toBe(0);
  expect(count('scroll')).toBe(0);
});
