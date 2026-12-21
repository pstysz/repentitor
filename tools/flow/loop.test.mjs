import { describe, expect, it } from 'vitest';
import { TICK_WORDS } from './commands.mjs';
import { LINE_HANDLERS, loopWake } from './loop.mjs';

/**
 * @param {Record<string, { status?: number, stdout?: string }>} replies
 * @param {{ file?: string }} [config]
 * @param {boolean} [first]
 */
function wake(replies, config = {}, first = false) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {{ kind: string, lines: string[], all: string[] }[]} */
  const judged = [];
  /** @type {string[]} */
  const forwarded = [];
  const result = loopWake({
    run: (argv) => {
      calls.push(argv);
      const reply = replies[argv.filter((part, index) => argv[index - 1] !== '--config' && part !== '--config').join(' ')];
      return { status: reply?.status ?? 0, stdout: reply?.stdout ?? '' };
    },
    judge: (kind, lines, all) => judged.push({ kind, lines, all }),
    forward: (line) => forwarded.push(line),
    config,
    first,
  });
  return { calls, judged, forwarded, result };
}

describe('loopWake', () => {
  it('runs the tick on the first wake', () => {
    const { calls } = wake({}, {}, true);
    expect(calls).toEqual([['tick']]);
  });

  it('runs the watch on a later wake and drops its event line', () => {
    const { calls, forwarded } = wake({ watch: { stdout: 'idle\npush owner 1 waits' } });
    expect(calls).toEqual([['watch']]);
    expect(forwarded).toEqual(['push owner 1 waits']);
  });

  it('acts on no line when the watch prints the event alone', () => {
    const { calls, judged, forwarded } = wake({ watch: { stdout: 'question 12' } });
    expect(calls).toEqual([['watch']]);
    expect(judged).toEqual([]);
    expect(forwarded).toEqual([]);
  });

  it('forwards the unknown line of a watch that exits 1', () => {
    const { forwarded, result } = wake({ watch: { status: 1, stdout: 'unknown' } });
    expect(forwarded).toEqual(['unknown']);
    expect(result).toEqual({ ok: true });
  });

  it('reports a tick that exits other than 0 and acts on no line', () => {
    const { calls, forwarded, result } = wake({ tick: { status: 2, stdout: 'close-tab a gone\nboom' } }, {}, true);
    expect(calls).toEqual([['tick']]);
    expect(forwarded).toEqual([]);
    expect(result).toEqual({ ok: false, command: 'tick', status: 2, output: 'close-tab a gone\nboom' });
  });

  it('passes --config to every child call when the loop got one', () => {
    const { calls } = wake(
      { tick: { stdout: 'close-tab a gone\nrespawn 3 orphan\ncandidate 5 resume [] Title' } },
      { file: '/tmp/probe.json' },
      true,
    );
    expect(calls).toHaveLength(4);
    for (const argv of calls) expect(argv.slice(0, 2)).toEqual(['--config', '/tmp/probe.json']);
  });

  it('passes no --config when the loop got none', () => {
    const { calls } = wake({ tick: { stdout: 'close-tab a gone\nnudge 3 idle 4m' } }, {}, true);
    for (const argv of calls) expect(argv).not.toContain('--config');
  });
});

