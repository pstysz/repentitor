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
    start(worker) {
      const group = 'argv' in worker ? undefined : worker.group;
      const argv = 'argv' in worker ? worker.argv : workerArgv(worker.name, worker.prompt, worker.resume, worker.args, worker.remoteControl);
      if (group) print(`# group ${group.key} ${group.name}`);
      print(`cd ${quote(worker.folder)} && ${argv.map(quote).join(' ')}`);
      return undefined;
    },
    send: (terminal, text) => print(['send', terminal, text].map(quote).join(' ')),
    kill: (terminal) => print(['kill', terminal].map(quote).join(' ')),
    foreground: () => undefined,
    self: () => undefined,
    disableRevive() {},
    rename() {},
  };
}
