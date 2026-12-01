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
    start({ name, folder, prompt, resume }) {
      print(`cd ${quote(folder)} && ${workerArgv(name, prompt, resume).map(quote).join(' ')}`);
    },
    disableRevive() {},
  };
}
