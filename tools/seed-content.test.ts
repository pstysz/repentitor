import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, test, vi } from 'vitest';
import { main, readSeedLessons } from './seed-content.ts';

const USAGE = 'usage: node tools/seed-content.ts --uid <uid>';
const HOST = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' };

function logged(log: ReturnType<typeof vi.fn>): string {
  return log.mock.calls.map((call) => String(call[0])).join('\n');
}

function setup() {
  const set = vi.fn();
  const commit = vi.fn().mockResolvedValue(undefined);
  const doc = vi.fn((path: string) => ({ path }));
  const db = vi.fn().mockReturnValue({ doc, batch: () => ({ set, commit }) } as unknown as Firestore);
  const lessons = vi.fn(() => readSeedLessons());
  const log = vi.fn();
  return { db, lessons, log, set, commit };
}

describe('seed-content main', () => {
  test.each([
    [[]],
    [['--uid', '']],
    [['x', '--uid', 'u']],
    [['--uid', 'u', '--project', 'p']],
    [['--inventory', '--project', 'p', '--uid', 'u']],
    [['--remove', '--project', 'p', '--uid', 'u']],
    [['--check', '--project', 'p', '--uid', 'u']],
  ])('returns 2 and prints the usage for %j', async (argv) => {
    const { db, lessons, log } = setup();
    expect(await main(argv, { env: HOST, db, lessons, log })).toBe(2);
    expect(log).toHaveBeenCalledWith(USAGE);
    expect(db).not.toHaveBeenCalled();
  });

  test.each([[{}], [{ FIRESTORE_EMULATOR_HOST: '' }]])('refuses without FIRESTORE_EMULATOR_HOST for %j', async (env) => {
    const { db, lessons, log } = setup();
    expect(await main(['--uid', 'u1'], { env, db, lessons, log })).toBe(1);
    expect(logged(log)).toContain('refused: FIRESTORE_EMULATOR_HOST is not set');
    expect(db).not.toHaveBeenCalled();
    expect(lessons).not.toHaveBeenCalled();
  });

  test('seeds both lessons and logs their ids only', async () => {
    const { db, lessons, log, set, commit } = setup();
    expect(await main(['--uid', 'u1'], { env: HOST, db, lessons, log })).toBe(0);
    expect(db).toHaveBeenCalledWith('demo-repentitor');
    expect(set).toHaveBeenCalledTimes(2);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('seeded: L01, H01');
    expect(logged(log)).not.toContain('u1');
  });

  test('an invalid lesson writes nothing', async () => {
    const { db, log } = setup();
    const lessons = vi.fn(() => {
      throw new Error('bad lesson');
    });
    expect(await main(['--uid', 'u1'], { env: HOST, db, lessons, log })).toBe(3);
    expect(log).toHaveBeenCalledWith('failed: bad lesson');
    expect(db).not.toHaveBeenCalled();
  });

  test('an invalid uid writes nothing', async () => {
    const { db, lessons, log, set, commit } = setup();
    expect(await main(['--uid', 'a/b'], { env: HOST, db, lessons, log })).toBe(3);
    expect(set).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });
});

describe('readSeedLessons', () => {
  test('parses both seed lessons', () => {
    expect(readSeedLessons().map((lesson) => lesson.id)).toEqual(['L01', 'H01']);
  });
});
