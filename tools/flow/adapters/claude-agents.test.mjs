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
      write: () => undefined,
    };
    expect(createClaudeAgentsSessions(exec).list()).toEqual(sessions);
    expect(reads).toEqual([['claude', 'agents', '--json']]);
  });

  it('returns an empty list for no sessions', () => {
    expect(createClaudeAgentsSessions({ read: () => '[]', write: () => undefined }).list()).toEqual([]);
  });
});
