import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readCommand } from './flow.mjs';
import { freshness, issueNames, issuePaths, sinceTime } from './fresh.mjs';

const createdAt = '2026-12-01T09:00:00Z';
const exclude = ':(exclude)*.md';

/**
 * @param {number} status
 * @returns {() => never}
 */
function exits(status) {
  return () => {
    throw Object.assign(new Error(`exit ${status}`), { status });
  };
}

/**
 * @param {{ body?: string, comments?: { body: string, createdAt: string }[], milestone?: string | null, labels?: string[] }} issue
 * @param {{ number: number, title: string, state: string, labels: string[] }[]} [later]
 */
function trackerOf({ body = '', comments = [], milestone = null, labels = [] }, later = []) {
  /** @type {[string | null, string][]} */
  const searches = [];
  return {
    searches,
    tracker: {
      history: (/** @type {number} */ number) => {
        expect(number).toBe(7);
        return { createdAt, milestone, labels, body, comments };
      },
      laterIssues: (/** @type {string | null} */ name, /** @type {string} */ since) => {
        searches.push([name, since]);
        return later;
      },
    },
  };
}

/** @param {Record<string, string | (() => string)>} answers */
function tableReader(answers) {
  /** @type {string[][]} */
  const reads = [];
  const read = (/** @type {string[]} */ command) => {
    reads.push(command);
    const answer = answers[command.join(' ')];
    if (answer === undefined) throw new Error(`unexpected read: ${command.join(' ')}`);
    return typeof answer === 'function' ? answer() : answer;
  };
  return { read, reads };
}

const grep = (/** @type {string} */ ref) => ['git', 'grep', '-q', '-F', '-w', '-e', 'fooBar', ref, '--', exclude];
const baseRead = ['git', 'rev-list', '-1', `--before=${createdAt}`, 'main'];
const pickaxe = ['git', 'log', '-GfooBar', '--format=%h %s', `--since=${createdAt}`, 'main', '--', exclude];
const doneWhen = '### Context\nUses `fooBar` today.\n\n### Done when\n- `fooBar()` is gone.\n';

describe('issuePaths', () => {
  it('cuts line suffixes and anchors from backticked paths', () => {
    expect(issuePaths('See `docs/a.md:293-312`, `src/b.mjs:17` and `docs/c.md#part`.')).toEqual(['docs/a.md', 'src/b.mjs', 'docs/c.md']);
  });

  it('reads no path from a command, a skill name, a prefix or a pathspec', () => {
    expect(issuePaths('Run `make all` in `flow:start-issue` with `Upkeep: ` and `:(exclude)*.md`.')).toEqual([]);
  });

  it('reads no path from a name, an absolute path or a parent path', () => {
    expect(issuePaths('`fooBar`, `fooBar()`, `/etc/hosts` and `../up.mjs`')).toEqual([]);
  });
});

describe('issueNames', () => {
  it('reads names from the Scope and Done when sections at heading level 2 or 3', () => {
    const body = [
      '### Context',
      '`inContext`',
      '## Scope',
      '- `fooBar()` and `bazQux`',
      '#### Detail',
      '- `deepName`',
      '### Out of scope',
      '- `outside`',
      '### Done when',
      '- `fooBar` and `last_one`',
    ].join('\n');
    expect(issueNames(body)).toEqual(['fooBar', 'bazQux', 'deepName', 'last_one']);
  });

  it('reads no name from a token with a space, a slash or a colon', () => {
    expect(issueNames('### Scope\n`make all`, `src/a.mjs`, `a:b`, `9lives`')).toEqual([]);
  });

  it('ignores a Scope heading at level 4', () => {
    expect(issueNames('#### Scope\n`fooBar`')).toEqual([]);
  });
});

describe('sinceTime', () => {
  it('is the creation time without an update comment', () => {
    expect(sinceTime({ createdAt, comments: [{ body: 'note', createdAt: '2026-12-02T09:00:00Z' }] })).toBe(createdAt);
  });

  it('is the time of the newest update comment', () => {
    const comments = [
      { body: 'Upkeep: update. Newer.', createdAt: '2026-12-04T09:00:00Z' },
      { body: 'Upkeep: update. Older.', createdAt: '2026-12-02T09:00:00Z' },
      { body: 'Upkeep: link. Other.', createdAt: '2026-12-05T09:00:00Z' },
      { body: 'later note', createdAt: '2026-12-06T09:00:00Z' },
    ];
    expect(sinceTime({ createdAt, comments })).toBe('2026-12-04T09:00:00Z');
  });
});

