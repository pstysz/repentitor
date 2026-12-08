import { groupTitle, workerArgv } from './worker.mjs';

/**
 * @param {string} output
 * @returns {any}
 */
function parseReply(output) {
  try {
    return JSON.parse(output);
  } catch {
    return undefined;
  }
}

/**
 * @param {Parameters<import('./index.mjs').Runner['start']>[0]} worker
 * @returns {{ argv: string[], group: import('./index.mjs').Group | undefined }}
 */
function tabCommand(worker) {
  if ('argv' in worker) return { argv: worker.argv, group: undefined };
  return { argv: workerArgv(worker.name, worker.prompt, worker.resume, worker.args, worker.remoteControl), group: worker.group };
}

/**
 * @param {import('./index.mjs').Exec} exec
 * @param {string} spaceLabel
 * @param {string | undefined} terminalId
 * @returns {import('./index.mjs').Runner}
 */
export function createHerdrRunner(exec, spaceLabel, terminalId) {
  /**
   * @param {string} terminal
   * @param {string} key
   * @param {string} value
   */
  function label(terminal, key, value) {
    try {
      exec.write(['hc', 'label', terminal, `${key}=${value}`]);
    } catch {
      console.error(`warning: ${key} not set on ${terminal}`);
    }
  }

  /** @param {string} terminal */
  function disableRevive(terminal) {
    label(terminal, 'revive.auto', 'off');
  }

  return {
    start(worker) {
      const { name, folder } = worker;
      const { argv, group } = tabCommand(worker);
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
        groupTitle(name, group),
        '--folder',
        folder,
        '--focus',
        'false',
        '--argv',
        JSON.stringify(argv),
      ]);
      const reply = parseReply(output);
      if (reply !== null && typeof reply === 'object' && 'error' in reply)
        throw new Error(`herdr runner: tab.new failed: ${JSON.stringify(reply.error)}`);
      const terminal = reply?.terminal;
      if (typeof terminal === 'string' && terminal !== '') {
        disableRevive(terminal);
        if (group) label(terminal, 'flow.group', group.key);
        return terminal;
      }
      console.error('warning: revive.auto not set, tab.new printed no terminal');
      return undefined;
    },
    send: (terminal, text) => {
      exec.write(['hc', 'send', terminal, text]);
    },
    rename(terminal, name) {
      const tab = JSON.parse(exec.read(['hc', 'get', terminal, '--json'])).labels?.['herdr.tab'];
      if (typeof tab !== 'string' || tab === '') throw new Error(`herdr runner: terminal ${terminal} has no label herdr.tab`);
      const reply = parseReply(exec.write(['herdr-app', 'do', 'tab.rename', '--id', tab, '--name', name]));
      if (reply !== null && typeof reply === 'object' && 'error' in reply)
        throw new Error(`herdr runner: tab.rename failed: ${JSON.stringify(reply.error)}`);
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
