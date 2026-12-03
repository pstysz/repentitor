import { execFileSync } from 'node:child_process';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { branchOf, findSlot, readFlowConfig, readInput, stateRoot } from './slot.mjs';

const reason = "A flow worker's main session edits no code. Dispatch an implementer agent with the change.";

/**
 * @param {any} input
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
export function runMainEdit(input, env) {
  if (input.agent_id !== undefined) return '';
  const target = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (typeof target !== 'string' || target === '') return '';
  const config = readFlowConfig(env.CLAUDE_PROJECT_DIR ?? input.cwd);
  if (config === undefined) return '';
  const slot = findSlot(stateRoot(input.cwd, config.stateDir), input.session_id, branchOf(input.cwd));
  if (slot === undefined) return '';
  const top = resolve(
    input.cwd,
    execFileSync('git', ['rev-parse', '--show-cdup'], { cwd: input.cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(),
  );
  if (config.planDir !== undefined) {
    const inside = relative(join(top, config.planDir), resolve(input.cwd, target));
    if (inside !== '' && inside.split(sep)[0] !== '..' && !isAbsolute(inside)) return '';
  }
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
}

if (import.meta.main) {
  try {
    const output = runMainEdit(readInput(), process.env);
    if (output) process.stdout.write(output);
  } catch {
    // A failed hook never blocks the edit.
  }
  process.exit(0);
}
