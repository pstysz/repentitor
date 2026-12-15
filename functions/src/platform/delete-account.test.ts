import { describe, expect, test, vi } from 'vitest';
import { createDeletionPass } from './delete-account.ts';

const setup = (cleanup = vi.fn(async () => ({}))) => {
  const log = vi.fn();
  return { cleanup, log, handler: createDeletionPass({ cleanup, log }) };
};

describe('the deletionPass handler', () => {
  test('a valid payload runs the cleanup for the uid', async () => {
    const { cleanup, log, handler } = setup();
    await handler({ uid: 'u1' });
    expect(cleanup).toHaveBeenCalledExactlyOnceWith('u1');
    expect(log).not.toHaveBeenCalled();
  });

  test.each([[undefined], [null], [{}], [{ uid: '' }], [{ uid: 5 }], ['u1']])(
    'an invalid payload %j logs one ERROR line and ends',
    async (payload) => {
      const { cleanup, log, handler } = setup();
      await expect(handler(payload)).resolves.toBeUndefined();
      expect(cleanup).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionTaskInvalid' });
    },
  );

  test('a throwing cleanup logs accountDeletionFailed with the uid and the pass, then rethrows', async () => {
    const failure = new Error('boom');
    const { log, handler } = setup(vi.fn().mockRejectedValue(failure));
    await expect(handler({ uid: 'u1' })).rejects.toBe(failure);
    expect(log).toHaveBeenCalledExactlyOnceWith({ severity: 'ERROR', message: 'accountDeletionFailed', uid: 'u1', pass: 'second' });
  });
});
