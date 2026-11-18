import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join as joinPath } from 'node:path';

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
 *   commits: { sha: string, message: string }[],
 *   runLogs: { id: number, log: string }[],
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
    ...data.commits.map((commit) => ({ source: `commit ${commit.sha}`, text: commit.message })),
    ...data.runLogs.map((run) => ({ source: `run ${run.id}`, text: run.log })),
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
