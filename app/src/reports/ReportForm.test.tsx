import type { LessonDoc } from '@repentitor/core/store/lesson';
import { learnerPath, reportPath } from '@repentitor/core/store/paths';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import { AuthGate } from '../auth/auth.tsx';
import { LearnerDataProvider, useTraining } from '../learner/LearnerData.tsx';
import type { LearnerData, LearnerPort, WriteOp } from '../learner/port.ts';
import { ToastProvider } from '../notices/toast.tsx';
import { ProfileGate } from '../profile/ProfileGate.tsx';
import { SessionProvider } from '../session.tsx';
import { signedIn } from '../test-auth.ts';
import { fakeLearner } from '../test-learner.ts';
import { fakeProfile, presentData } from '../test-profile.ts';
import { type ReportAnswer, ReportForm } from './ReportForm.tsx';

const getUp: LessonDoc['items'][number] = {
  id: 'v1',
  kind: 'vocab',
  native: 'wstawać',
  en: 'get up',
  accept: ['get up'],
  alt: [],
  context: 'I GET UP at seven.',
  note: '',
  tags: [],
  source: 'tutor',
};

const lesson: LessonDoc = {
  schemaVersion: 1,
  id: 'L03',
  kind: 'lesson',
  number: 3,
  title: 'Lesson 3',
  topic: 'Future plans',
  date: '2026-01-12',
  dateApprox: false,
  order: 3,
  items: [getUp],
  grammar: [],
  exercises: [],
  updatedAt: 1,
};

const data: LearnerData = { lessons: { L03: lesson }, progress: {}, words: {}, removed: {}, stats: {} };

let trainerReady = false;

function Probe(): null {
  trainerReady = useTraining() !== null;
  return null;
}

type Mount = { port: LearnerPort; onClose: () => void };

function mount({
  answer,
  entryKey = 'L03:v1',
  openReports = 0,
  reportSeq = 0,
  port = fakeLearner({ status: 'fresh', data }),
}: {
  answer: ReportAnswer | null;
  entryKey?: string;
  openReports?: number;
  reportSeq?: number;
  port?: LearnerPort;
}): Mount {
  trainerReady = false;
  const onClose = vi.fn();
  render(
    <SessionProvider>
      <ToastProvider>
        <AuthGate auth={signedIn}>
          <ProfileGate profile={fakeProfile({ status: 'present', data: { ...presentData, openReports, reportSeq } })}>
            <LearnerDataProvider port={port}>
              <Probe />
              <ReportForm open entryKey={entryKey} answer={answer} line="items" onClose={onClose} />
            </LearnerDataProvider>
          </ProfileGate>
        </AuthGate>
      </ToastProvider>
    </SessionProvider>,
  );
  return { port, onClose };
}

const send = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: 'Send report' });

const ready = async (): Promise<void> => {
  await waitFor(() => expect(send().disabled).toBe(false));
};

const fieldsOf = (op: WriteOp): Record<string, unknown> =>
  Object.fromEntries(op.fields.map(({ path, value }) => [path.join('.'), value.kind === 'value' ? value.value : value.kind]));

const reportCall = (port: LearnerPort, id: number): readonly WriteOp[] | undefined =>
  vi.mocked(port.write).mock.calls.find(([ops]) => ops.some((op) => op.path === reportPath('learner-1', id)))?.[0];

const wrong: ReportAnswer = { userAnswer: 'get on', verdict: 'wrong' };

