import { appendLog, branchOf, changeSlot, findSlot, readFlowConfig, readInput, stateRoot } from './slot.mjs';

/**
 * @param {any} input
 * @param {Record<string, string | undefined>} env
 * @param {{ now: () => Date }} deps
 * @returns {string}
 */
export function runHeartbeat(input, env, deps) {
  const config = readFlowConfig(env.CLAUDE_PROJECT_DIR ?? input.cwd);
  if (config === undefined) return '';
  const root = stateRoot(input.cwd, config.stateDir);
  const slot = findSlot(root, input.session_id, branchOf(input.cwd));
  if (slot === undefined) return '';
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
  if (!changed || !counts || written?.turns !== config.maxTurns + 1) return '';
  appendLog(root, { action: 'stuck-reminder', issue: slot.issue, reason: `maxTurns ${config.maxTurns}`, evidence: written.phase ?? 'no phase' });
  const additionalContext = `Stuck rule: ${config.maxTurns} tool calls in this phase. Stop and ask the owner.`;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: input.hook_event_name, additionalContext } });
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
