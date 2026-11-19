import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {{
 *   key: string,
 *   title: string,
 *   labels: string[],
 *   dependsOn: (string | number)[],
 *   context: string,
 *   scope: string[],
 *   outOfScope: string[],
 *   owns: string[],
 *   doneWhen: string[],
 * }} Draft
 * @typedef {{ milestone: string, issues: Draft[] }} DraftsFile
 * @typedef {{ draft: Draft, number: number | null, blockedBy: (number | string)[] }} PlannedIssue
 */

const listSections = /** @type {const} */ ([
  ['scope', 'Scope'],
  ['outOfScope', 'Out of scope'],
  ['owns', 'Owns'],
  ['doneWhen', 'Done when'],
]);

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isText(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * @param {any} issue
 * @param {string} name
 * @param {string[]} labels
 * @returns {string[]}
 */
function labelProblems(issue, name, labels) {
  if (!Array.isArray(issue.labels) || issue.labels.length === 0) return [`${name}: labels must hold at least one label`];
  return issue.labels
    .filter((/** @type {unknown} */ label) => !labels.includes(String(label)))
    .map((/** @type {unknown} */ label) => `${name}: label ${label} does not exist`);
}

/**
 * @param {any} issue
 * @param {string} name
 * @returns {string[]}
 */
function sectionProblems(issue, name) {
  const problems = isText(issue.context) ? [] : [`${name}: context must be a non-empty string`];
  for (const [field] of listSections) {
    const items = issue[field];
    if (!Array.isArray(items) || items.length === 0) {
      problems.push(`${name}: ${field} must be a non-empty array`);
      continue;
    }
    items.forEach((item, index) => {
      if (!isText(item)) problems.push(`${name}: ${field} item ${index + 1} must be a non-empty string`);
    });
  }
  return problems;
}

/**
 * @param {any} issue
 * @param {string} name
 * @param {Set<string>} keys
 * @returns {string[]}
 */
function dependencyProblems(issue, name, keys) {
  if (!Array.isArray(issue.dependsOn)) return [`${name}: dependsOn must be an array`];
  return issue.dependsOn.flatMap((/** @type {unknown} */ dependency) => {
    if (typeof dependency === 'string') return keys.has(dependency) ? [] : [`${name}: dependsOn has unknown key ${dependency}`];
    if (Number.isInteger(dependency) && Number(dependency) > 0) return [];
    return [`${name}: dependsOn item ${dependency} must be a draft key or a positive issue number`];
  });
}

/**
 * @param {any[]} issues
 * @returns {string[][]}
 */
function findCycles(issues) {
  /** @type {Map<string, string[]>} */
  const edges = new Map();
  for (const issue of issues) {
    if (!isText(issue.key) || edges.has(issue.key)) continue;
    edges.set(
      issue.key,
      Array.isArray(issue.dependsOn) ? issue.dependsOn.filter((/** @type {unknown} */ dependency) => typeof dependency === 'string') : [],
    );
  }
  /** @type {Map<string, 'open' | 'done'>} */
  const state = new Map();
  /** @type {string[]} */
  const stack = [];
  /** @type {string[][]} */
  const cycles = [];
  const visit = (/** @type {string} */ key) => {
    state.set(key, 'open');
    stack.push(key);
    for (const dependency of edges.get(key) ?? []) {
      if (!edges.has(dependency)) continue;
      if (state.get(dependency) === 'open') cycles.push([...stack.slice(stack.indexOf(dependency)), dependency]);
      else if (!state.has(dependency)) visit(dependency);
    }
    stack.pop();
    state.set(key, 'done');
  };
  for (const key of edges.keys()) if (!state.has(key)) visit(key);
  return cycles;
}

/**
 * @param {any[]} issues
 * @returns {string[]}
 */
function identityProblems(issues) {
  /** @type {string[]} */
  const problems = [];
  const keys = new Set();
  const titles = new Set();
  issues.forEach((issue, index) => {
    const name = isText(issue.key) ? issue.key : `issue ${index + 1}`;
    if (!isText(issue.key)) problems.push(`${name}: key must be a non-empty string`);
    else if (keys.has(issue.key)) problems.push(`${name}: key is not unique`);
    if (!isText(issue.title)) problems.push(`${name}: title must be a non-empty string`);
    else if (titles.has(issue.title)) problems.push(`${name}: title ${issue.title} is not unique`);
    keys.add(issue.key);
    titles.add(issue.title);
  });
  return problems;
}

/**
 * @param {any} file
 * @param {{ labels: string[], milestones: string[] }} known
 * @returns {string[]}
 */
export function validateDrafts(file, { labels, milestones }) {
  if (!Array.isArray(file?.issues)) return ['issues must be an array'];
  /** @type {any[]} */
  const issues = file.issues;
  const keys = new Set(issues.map((issue) => issue.key).filter(isText));
  const problems = milestones.includes(file.milestone) ? [] : [`milestone ${file.milestone} does not exist`];
  problems.push(...identityProblems(issues));
  issues.forEach((issue, index) => {
    const name = isText(issue.key) ? issue.key : `issue ${index + 1}`;
    problems.push(...labelProblems(issue, name, labels), ...sectionProblems(issue, name), ...dependencyProblems(issue, name, keys));
  });
  problems.push(...findCycles(issues).map((cycle) => `cycle: ${cycle.join(' -> ')}`));
  return problems;
}

/**
 * @param {Draft[]} issues
 * @returns {Draft[]}
 */
export function orderDrafts(issues) {
  const keys = new Set(issues.map((issue) => issue.key));
  const placed = new Set();
  const rest = [...issues];
  /** @type {Draft[]} */
  const order = [];
  while (rest.length > 0) {
    const index = rest.findIndex((issue) =>
      issue.dependsOn.every((dependency) => typeof dependency !== 'string' || !keys.has(dependency) || placed.has(dependency)),
    );
    if (index === -1) throw new Error(`cycle among ${rest.map((issue) => issue.key).join(', ')}`);
    const next = /** @type {Draft} */ (rest.splice(index, 1)[0]);
    placed.add(next.key);
    order.push(next);
  }
  return order;
}

/**
 * @param {string | number} dependency
 * @param {Map<string, number>} numbers
 * @returns {number}
 */
function resolve(dependency, numbers) {
  if (typeof dependency === 'number') return dependency;
  const number = numbers.get(dependency);
  if (number === undefined) throw new Error(`no issue number for key ${dependency}`);
  return number;
}

/**
 * @param {Draft} draft
 * @param {Map<string, number>} numbers
 * @param {boolean} [preview]
 * @returns {string}
 */
export function renderBody(draft, numbers, preview = false) {
  const list = (/** @type {string[]} */ items) => items.map((item) => `- ${item}`).join('\n');
  const reference = (/** @type {string | number} */ dependency) =>
    preview && typeof dependency === 'string' && !numbers.has(dependency) ? `${dependency} (new)` : `#${resolve(dependency, numbers)}`;
  const dependsOn = draft.dependsOn.length === 0 ? 'none' : list(draft.dependsOn.map(reference));
  const [scope, outOfScope, owns, doneWhen] = listSections.map(([field, heading]) => `## ${heading}\n${list(draft[field])}`);
  return `${[`## Context\n${draft.context}`, scope, outOfScope, `## Depends on\n${dependsOn}`, owns, doneWhen].join('\n\n')}\n`;
}

/**
 * @param {DraftsFile} file
 * @param {{ number: number, title: string }[]} existing
 * @returns {PlannedIssue[]}
 */
export function planRun(file, existing) {
  /** @type {Map<string, number>} */
  const numbers = new Map();
  for (const draft of file.issues) {
    const match = existing.find((issue) => issue.title === draft.title);
    if (match) numbers.set(draft.key, match.number);
  }
  return orderDrafts(file.issues).map((draft) => ({
    draft,
    number: numbers.get(draft.key) ?? null,
    blockedBy: draft.dependsOn.map((dependency) => (typeof dependency === 'number' ? dependency : (numbers.get(dependency) ?? dependency))),
  }));
}

/**
 * @param {number | null} number
 * @param {string} key
 * @param {string} title
 * @param {(number | string)[]} blockedBy
 * @returns {string}
 */
function formatLine(number, key, title, blockedBy) {
  const blockers = blockedBy.length === 0 ? 'none' : blockedBy.map((blocker) => (typeof blocker === 'number' ? `#${blocker}` : blocker)).join(', ');
  return `${number === null ? 'new' : `#${number}`} ${key} ${title} | blocked by ${blockers}`;
}

/**
 * @param {string} output
 * @returns {number}
 */
export function issueNumberFromUrl(output) {
  const match = /\/issues\/(\d+)\s*$/.exec(output);
  if (!match) throw new Error(`no issue URL in gh output: ${output}`);
  return Number(match[1]);
}

/**
 * @param {PlannedIssue[]} plan
 * @returns {Map<string, number>}
 */
function knownNumbers(plan) {
  return new Map(plan.flatMap(({ draft, number }) => (number === null ? [] : [[draft.key, number]])));
}

/**
 * @param {PlannedIssue[]} plan
 * @returns {string}
 */
export function renderPreview(plan) {
  const numbers = knownNumbers(plan);
  return plan
    .map(({ draft, number }) => {
      const heading = `# ${number === null ? 'new' : `#${number}`} ${draft.key}: ${draft.title}`;
      return `${heading}\n\nLabels: ${draft.labels.join(', ')}\n\n${renderBody(draft, numbers, true)}`;
    })
    .join('\n');
}

/**
 * @param {PlannedIssue[]} plan
 * @param {((entry: PlannedIssue, numbers: Map<string, number>) => number) | null} create
 * @param {(line: string) => void} log
 */
export function runPlan(plan, create, log) {
  const numbers = knownNumbers(plan);
  for (const entry of plan) {
    const { draft } = entry;
    let { number } = entry;
    if (number === null && create) {
      try {
        number = create(entry, numbers);
      } catch (error) {
        throw new Error(`${draft.key}: gh issue create failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      numbers.set(draft.key, number);
    }
    const blockedBy = entry.blockedBy.map((blocker) => (typeof blocker === 'string' ? (numbers.get(blocker) ?? blocker) : blocker));
    log(formatLine(number, draft.key, draft.title, blockedBy));
  }
}

/**
 * @param {string[]} command
 * @returns {string}
 */
function run(command) {
  console.error(`run: ${command.join(' ')}`);
  const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
  return execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

/**
 * @param {string[]} command
 * @returns {any}
 */
function runJson(command) {
  return JSON.parse(run(command));
}

/**
 * @param {Draft} draft
 * @param {string} milestone
 * @param {string} bodyFile
 * @param {number[]} blockers
 * @returns {string[]}
 */
export function createCommand(draft, milestone, bodyFile, blockers) {
  const command = ['gh', 'issue', 'create', '--title', draft.title, '--milestone', milestone];
  for (const label of draft.labels) command.push('--label', label);
  command.push('--body-file', bodyFile);
  if (blockers.length > 0) command.push('--blocked-by', [...new Set(blockers)].join(','));
  return command;
}

/**
 * @param {PlannedIssue} entry
 * @param {string} milestone
 * @param {Map<string, number>} numbers
 * @param {string} directory
 * @returns {number}
 */
function createIssue({ draft, blockedBy }, milestone, numbers, directory) {
  const bodyFile = join(directory, `${draft.key}.md`);
  writeFileSync(bodyFile, renderBody(draft, numbers));
  const blockers = blockedBy.map((blocker) => resolve(blocker, numbers));
  return issueNumberFromUrl(run(createCommand(draft, milestone, bodyFile, blockers)));
}

/**
 * @param {string[]} argv
 */
function main(argv) {
  const dryRun = argv.includes('--dry-run');
  const path = argv.find((arg) => arg !== '--dry-run');
  if (!path) throw new Error('usage: node tools/create-issues.mjs <drafts.json> [--dry-run]');
  const file = JSON.parse(readFileSync(path, 'utf8'));
  const repo = runJson(['gh', 'repo', 'view', '--json', 'nameWithOwner']);
  const labels = runJson(['gh', 'label', 'list', '--json', 'name', '--limit', '200']).map((/** @type {{ name: string }} */ label) => label.name);
  const milestones = runJson(['gh', 'api', `repos/${repo.nameWithOwner}/milestones?state=all&per_page=100`]).map(
    (/** @type {{ title: string }} */ milestone) => milestone.title,
  );
  const problems = validateDrafts(file, { labels, milestones });
  if (problems.length > 0) throw new Error(problems.join('\n'));
  const existing = runJson(['gh', 'issue', 'list', '--milestone', file.milestone, '--state', 'all', '--json', 'number,title', '--limit', '500']);
  const plan = planRun(file, existing);
  if (dryRun) {
    const preview = `${path.replace(/\.json$/, '')}.preview.md`;
    writeFileSync(preview, renderPreview(plan));
    console.error(`preview: ${preview}`);
    runPlan(plan, null, console.log);
    return;
  }
  const directory = mkdtempSync(join(tmpdir(), 'create-issues-'));
  try {
    runPlan(plan, (entry, numbers) => createIssue(entry, file.milestone, numbers, directory), console.log);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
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
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
