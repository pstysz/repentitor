import { UPKEEP_PREFIX } from './upkeep.mjs';

const UPDATE_PREFIX = `${UPKEEP_PREFIX}update.`;
const EXCLUDE_MARKDOWN = ':(exclude)*.md';
const NAME_SECTIONS = ['Scope', 'Done when'];

/**
 * @param {string} text
 * @returns {string[]}
 */
function backticked(text) {
  return [...text.matchAll(/`([^`\n]+)`/g)].map((match) => /** @type {string} */ (match[1]));
}

/**
 * @param {string} text
 * @returns {string[]}
 */
function lines(text) {
  return text.split('\n').filter((line) => line !== '');
}

/**
 * @param {string} text
 * @returns {string[]}
 */
export function issuePaths(text) {
  return backticked(text)
    .map((token) => token.replace(/#.*$/, '').replace(/:\d+(?:-\d+)?$/, ''))
    .filter((path) => /^[\w.@+-][\w.@+/-]*$/.test(path) && !path.includes('..') && (path.includes('/') || /\.[A-Za-z]\w*$/.test(path)));
}

/**
 * @param {string} body
 * @returns {string[]}
 */
export function issueNames(body) {
  let inside = false;
  /** @type {string[]} */
  const names = [];
  for (const line of body.split('\n')) {
    const heading = /^(#{1,3})\s+(.+?)\s*$/.exec(line);
    if (heading) {
      inside = /** @type {string} */ (heading[1]).length >= 2 && NAME_SECTIONS.includes(/** @type {string} */ (heading[2]));
    } else if (inside) {
      names.push(...backticked(line).filter((token) => /^[A-Za-z_]\w*(\(\))?$/.test(token)));
    }
  }
  return [...new Set(names.map((name) => name.replace(/\(\)$/, '')))];
}

/**
 * @param {{ createdAt: string, comments: { body: string, createdAt: string }[] }} history
 * @returns {string}
 */
export function sinceTime({ createdAt, comments }) {
  const updates = comments.filter((comment) => comment.body.startsWith(UPDATE_PREFIX)).map((comment) => comment.createdAt);
  return [createdAt, ...updates].sort().at(-1) ?? createdAt;
}

/**
 * @param {(command: string[]) => string} read
 * @param {string} ref
 * @param {string} name
 * @returns {boolean}
 */
function holds(read, ref, name) {
  try {
    read(['git', 'grep', '-q', '-F', '-w', '-e', name, ref, '--', EXCLUDE_MARKDOWN]);
    return true;
  } catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 1) return false;
    throw error;
  }
}

/**
 * @param {{ number: number, baseRef: string, read: (command: string[]) => string, tracker: Pick<import('./adapters/index.mjs').Tracker, 'history' | 'laterIssues'> }} options
 * @returns {string[]}
 */
export function freshness({ number, baseRef, read, tracker }) {
  const history = tracker.history(number);
  const since = sinceTime(history);
  const paths = [...new Set([history.body, ...history.comments.map((comment) => comment.body)].flatMap(issuePaths))];
  const commits = paths.length === 0 ? [] : lines(read(['git', 'log', '--format=%h %s', `--since=${since}`, baseRef, '--', ...paths]));
  const names = issueNames(history.body);
  const base = names.length === 0 ? '' : read(['git', 'rev-list', '-1', `--before=${since}`, baseRef]);
  const gone =
    base === ''
      ? []
      : names
          .filter((name) => holds(read, base, name) && !holds(read, baseRef, name))
          .map((name) => {
            const evidence = lines(read(['git', 'log', `-G${name}`, '--format=%h %s', `--since=${since}`, baseRef, '--', EXCLUDE_MARKDOWN])).find(
              (line) => {
                const sha = /** @type {string} */ (line.split(' ')[0]);
                return holds(read, `${sha}^`, name) && !holds(read, sha, name);
              },
            );
            return `gone ${name} ${evidence ?? '-'}`;
          });
  const later = tracker
    .laterIssues(history.milestone, since)
    .filter((issue) => issue.number !== number && (history.milestone !== null || issue.labels.some((label) => history.labels.includes(label))));
  const evidence = [
    ...commits.map((commit) => `commit ${commit}`),
    ...gone,
    ...later.map((issue) => `issue #${issue.number} ${issue.state} ${issue.title}`),
  ];
  const verdict = gone.length > 0 ? 'update' : evidence.length > 0 ? 'judge' : 'current';
  return [`since ${since}`, ...evidence, `verdict ${verdict}`];
}
