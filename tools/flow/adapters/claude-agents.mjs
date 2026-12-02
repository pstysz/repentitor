/**
 * @param {import('./index.mjs').Exec} exec
 * @returns {import('./index.mjs').Sessions}
 */
export function createClaudeAgentsSessions(exec) {
  return {
    list: () => JSON.parse(exec.read(['claude', 'agents', '--json'])),
    loginExpiresAt: () => JSON.parse(exec.read(['claude', 'auth', 'status', '--json'])).loginExpiresAt,
  };
}
