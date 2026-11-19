import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join as joinPath, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {{ source: string, text: string }} Item
 * @typedef {{ totalCount: number, nodes: { editedAt: string, diff: string | null }[] }} Edits
 * @typedef {{
 *   issues: any[],
 *   pulls: any[],
 *   issueComments: any[],
 *   reviewComments: any[],
 *   reviews: any[],
 *   commitComments: any[],
 *   milestones: any[],
 *   labels: any[],
 *   repo: any,
 *   renames: any[],
 *   editPages: any[],
 *   commentEdits: { url: string, userContentEdits: Edits }[],
 *   commits: { sha: string, message: string }[],
 *   runLogs: { id: number, attempt: number, workflowName: string, log: string }[],
 * }} GitHubData
 */

/**
 * @param {...(string | null | undefined)} parts
 * @returns {string}
 */
function join(...parts) {
  return parts.map((part) => part ?? '').join('\n');
}

/**
 * @param {string} url
 * @param {Edits} edits
 * @returns {Item[]}
 */
function editItems(url, edits) {
  if (edits.totalCount > edits.nodes.length) {
    throw new Error(`${url}: fetched ${edits.nodes.length} of ${edits.totalCount} edits`);
  }
  return edits.nodes.map((edit) => ({ source: `${url} edit ${edit.editedAt}`, text: edit.diff ?? '' }));
}

/**
 * @param {any[]} editPages
 * @returns {Item[]}
 */
function editPageItems(editPages) {
  const items = [];
  for (const page of editPages) {
    const { repository } = page.data;
    for (const node of (repository.issues ?? repository.pullRequests).nodes) {
      items.push(...editItems(node.url, node.userContentEdits));
      if (node.comments.totalCount > node.comments.nodes.length) {
        throw new Error(`${node.url}: fetched ${node.comments.nodes.length} of ${node.comments.totalCount} comments`);
      }
      for (const comment of node.comments.nodes) items.push(...editItems(comment.url, comment.userContentEdits));
    }
  }
  return items;
}

/**
 * @param {string} log
 * @returns {string}
 */
function logText(log) {
  return log.replace(/^[^\t\n]*\t[^\t\n]*\t(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z(?: |$))?/gm, '');
}

/**
 * Maps fetched GitHub data to the items a scan checks.
 * @param {GitHubData} data
 * @returns {Item[]}
 */
export function toItems(data) {
  const headRefs = new Map(data.pulls.map((pull) => [pull.number, pull.head.ref]));
  return [
    ...data.issues.map((issue) => ({
      source: issue.html_url,
      text: issue.pull_request ? join(issue.title, issue.body, headRefs.get(issue.number)) : join(issue.title, issue.body),
    })),
    ...[...data.issueComments, ...data.reviewComments, ...data.reviews, ...data.commitComments].map((entry) => ({
      source: entry.html_url,
      text: join(entry.body),
    })),
    ...data.milestones.map((milestone) => ({ source: milestone.html_url, text: join(milestone.title, milestone.description) })),
    ...data.labels.map((label) => ({ source: `label ${label.name}`, text: join(label.name, label.description) })),
    { source: 'repository', text: join(data.repo.description, data.repo.homepage, ...(data.repo.topics ?? [])) },
    ...data.renames.map((event) => ({ source: `${event.issue.html_url} rename`, text: join(event.rename.from, event.rename.to) })),
    ...editPageItems(data.editPages),
    ...data.commentEdits.flatMap((node) => editItems(node.url, node.userContentEdits)),
    ...data.commits.map((commit) => ({ source: `commit ${commit.sha}`, text: commit.message })),
    ...data.runLogs
      .filter((run) => run.workflowName !== 'Dependabot Updates')
      .map((run) => ({ source: `run ${run.id} attempt ${run.attempt}`, text: logText(run.log) })),
  ];
}

/**
 * Scans each item with gitleaks and names the item of every finding.
 * @param {Item[]} items
 * @param {string} config
 * @param {string} cwd
 * @returns {string[]} one `<RuleID> <source> line <StartLine>` per finding
 */
export function scanItems(items, config, cwd) {
  const dir = mkdtempSync(joinPath(tmpdir(), 'scan-github-text-'));
  const report = `${dir}.json`;
  try {
    for (const [i, item] of items.entries()) writeFileSync(joinPath(dir, `${i}.txt`), item.text);
    execFileSync(
      'gitleaks',
      [
        'dir',
        dir,
        '--config',
        config,
        '--report-format',
        'json',
        '--report-path',
        report,
        '--redact',
        '--no-banner',
        '--ignore-gitleaks-allow',
        '--exit-code',
        '0',
      ],
      { cwd, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    /** @type {{ RuleID: string, File: string, StartLine: number }[]} */
    const findings = JSON.parse(readFileSync(report, 'utf8'));
    return findings.map((finding) => {
      const item = /** @type {Item} */ (items[Number.parseInt(basename(finding.File), 10)]);
      return `${finding.RuleID} ${item.source} line ${finding.StartLine}`;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(report, { force: true });
  }
}

const MAX_BUFFER = 1024 ** 3;
const MAX_RUNS = 10000;

const EDITS = 'userContentEdits(first: 100) { totalCount nodes { editedAt diff } }';
const QUERY = (/** @type {'issues' | 'pullRequests'} */ kind) => `
query($owner: String!, $name: String!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    ${kind}(first: 40, after: $endCursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number
        url
        ${EDITS}
        comments(first: 100) { totalCount nodes { url ${EDITS} } }
      }
    }
  }
}`;
const NODES_QUERY = `
query($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequestReview { url ${EDITS} }
    ... on PullRequestReviewComment { url ${EDITS} }
    ... on CommitComment { url ${EDITS} }
  }
}`;
const NODES_BATCH = 100;

/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {{ cwd?: string }} [opts]
 * @returns {string}
 */
export function run(cmd, args, opts) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: MAX_BUFFER, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
  } catch (error) {
    const detail = String(/** @type {{ stderr?: unknown }} */ (error).stderr ?? '').trim() || String(error);
    throw new Error(`${cmd} ${args.join(' ')} failed: ${detail}`, { cause: error });
  }
}

/**
 * @param {string} cwd
 * @returns {string}
 */
export function privateConfigPath(cwd) {
  const commonDir = run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd }).trim();
  return resolve(commonDir, '..', 'private', 'gitleaks.toml');
}

