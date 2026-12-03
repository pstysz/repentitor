import { describe, expect, it } from 'vitest';
import { workerArgv } from './worker.mjs';

describe('workerArgv', () => {
  it('starts a fresh session without a resume id', () => {
    expect(workerArgv('w-1', 'go')).toEqual(['claude', '-n', 'w-1', '--remote-control', 'w-1', 'go']);
  });

  it('puts extra args after claude', () => {
    expect(workerArgv('w-1', 'go', undefined, ['--autocompact', '150000'])).toEqual([
      'claude',
      '--autocompact',
      '150000',
      '-n',
      'w-1',
      '--remote-control',
      'w-1',
      'go',
    ]);
  });

  it('resumes the session and falls back to a fresh one only on exit code 1', () => {
    expect(workerArgv('w-1', 'go', 's-1')).toEqual([
      'sh',
      '-c',
      'claude --resume "$1" -n "$2" --remote-control "$2" "$3"; if [ $? -eq 1 ]; then exec claude -n "$2" --remote-control "$2" "$3"; fi',
      'sh',
      's-1',
      'w-1',
      'go',
    ]);
  });
});