describe('freshness', () => {
  it('names the commit that removed a name of the Done when and gives update', () => {
    const { tracker } = trackerOf({ body: doneWhen });
    const { read, reads } = tableReader({
      [baseRead.join(' ')]: 'base1',
      [grep('base1').join(' ')]: '',
      [grep('main').join(' ')]: exits(1),
      [pickaxe.join(' ')]: 'abc1234 refactor: drop fooBar (#12)\nold9876 feat: add fooBar',
      [grep('abc1234^').join(' ')]: '',
      [grep('abc1234').join(' ')]: exits(1),
    });
    const lines = freshness({ number: 7, baseRef: 'main', read, tracker });
    expect(lines).toEqual([`since ${createdAt}`, 'gone fooBar abc1234 refactor: drop fooBar (#12)', 'verdict update']);
    expect(reads).toEqual([baseRead, grep('base1'), grep('main'), pickaxe, grep('abc1234^'), grep('abc1234')]);
  });

  it('skips a later commit that changes a longer name and names the removing commit', () => {
    const { tracker } = trackerOf({ body: doneWhen });
    const { read } = tableReader({
      [baseRead.join(' ')]: 'base1',
      [grep('base1').join(' ')]: '',
      [grep('main').join(' ')]: exits(1),
      [pickaxe.join(' ')]: 'lck5678 fix: tune fooBarLock\nabc1234 refactor: drop fooBar (#12)',
      [grep('lck5678^').join(' ')]: exits(1),
      [grep('abc1234^').join(' ')]: '',
      [grep('abc1234').join(' ')]: exits(1),
    });
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toContain('gone fooBar abc1234 refactor: drop fooBar (#12)');
  });

  it('prints a dash when no commit of the range changed the name', () => {
    const { tracker } = trackerOf({ body: doneWhen });
    const { read } = tableReader({
      [baseRead.join(' ')]: 'base1',
      [grep('base1').join(' ')]: '',
      [grep('main').join(' ')]: exits(1),
      [pickaxe.join(' ')]: '',
    });
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toContain('gone fooBar -');
  });

  it('prints a dash when no commit of the pickaxe removed the name', () => {
    const { tracker } = trackerOf({ body: doneWhen });
    const { read } = tableReader({
      [baseRead.join(' ')]: 'base1',
      [grep('base1').join(' ')]: '',
      [grep('main').join(' ')]: exits(1),
      [pickaxe.join(' ')]: 'lck5678 fix: tune fooBarLock',
      [grep('lck5678^').join(' ')]: exits(1),
    });
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toContain('gone fooBar -');
  });

  it('prints no gone line for a name absent at the base', () => {
    const { tracker } = trackerOf({ body: doneWhen });
    const { read, reads } = tableReader({ [baseRead.join(' ')]: 'base1', [grep('base1').join(' ')]: exits(1) });
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toEqual([`since ${createdAt}`, 'verdict current']);
    expect(reads).toEqual([baseRead, grep('base1')]);
  });

  it('prints no gone line for a name present at the base and now', () => {
    const { tracker } = trackerOf({ body: doneWhen });
    const { read } = tableReader({ [baseRead.join(' ')]: 'base1', [grep('base1').join(' ')]: '', [grep('main').join(' ')]: '' });
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toEqual([`since ${createdAt}`, 'verdict current']);
  });

  it('reads no grep when the base is empty', () => {
    const { tracker } = trackerOf({ body: doneWhen });
    const { read, reads } = tableReader({ [baseRead.join(' ')]: '' });
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toEqual([`since ${createdAt}`, 'verdict current']);
    expect(reads).toEqual([baseRead]);
  });

  it('throws on a grep failure other than exit 1', () => {
    const { tracker } = trackerOf({ body: doneWhen });
    const { read } = tableReader({ [baseRead.join(' ')]: 'base1', [grep('base1').join(' ')]: exits(128) });
    expect(() => freshness({ number: 7, baseRef: 'main', read, tracker })).toThrow('exit 128');
  });

  it('gives current with no commit, no gone name and no later issue', () => {
    const body = '### Scope\n- `src/a.mjs:4`\n\n### Done when\n- `fooBar` works.\n';
    const { tracker, searches } = trackerOf({ body, milestone: 'M1' });
    const log = ['git', 'log', '--format=%h %s', `--since=${createdAt}`, 'main', '--', 'src/a.mjs'];
    const { read } = tableReader({ [log.join(' ')]: '', [baseRead.join(' ')]: 'base1', [grep('base1').join(' ')]: '', [grep('main').join(' ')]: '' });
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toEqual([`since ${createdAt}`, 'verdict current']);
    expect(searches).toEqual([['M1', createdAt]]);
  });

  it('gives judge for a commit line alone and reads the paths of the body and the comments', () => {
    const since = '2026-12-03T09:00:00Z';
    const comments = [
      { body: 'Also `docs/b.md#part`.', createdAt: '2026-12-02T09:00:00Z' },
      { body: 'Upkeep: update. Scope rewritten.', createdAt: since },
    ];
    const { tracker } = trackerOf({ body: 'See `src/a.mjs:1-9` and `src/a.mjs`.', comments });
    const log = ['git', 'log', '--format=%h %s', `--since=${since}`, 'main', '--', 'src/a.mjs', 'docs/b.md'];
    const { read, reads } = tableReader({ [log.join(' ')]: 'def5678 fix: change a\nfed8765 docs: change b' });
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toEqual([
      `since ${since}`,
      'commit def5678 fix: change a',
      'commit fed8765 docs: change b',
      'verdict judge',
    ]);
    expect(reads).toEqual([log]);
  });

  it('gives judge for a later issue of the milestone alone and skips the issue itself', () => {
    const later = [
      { number: 7, title: 'Itself', state: 'OPEN', labels: [] },
      { number: 9, title: 'Sibling', state: 'CLOSED', labels: [] },
    ];
    const { tracker } = trackerOf({ milestone: 'M1' }, later);
    const { read } = tableReader({});
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toEqual([`since ${createdAt}`, 'issue #9 CLOSED Sibling', 'verdict judge']);
  });

  it('keeps a later issue without a milestone only when it shares a label', () => {
    const later = [
      { number: 8, title: 'Shared', state: 'OPEN', labels: ['area', 'other'] },
      { number: 9, title: 'Unrelated', state: 'OPEN', labels: ['other'] },
    ];
    const { tracker, searches } = trackerOf({ labels: ['area'] }, later);
    const { read } = tableReader({});
    expect(freshness({ number: 7, baseRef: 'main', read, tracker })).toEqual([`since ${createdAt}`, 'issue #8 OPEN Shared', 'verdict judge']);
    expect(searches).toEqual([[null, createdAt]]);
  });

  describe('in a git repository', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('names the commit that removed a function from the code and skips a later change of a longer name', () => {
      const repo = mkdtempSync(join(tmpdir(), 'flow-fresh-'));
      const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
      for (const name of Object.keys(process.env).filter((key) => key.startsWith('GIT_'))) vi.stubEnv(name, undefined);
      const git = (/** @type {string[]} */ args, /** @type {string} */ date = '') =>
        execFileSync('git', ['-C', repo, ...args], { env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, encoding: 'utf8' }).trim();
      const commit = (/** @type {string} */ message, /** @type {string} */ date) =>
        git(['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-am', message], date);
      spawnSync('git', ['init', '--quiet', repo], { env });
      mkdirSync(join(repo, 'src'));
      mkdirSync(join(repo, 'docs'));
      writeFileSync(join(repo, 'src/a.mjs'), 'export function fooBar() {}\n');
      writeFileSync(join(repo, 'src/b.mjs'), 'export const fooBarLock = 1;\n');
      writeFileSync(join(repo, 'docs/a.md'), 'Calls fooBar.\n');
      git(['add', '.']);
      commit('feat: add fooBar', '2026-11-01T10:00:00+01:00');
      writeFileSync(join(repo, 'src/a.mjs'), 'export function other() {}\n');
      commit('refactor: drop fooBar (#12)', '2026-11-03T10:00:00+01:00');
      const sha = git(['log', '-1', '--format=%h']);
      writeFileSync(join(repo, 'src/b.mjs'), 'export const fooBarLock = 2;\n');
      commit('fix: tune fooBarLock', '2026-11-04T10:00:00+01:00');
      const { tracker } = trackerOf({ body: '### Scope\n- `src/a.mjs:1`\n\n### Done when\n- `fooBar()` is called.\n' });
      const history = tracker.history(7);
      const lines = freshness({
        number: 7,
        baseRef: 'HEAD',
        read: (command) => readCommand(command, repo),
        tracker: { ...tracker, history: () => ({ ...history, createdAt: '2026-11-02T09:00:00Z' }) },
      });
      expect(lines).toEqual([
        'since 2026-11-02T09:00:00Z',
        `commit ${sha} refactor: drop fooBar (#12)`,
        `gone fooBar ${sha} refactor: drop fooBar (#12)`,
        'verdict update',
      ]);
    });
  });
});
