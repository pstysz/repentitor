import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { SessionProvider, useSession } from '../session.tsx';
import * as styles from './notice.css.ts';
import { ToastProvider, useToast } from './toast.tsx';

let toast: ((message: string) => void) | undefined;
let session: ReturnType<typeof useSession> | undefined;

function Probe(): null {
  toast = useToast();
  session = useSession();
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  render(
    <SessionProvider>
      <ToastProvider>
        <Probe />
      </ToastProvider>
    </SessionProvider>,
  );
});

afterEach(() => {
  vi.useRealTimers();
});

function advance(ms: number): void {
  act(() => vi.advanceTimersByTime(ms));
}

test('a toast shows for 6 seconds with role status', () => {
  act(() => toast?.('Report sent'));
  advance(5999);
  const status = screen.getByRole('status');
  expect(status.textContent).toContain('Report sent');
  expect(status.hasAttribute('aria-modal')).toBe(false);
  advance(1);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByText('Report sent')).toBeNull();
});

test('a toast sits at the bottom edge while a session hides navigation', () => {
  act(() => toast?.('Report sent'));
  const viewport = screen.getByRole('region', { name: 'Notifications' });
  expect(viewport.className).toBe(styles.toastViewport);
  act(() => session?.setActive(true));
  expect(viewport.className).toBe(styles.toastViewportBare);
});