/**
 * @param {string} repo
 * @param {string} workDir
 * @returns {GitHubData}
 */
function fetchData(repo, workDir) {
  /**
   * @param {string} path
   * @returns {any[]}
   */
  const rest = (path) => JSON.parse(run('gh', ['api', '--paginate', '--slurp', `repos/${repo}/${path}`])).flat();
  const [owner, name] = /** @type {[string, string]} */ (repo.split('/'));
  /**
   * @param {'issues' | 'pullRequests'} kind
   * @returns {any[]}
   */
  const editPages = (kind) =>
    JSON.parse(run('gh', ['api', 'graphql', '--paginate', '--slurp', '-f', `query=${QUERY(kind)}`, '-f', `owner=${owner}`, '-f', `name=${name}`]));

  /**
   * @param {string[]} ids
   * @returns {any[]}
   */
  const commentEdits = (ids) => {
    const nodes = [];
    for (let i = 0; i < ids.length; i += NODES_BATCH) {
      const args = ids.slice(i, i + NODES_BATCH).flatMap((id) => ['-f', `ids[]=${id}`]);
      nodes.push(...JSON.parse(run('gh', ['api', 'graphql', '-f', `query=${NODES_QUERY}`, ...args])).data.nodes);
    }
    return nodes.filter((node) => node);
  };

  const pulls = rest('pulls?state=all&per_page=100');
  const mirror = joinPath(workDir, 'mirror.git');
  run('git', ['clone', '--mirror', '--quiet', `https://github.com/${repo}.git`, mirror]);
  const log = run('git', ['--git-dir', mirror, 'log', '--all', '--format=%H%x00%B%x1e']);

  const { total_count: totalRuns } = JSON.parse(run('gh', ['api', `repos/${repo}/actions/runs?per_page=1`]));
  const runs = JSON.parse(
    run('gh', ['run', 'list', '--repo', repo, '--limit', String(MAX_RUNS), '--all', '--json', 'databaseId,attempt,workflowName']),
  );
  if (runs.length < totalRuns) throw new Error(`gh run list returned ${runs.length} of ${totalRuns} runs, so older runs may be missing`);

  const reviewComments = rest('pulls/comments?per_page=100');
  const reviews = pulls.flatMap((pull) => rest(`pulls/${pull.number}/reviews?per_page=100`));
  const commitComments = rest('comments?per_page=100');

  return {
    issues: rest('issues?state=all&per_page=100'),
    pulls,
    issueComments: rest('issues/comments?per_page=100'),
    reviewComments,
    reviews,
    commitComments,
    milestones: rest('milestones?state=all&per_page=100'),
    labels: rest('labels?per_page=100'),
    repo: JSON.parse(run('gh', ['api', `repos/${repo}`])),
    renames: rest('issues/events?per_page=100').filter((event) => event.event === 'renamed'),
    editPages: [...editPages('issues'), ...editPages('pullRequests')],
    commentEdits: commentEdits([...reviewComments, ...reviews, ...commitComments].map((entry) => entry.node_id)),
    commits: log
      .split('\x1e')
      .filter((record) => record.includes('\0'))
      .map((record) => {
        const [sha = '', ...message] = record.split('\0');
        return { sha: sha.trim(), message: message.join('\0') };
      }),
    runLogs: runs.flatMap((/** @type {{ databaseId: number, attempt: number, workflowName: string }} */ { databaseId, attempt, workflowName }) =>
      Array.from({ length: attempt }, (_, i) => ({
        id: databaseId,
        attempt: i + 1,
        workflowName,
        log: run('gh', ['run', 'view', String(databaseId), '--attempt', String(i + 1), '--log', '--repo', repo]),
      })),
    ),
  };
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
  if (process.argv.length !== 2) {
    console.error('usage: node tools/scan-github-text.mjs');
    process.exit(2);
  }
  /** @type {string | undefined} */
  let workDir;
  let code = 2;
  try {
    const root = run('git', ['rev-parse', '--show-toplevel']).trim();
    const config = privateConfigPath(root);
    if (!existsSync(config)) throw new Error(`private config not found: ${config}`);
    const repo = JSON.parse(run('gh', ['repo', 'view', '--json', 'nameWithOwner'], { cwd: root })).nameWithOwner;
    workDir = mkdtempSync(joinPath(tmpdir(), 'scan-github-text-'));
    const items = toItems(fetchData(repo, workDir));
    const findings = scanItems(items, config, root);
    for (const finding of findings) console.error(finding);
    console.log(`scanned ${items.length} items`);
    code = findings.length > 0 ? 1 : 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
  } finally {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  }
  process.exit(code);
}
