import { describe, expect, test, vi } from 'vitest';
import { main } from './reports.ts';

describe('reports main', () => {
  test.each([
    [[]],
    [['list']],
    [['list', '--project', '']],
    [['list', 'x', '--project', 'p']],
    [['show', '--project', 'p']],
    [['list', '--project', 'p', '--note', 'x']],
    [['approve', 'learner-1', '--project', 'p']],
    [['approve', 'learner-1', 'r1', '--project', 'p', '--note', 'x']],
    [['approve', 'learner-1', 'r1', '--project', 'p', '--issue', '0']],
    [['approve', 'learner-1', 'r1', '--project', 'p', '--issue', '12a']],
    [['approve', 'learner/1', 'r1', '--project', 'p']],
    [['approve', 'learner-1', 'x1', '--project', 'p']],
    [['reject', 'learner-1', 'r1', '--project', 'p', '--issue', '3']],
    [['reject', 'learner-1', 'r1', 'x', '--project', 'p']],
    [['reject', 'learner-1', 'r1', '--project', 'p', '--nte', 'x']],
    [['reject', 'learner-1', 'r1', '--project', 'p', '--note', '']],
  ])('returns 2 and prints the usage for %j', async (argv) => {
    const db = vi.fn();
    const gh = vi.fn();
    const log = vi.fn();
    expect(await main(argv, { db, gh, log, now: () => 1 })).toBe(2);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^usage: node tools\/reports\.ts/));
    expect(db).not.toHaveBeenCalled();
    expect(gh).not.toHaveBeenCalled();
  });
});
