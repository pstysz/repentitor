import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, test, vi } from 'vitest';
import { main } from './registration.ts';

const USAGE = 'usage: node tools/registration.ts open|closed --project <id>';

describe('registration main', () => {
  test.each([[[]], [['maybe', '--project', 'p']], [['open']], [['open', '--project', '']], [['open', 'closed', '--project', 'p']]])(
    'returns 2 and prints the usage for %j',
    async (argv) => {
      const log = vi.fn();
      const db = vi.fn();
      expect(await main(argv, { db, log })).toBe(2);
      expect(log).toHaveBeenCalledWith(USAGE);
      expect(db).not.toHaveBeenCalled();
    },
  );

  test('sets the switch, prints the stored value and returns 0', async () => {
    const set = vi.fn();
    const get = vi.fn().mockResolvedValue({ get: (path: string) => (path === 'switches.registration' ? 'open' : undefined) });
    const db = vi.fn().mockReturnValue({ doc: () => ({ set, get }) } as unknown as Firestore);
    const log = vi.fn();
    expect(await main(['open', '--project', 'p'], { db, log })).toBe(0);
    expect(db).toHaveBeenCalledWith('p');
    expect(set).toHaveBeenCalledWith({ switches: { registration: 'open' } }, { merge: true });
    expect(log).toHaveBeenCalledWith('registration: open');
  });
});
