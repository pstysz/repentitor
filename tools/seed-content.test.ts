import type { Firestore } from 'firebase-admin/firestore';
import { describe, expect, test, vi } from 'vitest';
import { main, readSeedLessons } from './seed-content.ts';

const USAGE = 'usage: node tools/seed-content.ts --uid <uid> | --inventory|--remove|--check --project <id> --uid <uid>';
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
  const remove = vi.fn().mockResolvedValue(undefined);
  const check = vi.fn().mockResolvedValue([]);
  return { db, lessons, log, set, commit, remove, check };
}

describe('seed-content main', () => {
  test.each([
    [[]],
    [['--uid', '']],
    [['x', '--uid', 'u']],
    [['--uid', 'u', '--project', 'p']],
    [['--inventory', '--check', '--project', 'p', '--uid', 'u']],
    [['--remove', '--uid', 'u']],
    [['--remove', '--project', 'p']],
    [['--check', '--project', 'p', '--uid', 'u', 'x']],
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

describe('seed-content production flags', () => {
  test('refuses a production flag when FIRESTORE_EMULATOR_HOST is set', async () => {
    const { db, lessons, log, remove, check } = setup();
    expect(await main(['--check', '--project', 'p', '--uid', 'u1'], { env: HOST, db, lessons, log, remove, check })).toBe(1);
    expect(logged(log)).toContain('refused: FIRESTORE_EMULATOR_HOST is set');
    expect(db).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });

  test('--inventory seeds L01 only in the named project', async () => {
    const { db, lessons, log, set, commit } = setup();
    expect(await main(['--inventory', '--project', 'p', '--uid', 'u1'], { env: {}, db, lessons, log })).toBe(0);
    expect(db).toHaveBeenCalledWith('p');
    expect(set).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('seeded: L01');
    expect(logged(log)).not.toContain('u1');
  });

  test('--remove runs the removal and logs removed', async () => {
    const { db, lessons, log, remove } = setup();
    expect(await main(['--remove', '--project', 'p', '--uid', 'u1'], { env: {}, db, lessons, log, remove })).toBe(0);
    expect(remove).toHaveBeenCalledWith(expect.anything(), 'u1');
    expect(log).toHaveBeenCalledWith('removed');
    expect(logged(log)).not.toContain('u1');
  });

  test('--check returns 1 and logs each remaining path', async () => {
    const { db, lessons, log, check } = setup();
    check.mockResolvedValue(['lessons/L01', 'stats/2026-11.days']);
    expect(await main(['--check', '--project', 'p', '--uid', 'u1'], { env: {}, db, lessons, log, check })).toBe(1);
    expect(log).toHaveBeenCalledWith('remaining: lessons/L01');
    expect(log).toHaveBeenCalledWith('remaining: stats/2026-11.days');
    expect(logged(log)).not.toContain('u1');
  });

  test('--check returns 0 and logs clean when nothing remains', async () => {
    const { db, lessons, log, check } = setup();
    expect(await main(['--check', '--project', 'p', '--uid', 'u1'], { env: {}, db, lessons, log, check })).toBe(0);
    expect(log).toHaveBeenCalledWith('clean');
    expect(logged(log)).not.toContain('u1');
  });

  test('a failing check returns 3', async () => {
    const { db, lessons, log, check } = setup();
    check.mockRejectedValue(new Error('denied'));
    expect(await main(['--check', '--project', 'p', '--uid', 'u1'], { env: {}, db, lessons, log, check })).toBe(3);
    expect(log).toHaveBeenCalledWith('failed: denied');
  });
});

describe('readSeedLessons', () => {
  test('parses both seed lessons', () => {
    expect(readSeedLessons().map((lesson) => lesson.id)).toEqual(['L01', 'H01']);
  });
});
