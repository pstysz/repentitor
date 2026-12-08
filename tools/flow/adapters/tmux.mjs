import { groupTitle, workerArgv } from './worker.mjs';

/**
 * @param {import('./index.mjs').Exec} exec
 * @returns {import('./index.mjs').Runner}
 */
export function createTmuxRunner(exec) {
  return {
    start(worker) {
      const { name, folder } = worker;
      const group = 'argv' in worker ? undefined : worker.group;
      const argv = 'argv' in worker ? worker.argv : workerArgv(name, worker.prompt, worker.resume, worker.args, worker.remoteControl);
      const output = exec
        .write(['tmux', 'new-window', '-d', '-P', '-F', '#{pane_id}', '-n', groupTitle(name, group), '-c', folder, '--', ...argv])
        .trim();
      return output === '' ? undefined : output;
    },
    send: (terminal, text) => {
      exec.write(['tmux', 'send-keys', '-t', terminal, '-l', '--', text.replace(/;$/, '\\;')]);
      exec.write(['tmux', 'send-keys', '-t', terminal, 'Enter']);
    },
    rename: (terminal, name) => {
      exec.write(['tmux', 'rename-window', '-t', terminal, name]);
    },
    kill: (terminal) => {
      exec.write(['tmux', 'kill-window', '-t', terminal]);
    },
    foreground(terminal) {
      try {
        const pid = Number(exec.read(['tmux', 'display-message', '-p', '-t', terminal, '#{pane_pid}']).trim());
        return Number.isInteger(pid) && pid > 0 ? pid : undefined;
      } catch {
        return undefined;
      }
    },
    self: (env) => env.TMUX_PANE,
    disableRevive() {},
  };
}
