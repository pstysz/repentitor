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
    start({ name, folder, prompt, resume, args, remoteControl }) {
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
        JSON.stringify(workerArgv(name, prompt, resume, args, remoteControl)),
      ]);
      let reply;
      try {
        reply = JSON.parse(output);
      } catch {
        reply = undefined;
      }
      if (reply !== null && typeof reply === 'object' && 'error' in reply)
        throw new Error(`herdr runner: tab.new failed: ${JSON.stringify(reply.error)}`);
      const terminal = reply?.terminal;
      if (typeof terminal === 'string' && terminal !== '') {
        disableRevive(terminal);
        return terminal;
      }
      console.error('warning: revive.auto not set, tab.new printed no terminal');
      return undefined;
    },
    send: (terminal, text) => {
      exec.write(['hc', 'send', terminal, text]);
    },
    kill: (terminal) => {
      exec.write(['herdr-app', 'do', 'terminal.kill', '--terminal', terminal]);
    },
    foreground(terminal) {
      try {
        return JSON.parse(exec.read(['hc', 'get', terminal, '--json'])).foreground?.pid;
      } catch {
        return undefined;
      }
    },
    self: (env) => env.HC_TERMINAL_ID,
    disableRevive,
  };
}
