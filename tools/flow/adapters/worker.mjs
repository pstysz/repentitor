const QUIET = ['--settings', '{"remoteControlAtStartup":false}'];

/**
 * @param {string} name
 * @param {{ name: string } | undefined} group
 * @returns {string}
 */
export function groupTitle(name, group) {
  return group ? `${group.name.slice(0, 16).trimEnd()} · ${name}` : name;
}

/**
 * @param {string} name
 * @param {string} prompt
 * @param {string} [resume]
 * @param {string[]} [args]
 * @param {boolean} [remoteControl]
 * @returns {string[]}
 */
export function workerArgv(name, prompt, resume, args = [], remoteControl = false) {
  const control = remoteControl ? ['--remote-control', name] : QUIET;
  if (resume === undefined) return ['claude', ...args, '-n', name, ...control, prompt];
  return [
    'sh',
    '-c',
    'id="$1"; shift; claude --resume "$id" "$@"; if [ $? -eq 1 ]; then exec claude "$@"; fi',
    'sh',
    resume,
    ...args,
    '-n',
    name,
    ...control,
    prompt,
  ];
}
