import { describe, expect, test } from 'vitest';
import { planRestore, refusalOf, type Tree, type Write } from './merge.ts';

const UID = 'u1';
const SERVER_TIME = 'server-time';
const STORED_TIME = 'stored-time';
const BACKUP_TIME = 'backup-time';

const at = (collection: string, id: string): string => `learners/${UID}/${collection}/${id}`;

const entry = (lastReviewAt: number, reps: number) => ({ lastReviewAt, reps });

const day = (n: number) => ({ n, ok: n, typo: 0, wrong: 0, hint: 0, ms: 0, skip: 0, cat: {} });

const restore = (live: Tree, recovered: Tree) => planRestore({ uid: UID, serverTime: SERVER_TIME, live, recovered });

const writesOf = (live: Tree, recovered: Tree): Write[] => restore(live, recovered).writes;

const paths = (write: Write | undefined): string[][] => (write !== undefined && 'update' in write ? write.update.map(([segments]) => segments) : []);

const updateOf = (write: Write | undefined): Map<string, unknown> =>
  new Map(write !== undefined && 'update' in write ? write.update.map(([segments, value]) => [segments.join('.'), value]) : []);

const none = { added: 0, replaced: 0, keptDiffers: 0, same: 0, storedOnly: 0 };

describe('progress', () => {
  const path = at('progress', 'L01');

  test('a later live review stays', () => {
    const live = { [path]: { schemaVersion: 1, updatedAt: STORED_TIME, items: { a: entry(20, 2) } } };
    const recovered = { [path]: { schemaVersion: 1, updatedAt: BACKUP_TIME, items: { a: entry(10, 1) } } };
    expect(writesOf(live, recovered)).toEqual([]);
  });

  test('a later backup review replaces the live entry and adds the missing one', () => {
    const live = { [path]: { schemaVersion: 1, updatedAt: STORED_TIME, items: { a: entry(10, 1), kept: entry(5, 1) } } };
    const recovered = { [path]: { schemaVersion: 1, updatedAt: BACKUP_TIME, items: { a: entry(20, 2) }, exercises: { e: entry(3, 1) } } };
    const [write] = writesOf(live, recovered);
    expect(write?.path).toBe(path);
    expect(updateOf(write)).toEqual(
      new Map<string, unknown>([
        ['items.a', entry(20, 2)],
        ['exercises.e', entry(3, 1)],
        ['updatedAt', SERVER_TIME],
      ]),
    );
  });

  test('a tie keeps the live entry', () => {
    const live = { [path]: { schemaVersion: 1, updatedAt: STORED_TIME, items: { a: entry(20, 2) } } };
    const recovered = { [path]: { schemaVersion: 1, updatedAt: BACKUP_TIME, items: { a: entry(20, 1) } } };
    expect(writesOf(live, recovered)).toEqual([]);
  });

  test('the balance counts the entries per group', () => {
    const live = { [path]: { items: { replaced: entry(10, 1), tie: entry(10, 1), storedOnly: entry(1, 1) } } };
    const recovered = { [path]: { items: { replaced: entry(20, 2), tie: entry(10, 9), added: entry(1, 1) } } };
    expect(restore(live, recovered).balance.progress).toEqual({ added: 1, replaced: 1, keptDiffers: 1, same: 0, storedOnly: 1 });
  });

  test('a missing document is created whole with the server time', () => {
    const recovered = { [path]: { schemaVersion: 1, updatedAt: BACKUP_TIME, items: { a: entry(1, 1) } } };
    expect(writesOf({}, recovered)).toEqual([{ path, create: { schemaVersion: 1, updatedAt: SERVER_TIME, items: { a: entry(1, 1) } } }]);
  });
});

describe('review log', () => {
  const path = at('reviewLog', '2026-11-03');

  test('missing records are added and live records stay', () => {
    const live = { [path]: { schemaVersion: 1, r: { x: { t: 1, o: 'correct' } } } };
    const recovered = { [path]: { schemaVersion: 1, r: { x: { t: 1, o: 'wrong' }, y: { t: 2, o: 'typo' } } } };
    const [write] = writesOf(live, recovered);
    expect(updateOf(write)).toEqual(new Map<string, unknown>([['r.y', { t: 2, o: 'typo' }]]));
  });

  test('a created log day gets no updatedAt', () => {
    const recovered = { [path]: { schemaVersion: 1, r: { x: { t: 1 } } } };
    expect(writesOf({}, recovered)).toEqual([{ path, create: recovered[path] }]);
  });
});

