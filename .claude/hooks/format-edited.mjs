// PostToolUse: runs `biome check --write` on the file an agent just edited, from the checkout that holds the file.
// A file outside a git repository, a missing file, an unsupported extension or a file that biome.json ignores stays unchanged.
// Prints nothing and always exits 0, so a failed format never breaks an edit.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';

const extensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.jsonc']);

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

try {
  const file = JSON.parse(readFileSync(0, 'utf8'))?.tool_input?.file_path;
  if (typeof file === 'string' && extensions.has(extname(file)) && existsSync(file)) {
    const root = git(dirname(file), 'rev-parse', '--show-toplevel');
    // A fresh worktree has no node_modules, so Biome comes from the main checkout.
    const main = resolve(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'), '..');
    const biome = [root, main].map((dir) => resolve(dir, 'node_modules/.bin/biome')).find((bin) => existsSync(bin));
    if (biome) {
      execFileSync(biome, ['check', '--write', '--no-errors-on-unmatched', file], { cwd: root, stdio: 'ignore', timeout: 20_000 });
    }
  }
} catch {
  // A hook that cannot run leaves the file as the agent wrote it.
}
process.exit(0);
