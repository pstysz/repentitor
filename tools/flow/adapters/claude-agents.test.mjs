import { describe, expect, it } from 'vitest';
import { createClaudeAgentsSessions } from './claude-agents.mjs';

describe('createClaudeAgentsSessions', () => {
  it('parses the sessions of claude agents --json', () => {
    const sessions = [
      { pid: 11, cwd: '/tmp/a', sessionId: 's-1', name: 'w-1', status: 'busy' },
      { pid: 12, cwd: '/tmp/b', status: 'idle', waitingFor: 'input needed' },
    ];
    /** @type {string[][]} */
    const reads = [];
    const exec = {
      read: (/** @type {string[]} */ command) => {
        reads.push(command);
        return JSON.stringify(sessions);
      },
      write: () => '',
    };
    expect(createClaudeAgentsSessions(exec).list()).toEqual(sessions);
    expect(reads).toEqual([['claude', 'agents', '--json']]);
  });

  it('reads the login expiry of claude auth status', () => {
    /** @type {string[][]} */
    const reads = [];
    const exec = {
      read: (/** @type {string[]} */ command) => {
        reads.push(command);
        return JSON.stringify({ loggedIn: true, loginExpiresAt: '2026-12-03T10:00:00Z' });
      },
      write: () => '',
    };
    expect(createClaudeAgentsSessions(exec).loginExpiresAt()).toBe('2026-12-03T10:00:00Z');
    expect(reads).toEqual([['claude', 'auth', 'status', '--json']]);
  });

  it('returns no login expiry when the field is absent', () => {
    expect(createClaudeAgentsSessions({ read: () => '{"loggedIn":true}', write: () => '' }).loginExpiresAt()).toBeUndefined();
  });

  it('returns an empty list for no sessions', () => {
    expect(createClaudeAgentsSessions({ read: () => '[]', write: () => '' }).list()).toEqual([]);
  });
});
