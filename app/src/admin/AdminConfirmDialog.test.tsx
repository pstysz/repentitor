import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { focusOffset, focusRing } from '../theme/constants.ts';
import { tokens } from '../theme/tokens.generated.ts';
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

const ringRoom = Number.parseFloat(focusRing) + Number.parseFloat(focusOffset);
const topPadding = Number.parseFloat(tokens.spacing['space-6']);

function stubLayout(leadBelowFold: number): void {
  const popupBottom = 400;
  const computed = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = computed(element, pseudo);
    if (element.getAttribute('role') === 'alertdialog') Object.defineProperty(style, 'paddingTop', { value: tokens.spacing['space-6'] });
    return style;
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.getAttribute('role') === 'alertdialog') return { bottom: popupBottom } as DOMRect;
    return { bottom: popupBottom - ringRoom + leadBelowFold } as DOMRect;
  });
}

test.each([
  { fit: 'fits', below: -ringRoom, scrolled: 0 },
  { fit: 'overflows by the ring room', below: ringRoom, scrolled: ringRoom },
  { fit: 'overflows by the top padding', below: topPadding, scrolled: topPadding },
  { fit: 'overflows by more than the top padding', below: topPadding + ringRoom, scrolled: topPadding },
])('a dialog whose lead button $fit opens scrolled by $scrolled px', async ({ below, scrolled }) => {
  stubLayout(below);
  render(
    <AdminConfirmDialog
      open
      title="Block this account?"
      subjectLabel="Account"
      subject="learner@example.com"
      effects="The account cannot sign in."
      verb="Block account"
      busyVerb="Blocking"
      busy={false}
      failure={undefined}
      onConfirm={() => undefined}
      onCancel={() => undefined}
    />,
  );
  const button = screen.getByRole('button', { name: 'Block account' });
  await vi.waitFor(() => expect(document.activeElement).toBe(button));
  expect(screen.getByRole('alertdialog').scrollTop).toBe(scrolled);
});

test('the action row is marked for the reveal above the keyboard', () => {
  render(
    <AdminConfirmDialog
      open
      title="Set the limits?"
      subjectLabel="Account"
      subject="learner@example.com"
      effects="The new limits apply at once."
      verb="Save"
      busyVerb="Saving"
      busy={false}
      failure={undefined}
      onConfirm={() => undefined}
      onCancel={() => undefined}
    />,
  );
  const row = screen.getByRole('button', { name: 'Save' }).closest('[data-reveal]');
  expect(row?.contains(screen.getByRole('button', { name: 'Cancel' }))).toBe(true);
});