describe('line actions of the process', () => {
  /**
   * @param {string} lines
   * @returns {string[][]}
   */
  const argvOf = (lines) => wake({ tick: { stdout: lines } }, {}, true).calls.slice(1);

  it('closes the tab of a close-tab line', () => {
    expect(argvOf('close-tab 12-add-search gone')).toEqual([['close-tab', '12-add-search']]);
  });

  it('respawns the slot of a respawn line', () => {
    expect(argvOf('respawn 12 orphan')).toEqual([['respawn', '12']]);
  });

  it('nudges the slot of a nudge line', () => {
    expect(argvOf('nudge 12 idle 4m')).toEqual([['nudge', '12']]);
  });

  it('closes the parent of a close-parent line', () => {
    expect(argvOf('close-parent 4 all 3 sub-issues closed')).toEqual([['close-parent', '4']]);
  });

  it('opens the milestone with its title as one argument', () => {
    expect(argvOf('open-milestone 3 Search and filter')).toEqual([['open-milestone', '3', 'Search and filter']]);
  });

  it('plans a step with the milestone title as one argument', () => {
    expect(argvOf('plan spec Search and filter')).toEqual([['plan', 'spec', 'Search and filter']]);
  });

  it('claims the worktree of a candidate resume line', () => {
    expect(argvOf('candidate 12 resume [fix] Title of it')).toEqual([['resume-claim', '12']]);
  });

  it('notes a refused resume with the refusal as one argument', () => {
    const { calls } = wake(
      { tick: { stdout: 'candidate 12 resume [] Title' }, 'resume-claim 12': { status: 1, stdout: 'no free slot for 12\n' } },
      {},
      true,
    );
    expect(calls.slice(1)).toEqual([
      ['resume-claim', '12'],
      ['note', 'start-refused', '12', 'no free slot for 12'],
    ]);
  });

  it('runs the process lines in tick order', () => {
    expect(argvOf('close-tab a gone\nrespawn 3 orphan\nnudge 4 idle 4m')).toEqual([
      ['close-tab', 'a'],
      ['respawn', '3'],
      ['nudge', '4'],
    ]);
  });

  it('forwards the channel lines after the process lines', () => {
    const { calls, forwarded } = wake({ tick: { stdout: 'push owner 1 waits\nask 5 stall\nquestion 7\nclose-tab a gone' } }, {}, true);
    expect(calls.slice(1)).toEqual([['close-tab', 'a']]);
    expect(forwarded).toEqual(['push owner 1 waits', 'ask 5 stall', 'question 7']);
  });

  it('forwards an ask block line', () => {
    expect(wake({ tick: { stdout: 'ask block a reason' } }, {}, true).forwarded).toEqual(['ask block a reason']);
  });

  it('hands candidate, upkeep and propose lines to the judge with every line of the wake', () => {
    const stdout = [
      'wait hold 3',
      'propose 1 free slots',
      'upkeep 4',
      'candidate 9 [] Title',
      'candidate 10 next #2 [] Other',
      'work #8 branch',
    ].join('\n');
    const { judged, calls } = wake({ tick: { stdout } }, {}, true);
    expect(calls).toEqual([['tick']]);
    const all = stdout.split('\n');
    expect(judged).toEqual([
      { kind: 'candidate', lines: ['candidate 9 [] Title', 'candidate 10 next #2 [] Other'], all },
      { kind: 'upkeep', lines: ['upkeep 4'], all },
      { kind: 'propose', lines: ['propose 1 free slots'], all },
    ]);
  });

  it('keeps a resume line out of the judge', () => {
    const { judged } = wake({ tick: { stdout: 'candidate 12 resume [] Title' } }, {}, true);
    expect(judged).toEqual([]);
  });

  it('acts on no wait, kept, queued or work line', () => {
    const { calls, judged, forwarded } = wake(
      { tick: { stdout: 'wait stop\nkept 3 verdict\nqueued 4 blocked\nwork #5 branch\nwork - /x name' } },
      {},
      true,
    );
    expect(calls).toEqual([['tick']]);
    expect(judged).toEqual([]);
    expect(forwarded).toEqual([]);
  });

  it('forwards a line whose word has no handler', () => {
    expect(wake({ tick: { stdout: 'surprise 1' } }, {}, true).forwarded).toEqual(['surprise 1']);
  });
});

describe('LINE_HANDLERS', () => {
  it('has one handler for every word of the tick', () => {
    expect(Object.keys(LINE_HANDLERS).sort()).toEqual([...TICK_WORDS].sort());
  });
});
