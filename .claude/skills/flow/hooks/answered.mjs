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
 * @returns {string}
 */
export function runAnswered(input, env, deps) {
  const config = readFlowConfig(env.CLAUDE_PROJECT_DIR ?? input.cwd);
  if (config === undefined) return '';
  const root = stateRoot(input.cwd, config.stateDir);
  const slot = findSlot(root, input.session_id, branchOf(input.cwd));
  if (slot === undefined) return '';
  const answers = input.tool_response?.answers ?? {};
  const pairs = input.tool_input.questions.map(
    (/** @type {{ question: string }} */ item) => `Question: ${item.question}\nAnswer: ${answers[item.question] ?? ''}`,
  );
  const problems = [];
  const cleared = changeSlot(root, slot.issue, ({ question: _question, questionAt: _questionAt, ...rest }) => rest, 2000);
  if (!cleared) problems.push('slot locked');
  if (config.needsOwner) {
    try {
      deps.gh(['issue', 'edit', String(slot.issue), '--remove-label', config.needsOwner], input.cwd, env);
    } catch (error) {
      problems.push(`label failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  appendLog(root, {
    action: 'answer',
    issue: slot.issue,
    reason: 'owner answered',
    evidence: problems.join('; ') || Object.values(answers).join('\n\n'),
  });
  const additionalContext = [
    `Owner answered the question of issue #${slot.issue}. Post a short record of the question and the answer on the issue with gh issue comment. The owner writes no comment.`,
    ...pairs,
  ].join('\n\n');
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext } });
}

if (import.meta.main) {
  try {
    const output = runAnswered(readInput(), process.env, { gh, now: () => new Date() });
    if (output) process.stdout.write(output);
  } catch {
    // A failed hook never blocks the answer.
  }
  process.exit(0);
}
