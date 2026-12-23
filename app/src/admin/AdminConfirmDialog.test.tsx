import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AdminConfirmDialog } from './AdminConfirmDialog.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test.each([
  { lead: 'Save', keep: undefined },
  { lead: 'Keep account', keep: 'Keep account' },
])('the dialog opens with $lead focused and does not scroll to it', async ({ lead, keep }) => {
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  render(
    <AdminConfirmDialog
      open
      title="Set the limits?"
      subjectLabel="Account"
      subject="learner@example.com"
      effects="The new limits apply at once."
      verb="Save"
      busyVerb="Saving"
      {...(keep === undefined ? {} : { keep })}
      busy={false}
      failure={undefined}
      onConfirm={() => undefined}
      onCancel={() => undefined}
    />,
  );
  const button = screen.getByRole('button', { name: lead });
  await vi.waitFor(() => expect(document.activeElement).toBe(button));
  const options = focus.mock.calls.filter((_, index) => focus.mock.contexts[index] === button).map((call) => call[0]);
  expect(options).toEqual([{ preventScroll: true }]);
});
