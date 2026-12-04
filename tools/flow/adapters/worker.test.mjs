import { describe, expect, it } from 'vitest';
import { groupTitle, workerArgv } from './worker.mjs';

const quiet = ['--settings', '{"remoteControlAtStartup":false}'];

describe('groupTitle', () => {
  it('prefixes the name with the group name', () => {
    expect(groupTitle('w-1', { name: 'Feature' })).toBe('Feature · w-1');
  });

  it('cuts the group name to 16 chars', () => {
    expect(groupTitle('w-1', { name: 'Runner groups and slots' })).toBe('Runner groups an · w-1');
  });

  it('drops a trailing space of the cut group name', () => {
    expect(groupTitle('w-1', { name: 'Run flow issues in groups' })).toBe('Run flow issues · w-1');
  });

  it('gives the name when there is no group', () => {
    expect(groupTitle('w-1', undefined)).toBe('w-1');
  });
});

describe('workerArgv', () => {
  it('starts a fresh session without Remote Control and without a resume id', () => {
    const argv = workerArgv('w-1', 'go');
    expect(argv).toEqual(['claude', '-n', 'w-1', ...quiet, 'go']);
    expect(argv).not.toContain('--remote-control');
  });

  it('puts extra args after claude', () => {
    expect(workerArgv('w-1', 'go', undefined, ['--autocompact', '150000'])).toEqual([
      'claude',
      '--autocompact',
      '150000',
      '-n',
      'w-1',
      ...quiet,
      'go',
    ]);
  });

  it('keeps Remote Control only when the start asks for it', () => {
    expect(workerArgv('w-1', 'go', undefined, [], true)).toEqual(['claude', '-n', 'w-1', '--remote-control', 'w-1', 'go']);
  });

  it('resumes the session without Remote Control and falls back to a fresh one only on exit code 1', () => {
    const argv = workerArgv('w-1', 'go', 's-1');
    expect(argv).toEqual([
      'sh',
      '-c',
      'claude --resume "$1" -n "$2" "$4" "$5" "$3"; if [ $? -eq 1 ]; then exec claude -n "$2" "$4" "$5" "$3"; fi',
      'sh',
      's-1',
      'w-1',
      'go',
      ...quiet,
    ]);
    expect(argv.join(' ')).not.toContain('--remote-control');
  });
});
