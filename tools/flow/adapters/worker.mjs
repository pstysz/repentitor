/**
 * @param {string} name
 * @param {string} prompt
 * @returns {string[]}
 */
export function workerArgv(name, prompt) {
  return ['claude', '-n', name, '--remote-control', name, prompt];
}
