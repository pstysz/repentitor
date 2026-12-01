// Stop and UserPromptSubmit: closes the Herdr tab of this session when the session asked for it.
// The request is the file `close-tab` in the scratchpad folder, and it holds the HC_TERMINAL_ID of this session.
// On Stop, a request that equals HC_TERMINAL_ID is deleted and `herdr-app do terminal.kill` starts detached.
// On UserPromptSubmit, the request is deleted, so a close happens only after the turn that wrote it.
// Prints nothing and always exits 0, so a failed close never blocks a turn or a prompt.
import { spawn } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

try {
  const input = JSON.parse(readFileSync(0, 'utf8'));
  const dir = input?.scratchpad_dir;
  if (typeof dir === 'string' && dir) {
    const request = join(dir, 'close-tab');
    const id = process.env.HC_TERMINAL_ID;
    if (input.hook_event_name === 'UserPromptSubmit') {
      unlinkSync(request);
    } else if (input.hook_event_name === 'Stop' && id && /^t[0-9a-z]+$/.test(id) && readFileSync(request, 'utf8').trim() === id) {
      unlinkSync(request);
      spawn('herdr-app', ['do', 'terminal.kill', '--terminal', id], { detached: true, stdio: 'ignore' })
        .on('error', () => {})
        .unref();
    }
  }
} catch {
  // A missing request, bad input or a missing herdr-app leaves everything as it is.
}
process.exit(0);
