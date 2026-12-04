import { workerArgv } from './worker.mjs';

/**
 * @param {string} part
 * @returns {string}
 */
function quote(part) {
  return /^[A-Za-z0-9_./:@-]+$/.test(part) ? part : `'${part.replaceAll("'", "'\\''")}'`;
}

/**
 * @param {(line: string) => void} print
 * @returns {import('./index.mjs').Runner}
 */
export function createPrintRunner(print) {
  return {
    start({ name, folder, prompt, resume, args, remoteControl, group }) {
      if (group) print(`# group ${group.key} ${group.name}`);
      print(`cd ${quote(folder)} && ${workerArgv(name, prompt, resume, args, remoteControl).map(quote).join(' ')}`);
      return undefined;
    },
    send: (terminal, text) => print(['send', terminal, text].map(quote).join(' ')),
    kill: (terminal) => print(['kill', terminal].map(quote).join(' ')),
    foreground: () => undefined,
    self: () => undefined,
    disableRevive() {},
  };
}