describe('stats', () => {
  const path = at('stats', '2026-11');

  test('a backup day with a larger n replaces the live day and a tie keeps live', () => {
    const live = { [path]: { schemaVersion: 1, days: { '03': day(2), '04': day(3), '20': day(3) } } };
    const recovered = { [path]: { schemaVersion: 1, days: { '03': day(5), '04': day(3), '05': day(1) } } };
    const [write] = writesOf(live, recovered);
    expect(updateOf(write)).toEqual(
      new Map<string, unknown>([
        ['days.03', day(5)],
        ['days.05', day(1)],
      ]),
    );
  });

  test('activeDays is the union', () => {
    const live = { [path]: { schemaVersion: 1, activeDays: ['2026-11-20', '2026-11-03'], days: {} } };
    const recovered = { [path]: { schemaVersion: 1, activeDays: ['2026-11-03', '2026-11-04'], days: {} } };
    const [write] = writesOf(live, recovered);
    expect(updateOf(write)).toEqual(new Map<string, unknown>([['activeDays', ['2026-11-03', '2026-11-04', '2026-11-20']]]));
  });

  test('a live day with absent counters that wins gives no write', () => {
    const live = { [path]: { schemaVersion: 1, days: { '20': { n: 2, ok: 1 } } } };
    const recovered = { [path]: { schemaVersion: 1, days: { '20': day(2) } } };
    expect(writesOf(live, recovered)).toEqual([]);
  });

  test('stats/summary gets no write', () => {
    const summary = at('stats', 'summary');
    expect(writesOf({}, { [summary]: { schemaVersion: 1, total: 4 } })).toEqual([]);
    expect(writesOf({ [summary]: { total: 1 } }, { [summary]: { total: 4 } })).toEqual([]);
  });

  test('a created month gets no updatedAt', () => {
    const recovered = { [path]: { schemaVersion: 1, days: { '03': day(1) } } };
    expect(writesOf({}, recovered)).toEqual([{ path, create: recovered[path] }]);
  });

  test('the balance counts the days per group', () => {
    const live = { [path]: { days: { '03': day(5), '04': day(1), '05': day(2), '20': day(3) } } };
    const recovered = { [path]: { days: { '03': day(2), '04': day(4), '05': day(2), '06': day(1) } } };
    expect(restore(live, recovered).balance.stats).toEqual({ added: 1, replaced: 1, keptDiffers: 1, same: 1, storedOnly: 1 });
  });
});

describe('removal marks', () => {
  const path = at('removed', 'L01');

  test('a missing mark is added and a live mark keeps its time', () => {
    const live = { [path]: { schemaVersion: 1, updatedAt: STORED_TIME, items: { a: 100 } } };
    const recovered = { [path]: { schemaVersion: 1, updatedAt: BACKUP_TIME, items: { a: 50, b: 60 }, exercises: { e: 70 } } };
    const [write] = writesOf(live, recovered);
    expect(updateOf(write)).toEqual(
      new Map<string, unknown>([
        ['items.b', 60],
        ['exercises.e', 70],
        ['updatedAt', SERVER_TIME],
      ]),
    );
  });

  test('a document with every mark live gets no write', () => {
    const live = { [path]: { items: { a: 100, b: 60 } } };
    expect(writesOf(live, { [path]: { items: { a: 50 } } })).toEqual([]);
  });

  test('a missing document is created with the server time', () => {
    const recovered = { [path]: { schemaVersion: 1, updatedAt: BACKUP_TIME, items: { a: 50 } } };
    expect(writesOf({}, recovered)).toEqual([{ path, create: { schemaVersion: 1, updatedAt: SERVER_TIME, items: { a: 50 } } }]);
  });

  test('the balance counts the marks', () => {
    const live = { [path]: { items: { same: 1, differs: 2, storedOnly: 3 } } };
    const recovered = { [path]: { items: { same: 1, differs: 9, added: 4 } } };
    expect(restore(live, recovered).balance.removed).toEqual({ ...none, added: 1, same: 1, keptDiffers: 1, storedOnly: 1 });
  });
});

