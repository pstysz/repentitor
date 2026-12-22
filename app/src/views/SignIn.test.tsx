import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { SignIn } from './SignIn.tsx';

const closed = { code: 'auth/internal-error', message: 'Firebase: {"error":{"message":"REGISTRATION_CLOSED"}} (auth/internal-error).' };

function button(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Sign in with Google' });
}

test('the Google button starts the sign-in', async () => {
  const signIn = vi.fn(async () => undefined);
  render(<SignIn signIn={signIn} />);
  await act(async () => fireEvent.click(button()));
  expect(signIn).toHaveBeenCalledOnce();
});

test('the withdraw control sits after the legal links', () => {
  render(<SignIn signIn={async () => undefined} />);
  const withdraw = screen.getByRole('button', { name: 'Withdraw heartbeat database consent' });
  const privacy = screen.getByRole('link', { name: /Privacy policy/ });
  expect(privacy.compareDocumentPosition(withdraw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('the closed notice shows before any attempt', () => {
  render(<SignIn signIn={async () => undefined} />);
  expect(screen.getByText('Registration is closed. Only invited accounts can sign in.')).toBeDefined();
  expect(screen.getByRole('status').textContent).toBe('');
});

test('a closed registration shows the closed message', async () => {
  render(<SignIn signIn={() => Promise.reject(closed)} />);
  await act(async () => fireEvent.click(button()));
  expect(screen.getByRole('status').textContent).toBe('Registration is closed. Only invited accounts can sign in.');
});

test('a blocked account shows the blocked message', async () => {
  render(<SignIn signIn={() => Promise.reject({ code: 'auth/user-disabled', message: 'Firebase: Error (auth/user-disabled).' })} />);
  await act(async () => fireEvent.click(button()));
  expect(screen.getByRole('status').textContent).toBe('This account is blocked. You cannot sign in with it.');
});

test('a blocked sign-out shows the blocked message before any attempt', () => {
  render(<SignIn signIn={async () => undefined} blocked />);
  expect(screen.getByRole('status').textContent).toBe('This account is blocked. You cannot sign in with it.');
});

test('a new attempt after a blocked sign-out clears the blocked message', async () => {
  render(<SignIn signIn={async () => undefined} blocked />);
  await act(async () => fireEvent.click(button()));
  expect(screen.getByRole('status').textContent).toBe('');
});

test('a closed popup shows no message', async () => {
  render(<SignIn signIn={() => Promise.reject({ code: 'auth/popup-closed-by-user', message: 'closed' })} />);
  await act(async () => fireEvent.click(button()));
  expect(screen.getByRole('status').textContent).toBe('');
});

test('a new attempt clears the earlier message', async () => {
  const signIn = vi.fn<() => Promise<void>>().mockRejectedValueOnce(closed).mockResolvedValueOnce(undefined);
  render(<SignIn signIn={signIn} />);
  await act(async () => fireEvent.click(button()));
  await act(async () => fireEvent.click(button()));
  expect(screen.getByRole('status').textContent).toBe('');
});

test('the button is disabled while a sign-in runs', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  render(<SignIn signIn={() => promise} />);
  fireEvent.click(button());
  expect(button().getAttribute('aria-disabled')).toBe('true');
  await act(async () => resolve());
  expect(button().getAttribute('aria-disabled')).toBeNull();
});

test('the button keeps focus and ignores presses while a sign-in runs and after it fails', async () => {
  const { promise, reject } = Promise.withResolvers<void>();
  const signIn = vi.fn(() => promise);
  render(<SignIn signIn={signIn} />);
  button().focus();
  fireEvent.click(button());
  expect(button().disabled).toBe(false);
  expect(button().getAttribute('aria-disabled')).toBe('true');
  expect(document.activeElement).toBe(button());
  fireEvent.click(button());
  expect(signIn).toHaveBeenCalledOnce();
  await act(async () => reject(closed));
  expect(button().getAttribute('aria-disabled')).toBeNull();
  expect(document.activeElement).toBe(button());
});

test('the button shows the Google mark', () => {
  render(<SignIn signIn={async () => undefined} />);
  expect(button().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
});

test('the button shows a spinner instead of the mark while a sign-in runs', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  render(<SignIn signIn={() => promise} />);
  fireEvent.click(button());
  expect(button().getAttribute('aria-busy')).toBe('true');
  expect(screen.getByTestId('spinner').getAttribute('aria-hidden')).toBe('true');
  expect(button().querySelector('svg')).toBeNull();
  await act(async () => resolve());
  expect(button().hasAttribute('aria-busy')).toBe(false);
  expect(screen.queryByTestId('spinner')).toBeNull();
  expect(button().querySelector('svg')).not.toBeNull();
});

test('the page describes what the service does with a linked Doc', () => {
  render(<SignIn signIn={async () => undefined} />);
  expect(
    screen.getByText(
      'Link a Google Doc with your lesson notes. RepENtitor turns each lesson into vocabulary, grammar and exercises, and schedules your reviews.',
    ),
  ).toBeDefined();
});

test('the page links the terms and the privacy policy in a new tab', () => {
  render(<SignIn signIn={async () => undefined} />);
  const terms = screen.getByRole('link', { name: /^Terms of service/ });
  const privacy = screen.getByRole('link', { name: /^Privacy policy/ });
  expect(terms.getAttribute('href')).toBe('/terms/');
  expect(privacy.getAttribute('href')).toBe('/privacy/');
  expect(terms.getAttribute('target')).toBe('_blank');
  expect(privacy.getAttribute('target')).toBe('_blank');
});

test('the page shows the reCAPTCHA branding text', () => {
  render(<SignIn signIn={async () => undefined} />);
  expect(screen.getByText('This site is protected by reCAPTCHA.')).toBeDefined();
});

test('the button stays disabled and busy until the readiness settles', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  render(<SignIn signIn={async () => undefined} ready={() => promise} />);
  expect(button().getAttribute('aria-disabled')).toBe('true');
  expect(button().getAttribute('aria-busy')).toBe('true');
  expect(screen.getByTestId('spinner')).toBeDefined();
  await act(async () => resolve());
  expect(button().getAttribute('aria-disabled')).toBeNull();
  expect(button().hasAttribute('aria-busy')).toBe(false);
  expect(button().querySelector('svg')).not.toBeNull();
});

test('a readiness that rejects still enables the button', async () => {
  render(<SignIn signIn={async () => undefined} ready={() => Promise.reject(new Error('warm-up failed'))} />);
  await act(async () => undefined);
  expect(button().getAttribute('aria-disabled')).toBeNull();
});

test('a button without a readiness is enabled at once', () => {
  render(<SignIn signIn={async () => undefined} />);
  expect(button().getAttribute('aria-disabled')).toBeNull();
});
