import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkActionPins, main } from './check-action-pins.mjs';

const REPO = 'acme/app';
const PR = '12';
const HEAD = 'a'.repeat(40);
const NEXT_HEAD = 'b'.repeat(40);
const PIN = '1'.repeat(40);
const OTHER = '2'.repeat(40);
const TAG_OBJECT = '3'.repeat(40);
const DIGEST = '4'.repeat(64);
const WORKFLOW = '.github/workflows/ci.yml';
const BUILD_URL = 'https://github.com/acme/build';
const BUILD_TAG = `${BUILD_URL} refs/tags/v1.2.3`;
const LIGHTWEIGHT = `${PIN}\trefs/tags/v1.2.3\n`;
const VIEW = ['gh', 'pr', 'view', PR, '-R', REPO, '--json', 'headRefOid'];
const DIFF = ['gh', 'pr', 'diff', PR, '-R', REPO];
const BUILD_READ = ['git', 'ls-remote', BUILD_URL, 'refs/tags/v1.2.3', 'refs/tags/v1.2.3^{}'];

/**
 * @param {string} path
 * @param {string[]} lines
 * @returns {string}
 */
function fileDiff(path, lines) {
  return `${[`diff --git a/${path} b/${path}`, 'index 1111111..2222222 100644', `--- a/${path}`, `+++ b/${path}`, '@@ -1,3 +1,3 @@', ...lines].join('\n')}\n`;
}

/**
 * @param {{ diff: string, tags?: Record<string, string>, heads?: string[] }} replies
 * @returns {{ run: (command: string, args: string[]) => string, calls: string[][] }}
 */
function runner({ diff, tags = {}, heads = [HEAD, HEAD] }) {
  /** @type {string[][]} */
  const calls = [];
  let headReads = 0;
  return {
    calls,
    run(command, args) {
      calls.push([command, ...args]);
      if (command === 'gh' && args[1] === 'view') return JSON.stringify({ headRefOid: heads[headReads++] });
      if (command === 'gh' && args[1] === 'diff') return diff;
      const output = tags[`${args[1]} ${args[2]}`];
      if (output === undefined) throw new Error(`no reply for ${command} ${args.join(' ')}`);
      return output;
    },
  };
}

/**
 * @param {string[][]} calls
 * @returns {string[][]}
 */
function tagReads(calls) {
  return calls.filter(([command]) => command === 'git');
}

/**
 * @returns {{ out: { log: (line: string) => void, error: (line: string) => void }, logs: string[], errors: string[] }}
 */
function output() {
  /** @type {string[]} */
  const logs = [];
  /** @type {string[]} */
  const errors = [];
  return { logs, errors, out: { log: (line) => logs.push(line), error: (line) => errors.push(line) } };
}