describe('word pages', () => {
  const path = at('words', '2026-11');
  const word = (en: string) => ({ native: 'x', en, example: '', note: '', accept: [], at: 1 });

  test('a missing word comes back with its items and explanations entries and a live word stays', () => {
    const live = {
      [path]: { schemaVersion: 1, updatedAt: STORED_TIME, words: { kept: word('live') }, items: { kept: entry(9, 9) } },
    };
    const recovered = {
      [path]: {
        schemaVersion: 1,
        updatedAt: BACKUP_TIME,
        words: { kept: word('backup'), back: word('back') },
        items: { kept: entry(1, 1), back: entry(2, 2) },
        explanations: { kept: 'k', back: 'b' },
      },
    };
    const [write] = writesOf(live, recovered);
    expect(updateOf(write)).toEqual(
      new Map<string, unknown>([
        ['words.back', word('back')],
        ['items.back', entry(2, 2)],
        ['explanations.back', 'b'],
        ['updatedAt', SERVER_TIME],
      ]),
    );
  });

  test('a missing word without a review state or explanation adds only the word', () => {
    const live = { [path]: { schemaVersion: 1, words: {} } };
    const recovered = { [path]: { schemaVersion: 1, words: { back: word('back') } } };
    expect(paths(writesOf(live, recovered)[0])).toEqual([['words', 'back'], ['updatedAt']]);
  });

  test('a missing page is created whole with the server time', () => {
    const recovered = { [path]: { schemaVersion: 1, updatedAt: BACKUP_TIME, words: { a: word('a') }, items: { a: entry(1, 1) } } };
    expect(writesOf({}, recovered)).toEqual([
      { path, create: { schemaVersion: 1, updatedAt: SERVER_TIME, words: { a: word('a') }, items: { a: entry(1, 1) } } },
    ]);
  });

  test('a page with every word live gets no write', () => {
    const live = { [path]: { words: { a: word('live') } } };
    expect(writesOf(live, { [path]: { words: { a: word('backup') } } })).toEqual([]);
  });

  test('the balance counts the words', () => {
    const live = { [path]: { words: { same: word('s'), differs: word('live'), storedOnly: word('o') } } };
    const recovered = { [path]: { words: { same: word('s'), differs: word('backup'), added: word('a') } } };
    expect(restore(live, recovered).balance.words).toEqual({ ...none, added: 1, same: 1, keptDiffers: 1, storedOnly: 1 });
  });
});

describe('lessons', () => {
  const path = at('lessons', 'L01');

  test('a missing lesson is created whole with the server time', () => {
    const recovered = { [path]: { title: 'Backup', updatedAt: BACKUP_TIME, explanations: { items: { a: 'a' } } } };
    expect(writesOf({}, recovered)).toEqual([{ path, create: { title: 'Backup', updatedAt: SERVER_TIME, explanations: { items: { a: 'a' } } } }]);
    expect(restore({}, recovered).balance.lessons).toEqual({ added: 1, kept: 0, keptDiffers: 0, explanationsAdded: 0 });
  });

  test('an existing lesson gets only its missing explanations and its content stays', () => {
    const live = { [path]: { title: 'Live', updatedAt: STORED_TIME, explanations: { items: { a: 'live a' } } } };
    const recovered = {
      [path]: { title: 'Backup', updatedAt: BACKUP_TIME, explanations: { items: { a: 'backup a', b: 'backup b' }, exercises: { e: 'backup e' } } },
    };
    const [write] = writesOf(live, recovered);
    expect(updateOf(write)).toEqual(
      new Map<string, unknown>([
        ['explanations.items.b', 'backup b'],
        ['explanations.exercises.e', 'backup e'],
        ['updatedAt', SERVER_TIME],
      ]),
    );
    expect(restore(live, recovered).balance.lessons).toEqual({ added: 0, kept: 0, keptDiffers: 1, explanationsAdded: 2 });
  });

  test('a lesson with every explanation live gets no write', () => {
    const live = { [path]: { title: 'Live', explanations: { items: { a: 'live a' } } } };
    expect(writesOf(live, { [path]: { title: 'Live', explanations: { items: { a: 'backup a' } } } })).toEqual([]);
  });
});

