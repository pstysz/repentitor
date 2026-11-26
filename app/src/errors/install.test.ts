import { afterEach, expect, test, vi } from 'vitest';
import { installErrorReporting } from './install.ts';

let remove: (() => void) | undefined;

afterEach(() => {
  remove?.();
  remove = undefined;
});

function uncaught(error: unknown): ErrorEvent {
  return new ErrorEvent('error', { error, cancelable: true });
}

function swallowDefault(event: Event): void {
  event.preventDefault();
}

function rejection(reason: unknown): Event {
  return Object.assign(new Event('unhandledrejection'), { reason });
}

test('feeds error and unhandledrejection to the reporter', () => {
  const report = vi.fn();
  window.addEventListener('error', swallowDefault, { once: true });
  remove = installErrorReporting(window, report);
  const error = new Error('a');
  window.dispatchEvent(uncaught(error));
  window.dispatchEvent(rejection('b'));
  expect(report.mock.calls).toEqual([[error], ['b']]);
});

test('the returned function removes both listeners', () => {
  const report = vi.fn();
  installErrorReporting(window, report)();
  window.addEventListener('error', swallowDefault, { once: true });
  window.dispatchEvent(uncaught(new Error('a')));
  window.dispatchEvent(rejection('b'));
  expect(report).not.toHaveBeenCalled();
});
