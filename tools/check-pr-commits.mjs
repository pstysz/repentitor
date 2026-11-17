import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NOREPLY_SUFFIX = '@users.noreply.github.com';
const GITHUB_COMMITTER = 'noreply@github.com';
const PRIVATE_PATH = /(^|\/)private\//;

/**
 * @param {string[]} args
 * @param {string} cwd
 * @returns {string}
 */
function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/**
 * Checks the author and committer emails and the added or changed paths of every commit in a range.
 * @param {string} range
 * @param {string} cwd
 * @returns {string[]} one message per problem
 */
export function checkCommits(range, cwd) {
  const commits = git(['log', '--format=%h%x00%ae%x00%ce', range, '--'], cwd)
    .split('\n')
    .filter((line) => line !== '');
  const messages = [];
  for (const commit of commits) {
    const [sha, author, committer] = /** @type {[string, string, string]} */ (commit.split('\0'));
    if (!author.endsWith(NOREPLY_SUFFIX)) messages.push(`${sha}: author email ${author} is not a users.noreply.github.com address`);
    if (!committer.endsWith(NOREPLY_SUFFIX) && committer !== GITHUB_COMMITTER) {
      messages.push(`${sha}: committer email ${committer} is neither a users.noreply.github.com address nor ${GITHUB_COMMITTER}`);
    }
    const paths = git(['diff-tree', '-r', '-c', '-z', '--root', '--no-commit-id', '--name-only', '--diff-filter=ACMR', sha], cwd).split('\0');
    for (const path of paths.filter((p) => PRIVATE_PATH.test(p))) messages.push(`${sha}: adds or changes private path ${path}`);
  }
  return messages;
}

/** @returns {boolean} */
function isMainModule() {
  try {
    return realpathSync(/** @type {string} */ (process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const range = process.argv[2];
  if (process.argv.length !== 3 || !range) {
    console.error('usage: node tools/check-pr-commits.mjs <range>');
    process.exit(2);
  }
  try {
    const messages = checkCommits(range, process.cwd());
    const count = git(['rev-list', '--count', range, '--'], process.cwd()).trim();
    for (const message of messages) console.error(message);
    console.log(`checked ${count} commits`);
    process.exit(messages.length > 0 ? 1 : 0);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
}