describe('sources', () => {
  const sourceA = at('sources', 'a');
  const sourceB = at('sources', 'b');
  const state = (hash: string) => ({ hash });
  const lease = { runId: 'r1', at: 1 };

  const backupSource = {
    sync: { state: 'ok' },
    lease,
    batch: { id: 'b1' },
    firstImport: true,
    sections: { s1: state('1'), s2: state('2') },
  };

  test('missing section states are added and nothing else is written', () => {
    const live = { [sourceA]: { sync: { state: 'live' }, sections: { s1: state('live') } } };
    const [write] = writesOf(live, { [sourceA]: backupSource });
    expect(updateOf(write)).toEqual(new Map<string, unknown>([['sections.s2', state('2')]]));
  });

  test('a missing live source is not created and counts notCreated', () => {
    const result = restore({}, { [sourceA]: backupSource });
    expect(result.writes).toEqual([]);
    expect(result.balance.sources).toEqual({ ...none, notCreated: 1, heldElsewhere: 0 });
  });

  test('lease, batch, sync and firstImport are never in a write', () => {
    const live = { [sourceA]: { sections: {} } };
    const [write] = writesOf(live, { [sourceA]: backupSource });
    expect(paths(write).map(([head]) => head)).toEqual(['sections', 'sections']);
  });

  test('a state whose id another live source holds is skipped and counted heldElsewhere', () => {
    const live = { [sourceA]: { sections: {} }, [sourceB]: { sections: { s1: state('b') } } };
    const result = restore(live, { [sourceA]: { sections: { s1: state('1'), s2: state('2') } } });
    expect(updateOf(result.writes[0])).toEqual(new Map<string, unknown>([['sections.s2', state('2')]]));
    expect(result.balance.sources).toEqual({ ...none, added: 1, notCreated: 0, heldElsewhere: 1 });
  });

  test('a state whose id another live source has only as missing is added', () => {
    const live = { [sourceA]: { sections: {} }, [sourceB]: { sections: { s1: { hash: 'b', missing: true } } } };
    const [write] = writesOf(live, { [sourceA]: { sections: { s1: state('1') } } });
    expect(updateOf(write)).toEqual(new Map<string, unknown>([['sections.s1', state('1')]]));
  });

  test('a state whose id another live source has only as inOtherSource is added', () => {
    const live = { [sourceA]: { sections: {} }, [sourceB]: { sections: { s1: { inOtherSource: true } } } };
    const [write] = writesOf(live, { [sourceA]: { sections: { s1: state('1') } } });
    expect(updateOf(write)).toEqual(new Map<string, unknown>([['sections.s1', state('1')]]));
  });

  test('a not imported state of another live source holds its id', () => {
    const live = { [sourceA]: { sections: {} }, [sourceB]: { sections: { s1: { notImported: true } } } };
    expect(writesOf(live, { [sourceA]: { sections: { s1: state('1') } } })).toEqual([]);
  });

  test('the source itself does not hold an id against its own restore', () => {
    const live = { [sourceA]: { sections: { s1: state('live') } } };
    expect(writesOf(live, { [sourceA]: { sections: { s1: state('1') } } })).toEqual([]);
  });

  test('an id two live sources both lack is added to the first source only', () => {
    const live = { [sourceA]: { sections: {} }, [sourceB]: { sections: {} } };
    const result = restore(live, { [sourceA]: { sections: { s1: state('1') } }, [sourceB]: { sections: { s1: state('1') } } });
    expect(result.writes.map(({ path }) => path)).toEqual([sourceA]);
    expect(result.balance.sources).toEqual({ ...none, added: 1, notCreated: 0, heldElsewhere: 1 });
  });
});

describe('what the tool never writes', () => {
  test.each([
    ['reports', at('reports', 'r1')],
    ['the profile', `learners/${UID}`],
    ['accounts', `accounts/${UID}`],
    ['usage', `usage/${UID}`],
    ['a document of another learner', 'learners/other/progress/L01'],
    ['a nested subcollection', at('words', '2026-11/extra/x')],
  ])('%s gets no write', (_name, path) => {
    expect(writesOf({}, { [path]: { schemaVersion: 1 } })).toEqual([]);
    expect(writesOf({ [path]: { schemaVersion: 1, a: 1 } }, { [path]: { schemaVersion: 1, a: 2 } })).toEqual([]);
  });
});

