import { branchOf, findSlot, readFlowConfig, readInput, stateRoot } from './slot.mjs';

const REASON = 'A flow worker asks the owner through `flow ask <N> <file>`, then ends its turn.';

/**
 * @param {any} input
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
export function runQuestion(input, env) {
  const config = readFlowConfig(env.CLAUDE_PROJECT_DIR ?? input.cwd);
  if (config === undefined) return '';
  const slot = findSlot(stateRoot(input.cwd, config.stateDir), input.session_id, branchOf(input.cwd));
  if (slot === undefined) return '';
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: REASON } });
}

if (import.meta.main) {
  try {
    const output = runQuestion(readInput(), process.env);
    if (output) process.stdout.write(output);
  } catch {
    // A failed hook never blocks the question.
  }
  process.exit(0);
}
