// SessionStart: prints the branch, the "## Now" section of docs/status.md and .claude/lessons.md.
// Warns when the git hooks are not active, when the git author email is not a GitHub noreply
// address and when gitleaks is missing. Always exits 0, so a failed check never blocks a session.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const cwd = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();

function git(...args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

const lines = [];
try {
  const root = git('rev-parse', '--show-toplevel');
  if (!root) throw new Error('not a git repository');
  lines.push(`Branch: ${git('branch', '--show-current') || 'detached HEAD'}`);

  const hooksPath = git('config', '--get', 'core.hooksPath');
  if (hooksPath !== '.githooks') {
    lines.push(
      `Warning: git core.hooksPath is "${hooksPath || 'unset'}", not ".githooks", so the commit hooks do not run. Run \`npm install\` to set it.`,
    );
  }

  const email = git('config', '--get', 'user.email');
  if (!email.endsWith('@users.noreply.github.com')) {
    lines.push(
      `Warning: git user.email is "${email || 'unset'}", not a users.noreply.github.com address. Set the GitHub noreply address.`,
    );
  }

  try {
    execFileSync('gitleaks', ['version'], { stdio: 'ignore' });
  } catch {
    lines.push('Warning: gitleaks is not on PATH, so the commit hooks fail. Install gitleaks.');
  }

  try {
    const status = readFileSync(join(root, 'docs/status.md'), 'utf8');
    const now = status.match(/^## Now\n[\s\S]*?(?=^## |(?![\s\S]))/m);
    lines.push(now ? `docs/status.md:\n${now[0].trimEnd()}` : 'docs/status.md has no "## Now" section.');
  } catch {
    lines.push('docs/status.md could not be read.');
  }

  try {
    const lessons = readFileSync(join(root, '.claude/lessons.md'), 'utf8');
    lines.push(`.claude/lessons.md:\n${lessons.trimEnd()}`);
  } catch {
    lines.push('.claude/lessons.md could not be read.');
  }
} catch {
  // A check that cannot run prints what it has.
}
process.stdout.write(lines.length ? `${lines.join('\n')}\n` : '', () => process.exit(0));
