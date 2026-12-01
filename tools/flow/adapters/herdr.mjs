import { workerArgv } from './worker.mjs';

/**
 * @param {import('./index.mjs').Exec} exec
 * @param {string} spaceLabel
 * @param {string | undefined} terminalId
 * @returns {import('./index.mjs').Runner}
 */
export function createHerdrRunner(exec, spaceLabel, terminalId) {
  return {
    start({ name, folder, prompt }) {
      if (!terminalId) throw new Error('herdr runner: HC_TERMINAL_ID is not set');
      const space = JSON.parse(exec.read(['hc', 'get', terminalId, '--json'])).labels?.[spaceLabel];
      if (typeof space !== 'string' || space === '') throw new Error(`herdr runner: terminal ${terminalId} has no label ${spaceLabel}`);
      exec.write([
        'herdr-app',
        'do',
        'tab.new',
        '--space',
        space,
        '--name',
        name,
        '--folder',
        folder,
        '--focus',
        'false',
        '--argv',
        JSON.stringify(workerArgv(name, prompt)),
      ]);
    },
  };
}
