import { describe, expect, it } from 'vitest';
import { defaultValues } from '../config.mjs';
import { createAdapters } from './index.mjs';

const exec = { read: () => '', write: () => '' };
const defaults = defaultValues();

/** @param {Partial<{ tracker: string, runner: string, sessions: string }>} adapters */
function config(adapters) {
  return /** @type {import('../config.mjs').FlowConfig} */ ({
    ...defaults,
    adapters: { ...defaults.adapters, ...adapters },
    labels: { parked: 'a', question: 'b', priority: 'c' },
    board: { statusField: 'Stage', inProgress: 'Doing' },
    baseRef: 'trunk',
    worktreeSetup: 'make setup',
    orderCommand: 'make order',
    milestoneCommand: 'make milestone',
    startCommand: 'make start',
    gateCommand: 'make gate',
    installCommand: 'make install',
    mainCheckCommand: 'make check',
    lockfile: 'deps.lock',
    planDir: '.plans',
    questionSkill: 'ask',
    commitSkill: 'commit',
    flowDir: 'lib/flow',
    herdr: { spaceLabel: 'room.label' },
  });
}

describe('createAdapters', () => {
  it('builds the configured adapters', () => {
    const adapters = createAdapters(config({ runner: 'herdr' }), exec, {});
    expect(Object.keys(adapters).sort()).toEqual(['runner', 'sessions', 'tracker']);
    expect(typeof adapters.tracker.issueState).toBe('function');
    expect(typeof adapters.runner.start).toBe('function');
    expect(typeof adapters.sessions.list).toBe('function');
  });

  it('derives the repository of the tracker from the remote of baseRef', () => {
    const read = (/** @type {string[]} */ command) => (command.join(' ') === 'git remote' ? 'origin\n' : 'https://github.com/acme/widgets.git\n');
    const adapters = createAdapters({ ...config({}), baseRef: 'origin/trunk' }, { read, write: () => '' }, {});
    expect(adapters.tracker.repository()).toEqual({ nameWithOwner: 'acme/widgets', owner: 'acme' });
  });

  it('does not throw for the herdr runner with an empty env', () => {
    expect(() => createAdapters(config({ runner: 'herdr' }), exec, {})).not.toThrow();
  });

  it('builds the tmux runner', () => {
    const adapters = createAdapters(config({ runner: 'tmux' }), exec, { TMUX_PANE: '%3' });
    expect(adapters.runner.self({ TMUX_PANE: '%3' })).toBe('%3');
  });

  it.each([
    ['tracker', 'jira'],
    ['runner', 'screen'],
    ['sessions', 'files'],
  ])('throws on an unknown %s backend', (kind, name) => {
    expect(() => createAdapters(config({ [kind]: name }), exec, {})).toThrow(`flow config: unknown ${kind} backend ${name}`);
  });
});
