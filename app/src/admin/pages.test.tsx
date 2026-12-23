import { act, fireEvent, screen } from '@testing-library/react';
import { type ComponentProps, type JSX, useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { hidden } from '../training/session.css.ts';
import { ShowOlder } from './pages.tsx';
import { mountAdmin, watchEmptyStatuses } from './test-port.tsx';

afterEach(() => {
  vi.restoreAllMocks();
});

const LOADING = 'Loading older…';
const FAILED = 'Failed line';
const NOTE = 'Note line';

type Older = ComponentProps<typeof ShowOlder>['older'];

function Harness({ note }: { note?: string }): JSX.Element {
  const [older, setOlder] = useState<Older>('idle');
  return (
    <>
      <button type="button" onClick={() => setOlder('failed')}>
        Fail
      </button>
      <button type="button" onClick={() => setOlder('idle')}>
        Finish
      </button>
      <ShowOlder older={older} error={<p>{FAILED}</p>} note={note} onShow={() => setOlder('busy')} />
    </>
  );
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

async function mount(ui: JSX.Element): Promise<void> {
  mountAdmin(ui);
  await screen.findByRole('button', { name: 'Show older' });
}

test('a busy Show older fills its mounted status region with the loading line', async () => {
  await mount(<Harness />);
  const filled = watchEmptyStatuses();
  click('Show older');
  expect(filled()).toHaveLength(1);
  expect(filled()[0]?.textContent).toBe(LOADING);
  expect(screen.getByText(LOADING).closest('[aria-hidden]')).toBeNull();
  expect(filled()[0]?.classList).toContain(hidden);
  click('Finish');
  expect(screen.queryByText(LOADING)).toBeNull();
});

test('the loading line replaces the note while the read runs', async () => {
  await mount(<Harness note={NOTE} />);
  click('Show older');
  expect(screen.getByText(LOADING)).toBeDefined();
  expect(screen.queryByText(NOTE)).toBeNull();
});

test('a failed read shows the error in place of the loading line', async () => {
  await mount(<Harness />);
  click('Show older');
  expect(screen.getByText(LOADING)).toBeDefined();
  click('Fail');
  expect(screen.getByText(FAILED).closest('[role="status"]')?.classList).not.toContain(hidden);
  expect(screen.queryByText(LOADING)).toBeNull();
});

test('offline a busy Show older shows no loading line', async () => {
  await mount(<Harness />);
  click('Show older');
  expect(screen.getByText(LOADING)).toBeDefined();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });
  expect(screen.queryByText(LOADING)).toBeNull();
});
