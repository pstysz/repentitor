import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AppRoutes } from '../routes.tsx';
import { SessionProvider } from '../session.tsx';
import { FlashProvider, useFlash } from './flash.tsx';

let flash: ((message: string) => void) | undefined;

function Probe(): null {
  flash = useFlash();
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  history.replaceState(null, '', '#/training');
  render(
    <SessionProvider>
      <FlashProvider>
        <Probe />
        <AppRoutes />
      </FlashProvider>
    </SessionProvider>,
  );
});

afterEach(() => {
  vi.useRealTimers();
});

function raise(message: string): void {
  act(() => flash?.(message));
}

function advance(ms: number): void {
  act(() => vi.advanceTimersByTime(ms));
}

test('a flash shows for 4 seconds', () => {
  raise('Nothing to practise');
  advance(3999);
  expect(screen.getByText('Nothing to practise')).toBeDefined();
  advance(1);
  expect(screen.queryByText('Nothing to practise')).toBeNull();
});

test('a second flash keeps its full 4 seconds', () => {
  raise('First');
  advance(3000);
  raise('Second');
  expect(screen.queryByText('First')).toBeNull();
  advance(3999);
  expect(screen.getByText('Second')).toBeDefined();
  advance(1);
  expect(screen.queryByText('Second')).toBeNull();
});

test('the flash speaks through a live region that exists before the flash', () => {
  const region = screen.getByRole('status');
  expect(region.textContent).toBe('');
  raise('Nothing to practise');
  expect(screen.getByRole('status')).toBe(region);
  expect(region.textContent).toContain('Nothing to practise');
});

test('a route change clears the flash', () => {
  raise('Nothing to practise');
  expect(screen.getByText('Nothing to practise')).toBeDefined();
  fireEvent.click(screen.getByRole('link', { name: 'Review' }));
  expect(screen.getByRole('heading', { name: 'Review' })).toBeDefined();
  expect(screen.queryByText('Nothing to practise')).toBeNull();
});
