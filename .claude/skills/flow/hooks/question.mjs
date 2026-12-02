import { appendLog, branchOf, changeSlot, findSlot, gh, readFlowConfig, readInput, stateRoot } from './slot.mjs';

/**
 * @typedef {{
 *   gh: (args: string[], cwd: string, env: Record<string, string | undefined>) => string,
 *   now: () => Date,
 * }} Deps
 */

/**
 * @param {any} input
 * @param {Record<string, string | undefined>} env
 * @param {Deps} deps
 */
export function runQuestion(input, env, deps) {
  const config = readFlowConfig(env.CLAUDE_PROJECT_DIR ?? input.cwd);
  if (config === undefined) return;
  const root = stateRoot(input.cwd, config.stateDir);
  const slot = findSlot(root, input.session_id, branchOf(input.cwd));
  if (slot === undefined) return;
  const question = input.tool_input.questions.map((/** @type {{ question: string }} */ item) => item.question).join('\n\n');
  const questionAt = deps.now().toISOString();
  const problems = [];
  if (!changeSlot(root, slot.issue, (current) => ({ ...current, question, questionAt }), 2000)) problems.push('slot locked');
  if (config.needsOwner) {
    try {
      deps.gh(['issue', 'edit', String(slot.issue), '--add-label', config.needsOwner], input.cwd, env);
    } catch (error) {
      problems.push(`label failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  appendLog(root, { action: 'question', issue: slot.issue, reason: 'owner asked', evidence: problems.join('; ') || question });
}

if (import.meta.main) {
  try {
    runQuestion(readInput(), process.env, { gh, now: () => new Date() });
  } catch {
    // A failed hook never blocks the question.
  }
  process.exit(0);
}