describe('Report form: 6 reasons, default by verdict, comment, snapshot', () => {
  test('lists the 6 reasons in order under What is wrong?', () => {
    mount({ answer: wrong });
    const group = screen.getByRole('group', { name: 'What is wrong?' });
    expect(group).toBeDefined();
    expect(screen.getAllByRole('radio').map((radio) => radio.closest('label')?.textContent)).toEqual([
      'My answer should be accepted',
      'The given answer is wrong',
      'The task is unclear',
      'The explanation or translation is wrong',
      'The app checks or displays it wrong',
      'Other',
    ]);
  });

  test('defaults to My answer should be accepted after a wrong verdict', () => {
    mount({ answer: wrong });
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'My answer should be accepted' }).checked).toBe(true);
  });

  test('defaults to The task is unclear after a correct verdict', () => {
    mount({ answer: { userAnswer: 'get up', verdict: 'correct' } });
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'The task is unclear' }).checked).toBe(true);
  });

  test('defaults to The task is unclear from the lesson view', () => {
    mount({ answer: null });
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'The task is unclear' }).checked).toBe(true);
  });

  test('caps the comment at 1000 characters', () => {
    mount({ answer: wrong });
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment (optional)' }).maxLength).toBe(1000);
  });

  test('shows the snapshot note from the verdict band', () => {
    mount({ answer: wrong });
    expect(screen.getByText('A snapshot of this card and your answer is attached.')).toBeDefined();
  });

  test('shows no snapshot note from the lesson view', () => {
    mount({ answer: null });
    expect(screen.queryByText('A snapshot of this card and your answer is attached.')).toBeNull();
  });

  test('sends one write with the report and both counters, then closes', async () => {
    const { port, onClose } = mount({ answer: wrong, openReports: 2, reportSeq: 4 });
    await ready();
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Other' }));
    await user.type(screen.getByRole('textbox', { name: 'Comment (optional)' }), '  on is fine too  ');
    await user.click(send());
    const ops = reportCall(port, 5);
    expect(ops).toBeDefined();
    const learner = ops?.find((op) => op.path === learnerPath('learner-1'));
    expect(learner && fieldsOf(learner)).toEqual({ openReports: 3, reportSeq: 5 });
    const report = ops?.find((op) => op.path === reportPath('learner-1', 5));
    expect(report && fieldsOf(report)).toEqual({
      key: 'L03:v1',
      lessonId: 'L03',
      kind: 'item',
      targetId: 'v1',
      snapshot: getUp,
      reason: 'other',
      comment: 'on is fine too',
      userAnswer: 'get on',
      verdict: 'wrong',
      status: 'open',
      createdAt: 'serverTime',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('sends a null answer and verdict from the lesson view', async () => {
    const { port } = mount({ answer: null });
    await ready();
    await userEvent.setup().click(send());
    const report = reportCall(port, 1)?.find((op) => op.path === reportPath('learner-1', 1));
    expect(report && fieldsOf(report)).toMatchObject({ reason: 'nonsense', comment: '', userAnswer: null, verdict: null, snapshot: getUp });
  });

  test('closes before the write settles', async () => {
    const port = fakeLearner({ status: 'fresh', data });
    vi.mocked(port.write).mockImplementation((ops) =>
      ops.some((op) => op.path.includes('/reports/')) ? new Promise<void>(() => undefined) : Promise.resolve(),
    );
    const { onClose } = mount({ answer: null, port });
    await ready();
    await userEvent.setup().click(send());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('shows the cap notice and disables Send at 30 open reports', async () => {
    mount({ answer: wrong, openReports: 30, reportSeq: 32 });
    await waitFor(() => expect(trainerReady).toBe(true));
    const title = screen.getByText('You have 30 open reports');
    expect(screen.getByText('That is the most at one time. You can send a new report when one of them is closed.')).toBeDefined();
    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.queryByRole('textbox', { name: 'Comment (optional)' })).toBeNull();
    expect(screen.queryByText('A snapshot of this card and your answer is attached.')).toBeNull();
    expect(send().disabled).toBe(true);
    const described = document.getElementById(send().getAttribute('aria-describedby') ?? '');
    expect(described?.contains(title)).toBe(true);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDefined();
  });

  test('keeps Send disabled for an own word without a word page', async () => {
    mount({ answer: wrong, entryKey: 'own:w9' });
    await waitFor(() => expect(trainerReady).toBe(true));
    expect(screen.getAllByRole('radio')).toHaveLength(6);
    expect(send().disabled).toBe(true);
    const notice = screen.getByText('This own word no longer exists, so it cannot be reported.');
    const described = document.getElementById(send().getAttribute('aria-describedby') ?? '');
    expect(described?.contains(notice)).toBe(true);
  });

  test('shows no missing word notice while the learner loads', () => {
    mount({ answer: wrong, entryKey: 'own:w9', port: fakeLearner({ status: 'loading' }) });
    expect(send().disabled).toBe(true);
    expect(screen.queryByText('This own word no longer exists, so it cannot be reported.')).toBeNull();
    expect(send().getAttribute('aria-describedby')).toBeNull();
  });

  test('Cancel closes without a write', async () => {
    const { port, onClose } = mount({ answer: wrong });
    await ready();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(reportCall(port, 1)).toBeUndefined();
  });

  test('a rejected write shows the failure toast', async () => {
    const port = fakeLearner({ status: 'fresh', data });
    vi.mocked(port.write).mockImplementation((ops) =>
      ops.some((op) => op.path.includes('/reports/')) ? Promise.reject(new Error('permission-denied')) : Promise.resolve(),
    );
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mount({ answer: wrong, port });
    await ready();
    await userEvent.setup().click(send());
    expect(await screen.findByText('Your report could not be sent.')).toBeDefined();
    errors.mockRestore();
  });
});