describe('server time and field paths', () => {
  const word = { native: 'x', en: 'y', example: '', note: '', accept: [], at: 1 };

  test('every create and update of lessons, progress, removal marks and word pages sets updatedAt to the server time', () => {
    const recovered = {
      [at('lessons', 'L01')]: { title: 'L', updatedAt: BACKUP_TIME },
      [at('progress', 'L01')]: { items: { a: entry(1, 1) }, updatedAt: BACKUP_TIME },
      [at('removed', 'L01')]: { items: { a: 1 }, updatedAt: BACKUP_TIME },
      [at('words', '2026-11')]: { words: { a: word }, updatedAt: BACKUP_TIME },
    };
    const created = writesOf({}, recovered);
    expect(created).toHaveLength(4);
    for (const write of created) expect('create' in write && write.create.updatedAt).toBe(SERVER_TIME);

    const live = {
      [at('lessons', 'L01')]: { title: 'L', updatedAt: STORED_TIME },
      [at('progress', 'L01')]: { items: { b: entry(1, 1) }, updatedAt: STORED_TIME },
      [at('removed', 'L01')]: { items: { b: 1 }, updatedAt: STORED_TIME },
      [at('words', '2026-11')]: { words: { b: word }, updatedAt: STORED_TIME },
    };
    const lessonRecovered = { ...recovered, [at('lessons', 'L01')]: { title: 'L', explanations: { items: { a: 'a' } }, updatedAt: BACKUP_TIME } };
    const updated = writesOf(live, lessonRecovered);
    expect(updated).toHaveLength(4);
    for (const write of updated) expect(updateOf(write).get('updatedAt')).toBe(SERVER_TIME);
  });

  test('stats months, review log days and sources get no updatedAt', () => {
    const recovered = {
      [at('stats', '2026-11')]: { days: { '03': day(1) }, updatedAt: BACKUP_TIME },
      [at('reviewLog', '2026-11-03')]: { r: { x: { t: 1 } }, updatedAt: BACKUP_TIME },
      [at('sources', 'a')]: { sections: { s1: { hash: '1' } } },
    };
    const live = {
      [at('stats', '2026-11')]: { days: {} },
      [at('reviewLog', '2026-11-03')]: { r: {} },
      [at('sources', 'a')]: { sections: {} },
    };
    const updated = writesOf(live, recovered);
    expect(updated).toHaveLength(3);
    for (const write of updated) expect(updateOf(write).has('updatedAt')).toBe(false);
  });

  test('each update holds only the field paths of changed keys', () => {
    const live = { [at('progress', 'L01')]: { schemaVersion: 1, updatedAt: STORED_TIME, items: { a: entry(1, 1), b: entry(1, 1) } } };
    const recovered = { [at('progress', 'L01')]: { schemaVersion: 1, updatedAt: BACKUP_TIME, items: { a: entry(1, 1), b: entry(2, 2) } } };
    expect(paths(writesOf(live, recovered)[0])).toEqual([['items', 'b'], ['updatedAt']]);
  });

  test('identical copies give no writes and a balance of same only', () => {
    const tree = {
      [at('progress', 'L01')]: { items: { a: entry(1, 1) } },
      [at('reviewLog', '2026-11-03')]: { r: { x: { t: 1 } } },
      [at('stats', '2026-11')]: { days: { '03': day(1) } },
      [at('removed', 'L01')]: { items: { a: 1 } },
      [at('words', '2026-11')]: { words: { a: { en: 'a' } } },
      [at('sources', 'a')]: { sections: { s1: { hash: '1' } } },
    };
    const result = restore(tree, tree);
    expect(result.writes).toEqual([]);
    expect(result.balance).toEqual({
      lessons: { added: 0, kept: 0, keptDiffers: 0, explanationsAdded: 0 },
      progress: { ...none, same: 1 },
      reviewLog: { ...none, same: 1 },
      stats: { ...none, same: 1 },
      removed: { ...none, same: 1 },
      words: { ...none, same: 1 },
      sources: { ...none, same: 1, notCreated: 0, heldElsewhere: 0 },
    });
  });

  test('the balance holds only counts', () => {
    const recovered = { [at('progress', 'L01')]: { items: { secretKey: entry(1, 1) } } };
    expect(JSON.stringify(restore({}, recovered).balance)).not.toMatch(/secretKey|L01/);
  });
});

describe('refusalOf', () => {
  test('refuses the default database', () => {
    expect(refusalOf('(default)')).toEqual(expect.stringContaining('(default)'));
  });

  test('accepts a restored database id', () => {
    expect(refusalOf('restore-2026-12-10')).toBeNull();
  });
});
