import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appendLog, branchOf, changeSlot, findSlot, readFlowConfig, readInput, stateRoot } from './slot.mjs';

/**
 * @param {any} input
 * @param {string} stateDir
 * @param {string} reason
 * @param {{ now: () => Date }} deps
 * @returns {string}
 */
function skipped(input, stateDir, reason, deps) {
  try {
    const dir = join(stateRoot(input.cwd, stateDir), 'heartbeat-skips');
    mkdirSync(dir, { recursive: true });
    const name = String(input.session_id ?? 'unknown').replace(/[^\w-]/g, '_');
    writeFileSync(join(dir, `${name}.json`), JSON.stringify({ time: deps.now().toISOString(), reason }));
  } catch {
    // The trace is best effort.
  }
  return '';
}

/**
 * @param {any} input
 * @param {Record<string, string | undefined>} env
 * @param {{ now: () => Date }} deps
 * @returns {string}
 */
export function runHeartbeat(input, env, deps) {
  let stateDir = 'flow';
  try {
    const config = readFlowConfig(env.CLAUDE_PROJECT_DIR ?? input.cwd);
    if (config === undefined) return skipped(input, stateDir, 'no flow config', deps);
    stateDir = config.stateDir;
    const root = stateRoot(input.cwd, stateDir);
    const branch = branchOf(input.cwd);
    const slot = findSlot(root, input.session_id, branch);
    if (slot === undefined) return skipped(input, stateDir, `no slot for branch ${branch}`, deps);
    const heartbeat = deps.now().toISOString();
    const counts = input.agent_id === undefined;
    /** @type {import('./slot.mjs').Slot | undefined} */
    let written;
    const changed = changeSlot(
      root,
      slot.issue,
      (current) => {
        written = counts ? { ...current, heartbeat, turns: (current.turns ?? 0) + 1 } : { ...current, heartbeat };
        return written;
      },
      200,
    );
    if (!changed) return skipped(input, stateDir, `slot ${slot.issue} not written, lock timeout or slot missing`, deps);
    if (!counts || written?.turns !== config.maxTurns + 1) return '';
    appendLog(root, { action: 'stuck-reminder', issue: slot.issue, reason: `maxTurns ${config.maxTurns}`, evidence: written.phase ?? 'no phase' });
    const additionalContext = `Stuck rule: ${config.maxTurns} tool calls in this phase. Stop and ask the owner.`;
    return JSON.stringify({ hookSpecificOutput: { hookEventName: input.hook_event_name, additionalContext } });
  } catch (error) {
    return skipped(input, stateDir, `error ${error instanceof Error ? error.message : String(error)}`, deps);
  }
}

if (import.meta.main) {
  try {
    const output = runHeartbeat(readInput(), process.env, { now: () => new Date() });
    if (output) process.stdout.write(output);
  } catch {
    // A failed hook never blocks the tool call.
  }
  process.exit(0);
}
