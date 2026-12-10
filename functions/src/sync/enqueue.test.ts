import { FUNCTIONS_REGION } from '@repentitor/core/platform/client-error';
import type { SyncTask } from '@repentitor/core/platform/sync-task';
import { getFunctions } from 'firebase-admin/functions';
import { describe, expect, test, vi } from 'vitest';
import { createEnqueue, syncQueue } from './enqueue.ts';

vi.mock('firebase-admin/functions', () => ({ getFunctions: vi.fn() }));

const TASK: SyncTask = { uid: 'uid-1', sourceId: 'a'.repeat(64), trigger: 'schedule' };

describe('createEnqueue', () => {
  test('passes the task unchanged with the syncSource timeout as the dispatch deadline', async () => {
    const queue = { enqueue: vi.fn().mockResolvedValue(undefined) };
    await createEnqueue(queue)(TASK);
    expect(queue.enqueue).toHaveBeenCalledExactlyOnceWith(TASK, { dispatchDeadlineSeconds: 1800 });
  });

  test('rejects when the queue rejects', async () => {
    const queue = { enqueue: vi.fn().mockRejectedValue(new Error('queue down')) };
    await expect(createEnqueue(queue)(TASK)).rejects.toThrow('queue down');
  });
});

describe('syncQueue', () => {
  test('targets the syncSource function in the functions region', async () => {
    const queue = { enqueue: vi.fn().mockResolvedValue(undefined) };
    const taskQueue = vi.fn().mockReturnValue(queue);
    vi.mocked(getFunctions).mockReturnValue({ taskQueue } as unknown as ReturnType<typeof getFunctions>);
    await syncQueue()(TASK);
    expect(taskQueue).toHaveBeenCalledExactlyOnceWith(`locations/${FUNCTIONS_REGION}/functions/syncSource`);
    expect(queue.enqueue).toHaveBeenCalledExactlyOnceWith(TASK, { dispatchDeadlineSeconds: 1800 });
  });
});
