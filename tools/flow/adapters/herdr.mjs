import { workerArgv } from './worker.mjs';

/**
 * @param {import('./index.mjs').Exec} exec
 * @param {string} spaceLabel
 * @param {string | undefined} terminalId
 * @returns {import('./index.mjs').Runner}
 */
export function createHerdrRunner(exec, spaceLabel, terminalId) {
  /** @param {string} terminal */
  function disableRevive(terminal) {
    try {
      exec.write(['hc', 'label', terminal, 'revive.auto=off']);
    } catch {
      console.error(`warning: revive.auto not set on ${terminal}`);
    }
  }

  return {
    start({ name, folder, prompt, resume }) {
      if (!terminalId) throw new Error('herdr runner: HC_TERMINAL_ID is not set');
      const space = JSON.parse(exec.read(['hc', 'get', terminalId, '--json'])).labels?.[spaceLabel];
      if (typeof space !== 'string' || space === '') throw new Error(`herdr runner: terminal ${terminalId} has no label ${spaceLabel}`);
      const output = exec.write([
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
        JSON.stringify(workerArgv(name, prompt, resume)),
      ]);
      let terminal;
      try {
        terminal = JSON.parse(output).terminal;
      } catch {
        terminal = undefined;
      }
      if (typeof terminal === 'string' && terminal !== '') disableRevive(terminal);
      else console.error('warning: revive.auto not set, tab.new printed no terminal');
    },
    disableRevive,
  };
}