describe('checkActionPins', () => {
  it('passes an added action whose version tag names its commit', () => {
    const { run, calls } = runner({
      diff: fileDiff(WORKFLOW, [' steps:', `+      - uses: acme/build@${PIN} # v1.2.3`]),
      tags: { [BUILD_TAG]: LIGHTWEIGHT },
    });
    expect(checkActionPins(REPO, PR, run)).toEqual({ head: HEAD, count: 1, problems: [] });
    expect(calls).toEqual([VIEW, DIFF, VIEW, BUILD_READ]);
  });

  it('reports an action whose version tag names another commit', () => {
    const { run } = runner({
      diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${PIN} # v1.2.3`]),
      tags: { [BUILD_TAG]: `${OTHER}\trefs/tags/v1.2.3\n` },
    });
    const { problems } = checkActionPins(REPO, PR, run);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(WORKFLOW);
    expect(problems[0]).toContain('acme/build');
    expect(problems[0]).toContain('v1.2.3');
    expect(problems[0]).toContain(PIN);
    expect(problems[0]).toContain(OTHER);
  });

  it('reports a version tag that the action repository lacks', () => {
    const { run } = runner({
      diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${PIN} # v1.2.3`]),
      tags: { [BUILD_TAG]: '' },
    });
    const { problems } = checkActionPins(REPO, PR, run);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(WORKFLOW);
    expect(problems[0]).toContain('no tag v1.2.3');
  });

  it('reports an added action with no full commit', () => {
    const { run, calls } = runner({
      diff: fileDiff(WORKFLOW, [
        '+      - uses: acme/build@v1.2.3 # v1.2.3',
        `+      - uses: acme/build@${PIN.slice(0, 7)} # v1.2.3`,
        '+      - uses: acme/build # v1.2.3',
      ]),
    });
    const { problems } = checkActionPins(REPO, PR, run);
    expect(problems).toHaveLength(3);
    for (const problem of problems) expect(problem).toContain('no full commit');
    expect(tagReads(calls)).toEqual([]);
  });

  it('reports an added action with no version comment', () => {
    const { run, calls } = runner({
      diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${PIN}`]),
    });
    const { problems } = checkActionPins(REPO, PR, run);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('no version comment');
    expect(tagReads(calls)).toEqual([]);
  });

  it('reports an added line that holds the key outside the form `uses: <value> # <version>`', () => {
    const lines = [
      `+      - uses : acme/build@${PIN} # v1.2.3`,
      `+      - "uses": acme/build@${PIN} # v1.2.3`,
      `+      - 'uses' : acme/build@${PIN} # v1.2.3`,
      `+      - { uses: acme/build@${PIN} } # v1.2.3`,
      `+      # - uses: acme/build@${PIN} # v1.2.3`,
      `+      - name: build uses: acme/build@${PIN} # v1.2.3`,
      `+      - uses: "acme/build@${PIN}" # v1.2.3`,
      "+      - uses: './.github/actions/setup'",
      `+      - uses: acme/build@${PIN} v1.2.3`,
      `+      - uses: acme/build@${PIN} # v1.2.3 more`,
      '+      - uses:',
    ];
    const { run, calls } = runner({ diff: fileDiff(WORKFLOW, lines) });
    const { count, problems } = checkActionPins(REPO, PR, run);
    expect(count).toBe(0);
    expect(problems).toHaveLength(lines.length);
    for (const problem of problems) {
      expect(problem).toContain(WORKFLOW);
      expect(problem).toContain('not in the form');
    }
    expect(tagReads(calls)).toEqual([]);
  });

  it('reads an action line with a list dash, without one and with wider spacing', () => {
    const { run } = runner({
      diff: fileDiff(WORKFLOW, [
        `+      - uses: acme/build@${PIN} # v1.2.3`,
        `+    uses: acme/build@${PIN} # v1.2.3`,
        `+      -   uses:  acme/build@${PIN}  #v1.2.3\r`,
      ]),
      tags: { [BUILD_TAG]: LIGHTWEIGHT },
    });
    expect(checkActionPins(REPO, PR, run)).toEqual({ head: HEAD, count: 3, problems: [] });
  });

  it('reports a file that is renamed or copied to a path it reads', () => {
    const moved = (/** @type {string} */ kind, /** @type {string} */ from, /** @type {string} */ to) =>
      `${[`diff --git a/${from} b/${to}`, 'similarity index 100%', `${kind} from ${from}`, `${kind} to ${to}`].join('\n')}\n`;
    const { run } = runner({
      diff:
        moved('rename', 'docs/ci.yml', '.github/workflows/moved.yml') +
        moved('copy', 'docs/ci.yml', '.github/workflows/copied.yml') +
        moved('rename', 'docs/step.yml', 'tools/setup/action.yml') +
        moved('rename', 'docs/old.md', 'docs/new.md') +
        fileDiff('docs/notes.md', ['+rename to .github/workflows/text.yml']),
    });
    const { count, problems } = checkActionPins(REPO, PR, run);
    expect(count).toBe(0);
    expect(problems).toHaveLength(3);
    expect(problems[0]).toContain('.github/workflows/moved.yml');
    expect(problems[1]).toContain('.github/workflows/copied.yml');
    expect(problems[2]).toContain('tools/setup/action.yml');
    for (const problem of problems) expect(problem).toContain('renamed or copied');
  });

  it('reads the added lines of a renamed file', () => {
    const { run } = runner({
      diff: [
        'diff --git a/.github/workflows/old.yml b/.github/workflows/new.yml',
        'similarity index 90%',
        'rename from .github/workflows/old.yml',
        'rename to .github/workflows/new.yml',
        '--- a/.github/workflows/old.yml',
        '+++ b/.github/workflows/new.yml',
        '@@ -1,3 +1,3 @@',
        '+      - uses: acme/build@main',
        '',
      ].join('\n'),
    });
    const { problems } = checkActionPins(REPO, PR, run);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('renamed or copied');
    expect(problems[1]).toContain('no full commit');
  });

  it('reports a local action outside `./.github/`', () => {
    const lines = [
      '+      - uses: ./tools/setup',
      '+      - uses: ./',
      '+      - uses: ./.github/../tools/setup',
      '+      - uses: ./.github/actions/set%2fup',
    ];
    const { run, calls } = runner({ diff: fileDiff(WORKFLOW, lines) });
    const { count, problems } = checkActionPins(REPO, PR, run);
    expect(count).toBe(0);
    expect(problems).toHaveLength(lines.length);
    for (const problem of problems) expect(problem).toContain('local action');
    expect(tagReads(calls)).toEqual([]);
  });

  it('reports a docker action with no sha256 digest', () => {
    const lines = [
      '+      - uses: docker://alpine:3.20',
      '+      - uses: docker://alpine',
      `+      - uses: docker://alpine@sha256:${DIGEST.slice(1)}`,
      `+      - uses: docker://alpine@sha256:${DIGEST}0`,
      `+      - uses: docker://alpine@sha512:${DIGEST}`,
    ];
    const { run, calls } = runner({ diff: fileDiff(WORKFLOW, lines) });
    const { count, problems } = checkActionPins(REPO, PR, run);
    expect(count).toBe(0);
    expect(problems).toHaveLength(lines.length);
    for (const problem of problems) expect(problem).toContain('sha256 digest');
    expect(tagReads(calls)).toEqual([]);
  });

  it('reads an action line of an action file in any folder', () => {
    const { run } = runner({
      diff:
        fileDiff('action.yml', ['+      uses: acme/build@v1 # v1']) +
        fileDiff('tools/setup/action.yaml', [`+      uses: acme/build@${PIN} # v1.2.3`]) +
        fileDiff('tools/setup/transaction.yml', ['+      uses: acme/other@v1']) +
        fileDiff('tools/setup/action.yml.md', ['+      uses: acme/other@v1']),
      tags: { [BUILD_TAG]: LIGHTWEIGHT },
    });
    const { count, problems } = checkActionPins(REPO, PR, run);
    expect(count).toBe(2);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^action\.yml: /);
  });

  it('reports an owner, name or version with a character outside letters, digits, dot, underscore and hyphen', () => {
    const { run, calls } = runner({
      diff: fileDiff(WORKFLOW, [
        `+      - uses: ac$me/build@${PIN} # v1.2.3`,
        `+      - uses: acme/bu:ild@${PIN} # v1.2.3`,
        `+      - uses: acme/build@${PIN} # v1.2.3^{}`,
        `+      - uses: build@${PIN} # v1.2.3`,
      ]),
    });
    const { problems } = checkActionPins(REPO, PR, run);
    expect(problems).toHaveLength(4);
    for (const problem of problems) expect(problem).toContain('owner, name or version');
    expect(tagReads(calls)).toEqual([]);
  });

  it('reads the repository of an action with a subpath', () => {
    const { run, calls } = runner({
      diff: fileDiff(WORKFLOW, [
        `+      - uses: acme/build/sub/dir@${PIN} # v1.2.3`,
        `+    uses: acme/build/.github/workflows/run.yml@${PIN} # v1.2.3`,
      ]),
      tags: { [BUILD_TAG]: LIGHTWEIGHT },
    });
    expect(checkActionPins(REPO, PR, run)).toEqual({ head: HEAD, count: 2, problems: [] });
    expect(tagReads(calls)).toEqual([BUILD_READ, BUILD_READ]);
  });

  it('skips a local action and a docker action', () => {
    const { run, calls } = runner({
      diff: fileDiff(WORKFLOW, [
        '+      - uses: ./.github/actions/setup',
        '+    uses: ./.github/workflows/build.yml',
        `+      - uses: docker://alpine@sha256:${DIGEST}`,
        `+      - uses: docker://ghcr.io/acme/tool:1.2@sha256:${DIGEST}`,
      ]),
    });
    expect(checkActionPins(REPO, PR, run)).toEqual({ head: HEAD, count: 0, problems: [] });
    expect(tagReads(calls)).toEqual([]);
  });

  it('ignores removed lines, context lines and files outside `.github/`', () => {
    const { run, calls } = runner({
      diff:
        fileDiff(WORKFLOW, ['-      - uses: acme/old@v1', '       - uses: acme/kept@v1', '+      - run: echo done']) +
        fileDiff('docs/actions.md', ['+      - uses: acme/doc@v1']) +
        fileDiff('tools/.github/workflows/ci.yml', ['+      - uses: acme/tool@v1']),
    });
    expect(checkActionPins(REPO, PR, run)).toEqual({ head: HEAD, count: 0, problems: [] });
    expect(tagReads(calls)).toEqual([]);
  });

  it('reads the file of an added line only from the file header', () => {
    const { run } = runner({
      diff:
        fileDiff(WORKFLOW, ['+++ b/docs/actions.md', '+      - uses: acme/build@v1.2.3 # v1.2.3']) +
        fileDiff('docs/actions.md', ['+++ b/.github/workflows/ci.yml', '+uses: acme/doc@v1']),
    });
    const { problems } = checkActionPins(REPO, PR, run);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(WORKFLOW);
    expect(problems[0]).toContain('acme/build@v1.2.3');
  });

  it('reads an action line of every file under `.github/`', () => {
    const { run } = runner({
      diff:
        fileDiff('.github/actions/setup/action.yml', [`+      uses: acme/build@${PIN} # v1.2.3`]) +
        fileDiff('.github/workflows/new.yml', ['+    uses: acme/build@main']).replace('--- a/.github/workflows/new.yml', '--- /dev/null'),
      tags: { [BUILD_TAG]: LIGHTWEIGHT },
    });
    const { count, problems } = checkActionPins(REPO, PR, run);
    expect(count).toBe(2);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('.github/workflows/new.yml');
  });

  it('reads the commit of an annotated tag and of a lightweight tag', () => {
    const annotated = `${TAG_OBJECT}\trefs/tags/v1.2.3\n${PIN}\trefs/tags/v1.2.3^{}\n`;
    const passing = runner({
      diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${PIN} # v1.2.3`, `+      - uses: acme/test@${PIN} # v2`]),
      tags: { [BUILD_TAG]: annotated, 'https://github.com/acme/test refs/tags/v2': `${PIN}\trefs/tags/v2\n` },
    });
    expect(checkActionPins(REPO, PR, passing.run)).toEqual({ head: HEAD, count: 2, problems: [] });

    const tagObject = runner({
      diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${TAG_OBJECT} # v1.2.3`]),
      tags: { [BUILD_TAG]: annotated },
    });
    const { problems } = checkActionPins(REPO, PR, tagObject.run);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(PIN);
  });

  it('reads only the lines of the version tag', () => {
    const { run } = runner({
      diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${PIN} # v1.2.3`]),
      tags: { [BUILD_TAG]: `${PIN}\trefs/heads/refs/tags/v1.2.3\n` },
    });
    const { problems } = checkActionPins(REPO, PR, run);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('no tag v1.2.3');
  });

  it('passes a diff with no action line and counts 0', () => {
    const { run, calls } = runner({ diff: fileDiff('package.json', ['-    "left-pad": "1.0.0",', '+    "left-pad": "1.0.1",']) });
    expect(checkActionPins(REPO, PR, run)).toEqual({ head: HEAD, count: 0, problems: [] });
    expect(calls).toEqual([VIEW, DIFF, VIEW]);
  });
});

describe('command line', () => {
  it('prints the count and the head and exits 0', () => {
    const { run } = runner({
      diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${PIN} # v1.2.3`]),
      tags: { [BUILD_TAG]: LIGHTWEIGHT },
    });
    const { out, logs, errors } = output();
    expect(main([REPO, PR], run, out)).toBe(0);
    expect(logs).toEqual([`checked 1 pins at ${HEAD}`]);
    expect(errors).toEqual([]);
  });

  it('prints each problem and exits 1', () => {
    const { run } = runner({
      diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${PIN} # v1.2.3`, '+      - uses: acme/test@v2 # v2']),
      tags: { [BUILD_TAG]: `${OTHER}\trefs/tags/v1.2.3\n` },
    });
    const { out, logs, errors } = output();
    expect(main([REPO, PR], run, out)).toBe(1);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('acme/build');
    expect(errors[1]).toContain('acme/test');
    expect(logs).toEqual([]);
  });

  it('exits 2 without both arguments, on a failed read and on a changed head', () => {
    const script = resolve(dirname(fileURLToPath(import.meta.url)), 'check-action-pins.mjs');
    expect(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status).toBe(2);

    for (const args of [[], [REPO], [REPO, PR, 'more'], ['acme', PR], [REPO, 'twelve']]) {
      const { run, calls } = runner({ diff: '' });
      const { out, logs, errors } = output();
      expect(main(args, run, out)).toBe(2);
      expect(errors).toEqual(['usage: node tools/check-action-pins.mjs <repo> <PR>']);
      expect(logs).toEqual([]);
      expect(calls).toEqual([]);
    }

    const failedReads = [
      runner({ diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${PIN} # v1.2.3`]) }),
      runner({ diff: '', heads: ['', ''] }),
      {
        run() {
          throw new Error('pull request not found');
        },
      },
    ];
    for (const { run } of failedReads) {
      const { out, logs, errors } = output();
      expect(main([REPO, PR], run, out)).toBe(2);
      expect(errors).toHaveLength(1);
      expect(logs).toEqual([]);
    }

    const changed = runner({
      diff: fileDiff(WORKFLOW, [`+      - uses: acme/build@${PIN} # v1.2.3`]),
      tags: { [BUILD_TAG]: LIGHTWEIGHT },
      heads: [HEAD, NEXT_HEAD],
    });
    const { out, logs, errors } = output();
    expect(main([REPO, PR], changed.run, out)).toBe(2);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('head');
    expect(logs).toEqual([]);
    expect(tagReads(changed.calls)).toEqual([]);
  });
});
