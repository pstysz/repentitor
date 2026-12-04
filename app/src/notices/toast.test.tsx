import { act, render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider, useSession } from '../session.tsx';
import * as styles from './notice.css.ts';
import { ToastProvider, ToastSlot, useToast } from './toast.tsx';

let toast: ((message: string) => void) | undefined;
let session: ReturnType<typeof useSession> | undefined;
let rerender: ((slot: boolean) => void) | undefined;

function Probe(): null {
  toast = useToast();
  session = useSession();
  return null;
}

function Harness({ slot }: { slot: boolean }): JSX.Element {
  return (
    <SessionProvider>
      <ToastProvider>
        <Probe />
        <div data-testid="row">{slot && <ToastSlot />}</div>
      </ToastProvider>
    </SessionProvider>
  );
}

function mount(slot: boolean): void {
  const view = render(<Harness slot={slot} />);
  rerender = (next) => view.rerender(<Harness slot={next} />);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function advance(ms: number): void {
  act(() => vi.advanceTimersByTime(ms));
}

const viewport = (): HTMLElement => screen.getByRole('region', { name: 'Notifications' });
const row = (): HTMLElement => screen.getByTestId('row');

test('a toast shows for 6 seconds in a polite live region', () => {
  mount(false);
  act(() => toast?.('Report sent'));
  advance(5999);
  const message = screen.getByText('Report sent');
  expect(message.closest('[aria-live="polite"]')).not.toBeNull();
  expect(message.closest('[role="status"], [role="dialog"]')).toBeNull();
  expect(message.closest('[aria-modal]')).toBeNull();
  advance(1);
  expect(screen.queryByText('Report sent')).toBeNull();
});

test('a toast sits at the bottom edge while a session hides navigation', () => {
  mount(false);
  act(() => toast?.('Report sent'));
  expect(viewport().className).toBe(styles.toastViewport);
  act(() => session?.setActive(true));
  expect(viewport().className).toBe(styles.toastViewportBare);
  expect(row().contains(viewport())).toBe(false);
});

test('outside a session a toast keeps the bottom edge even when a slot exists', () => {
  mount(true);
  act(() => toast?.('Report sent'));
  expect(viewport().className).toBe(styles.toastViewport);
  expect(row().contains(viewport())).toBe(false);
});

test('in a session a toast sits in the slot above the action row', () => {
  mount(true);
  act(() => session?.setActive(true));
  act(() => toast?.('Report sent'));
  expect(row().contains(viewport())).toBe(true);
  expect(viewport().className).toBe(styles.toastViewportInSlot);
  expect(row().contains(screen.getByText('Report sent'))).toBe(true);
});

test('a toast still shows when the slot unmounts', () => {
  mount(true);
  act(() => session?.setActive(true));
  act(() => toast?.('Report sent'));
  expect(row().contains(screen.getByText('Report sent'))).toBe(true);
  act(() => rerender?.(false));
  const message = screen.getByText('Report sent');
  expect(row().contains(message)).toBe(false);
  expect(viewport().className).toBe(styles.toastViewportBare);
});
