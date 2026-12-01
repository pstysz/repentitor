/**
 * @param {string} name
 * @param {string} prompt
 * @param {string} [resume]
 * @returns {string[]}
 */
export function workerArgv(name, prompt, resume) {
  if (resume === undefined) return ['claude', '-n', name, '--remote-control', name, prompt];
  return [
    'sh',
    '-c',
    'claude --resume "$1" -n "$2" --remote-control "$2" "$3"; if [ $? -eq 1 ]; then exec claude -n "$2" --remote-control "$2" "$3"; fi',
    'sh',
    resume,
    name,
    prompt,
  ];
}
