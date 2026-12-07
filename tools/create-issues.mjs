import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cli } from './flow/flow.mjs';
import { isMainModule } from './main-module.mjs';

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
 *   parent?: string | number,
 * }} Draft
 * @typedef {{ key: string, title: string, labels: string[], context: string }} Parent
 * @typedef {{ milestone: string, parents?: Parent[], issues: Draft[] }} DraftsFile
 * @typedef {{ draft: Draft, number: number | null, links: number[], blockedBy: (number | string)[], currentParent: number | null }} PlannedIssue
 * @typedef {{ parent: Parent, number: number | null }} PlannedParent
 * @typedef {{ number: number, title: string, links: number[], parent?: number | null }} ExistingIssue
 * @typedef {{ number: number, title: string, state: string, milestone: string | null }} ListedIssue
 * @typedef {{
 *   create: (entry: PlannedIssue, numbers: Map<string, number>) => number,
 *   createParent: (parent: Parent) => number,
 *   link: (number: number, blockers: number[]) => void,
 *   addSubIssue: (parent: number, number: number) => void,
 * }} Actions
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
  if (!Array.isArray(issue.labels)) return [`${name}: labels must be an array`];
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
 * @param {number[]} numbers
 * @returns {string[]}
 */
function dependencyProblems(issue, name, keys, numbers) {
  if (!Array.isArray(issue.dependsOn)) return [`${name}: dependsOn must be an array`];
  return issue.dependsOn.flatMap((/** @type {unknown} */ dependency) => {
    if (typeof dependency === 'string') return keys.has(dependency) ? [] : [`${name}: dependsOn has unknown key ${dependency}`];
    if (!Number.isInteger(dependency) || Number(dependency) <= 0) {
      return [`${name}: dependsOn item ${dependency} must be a draft key or a positive issue number`];
    }
    return numbers.includes(Number(dependency)) ? [] : [`${name}: dependsOn issue #${dependency} does not exist`];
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
 * @param {string} kind
 * @param {Set<unknown>} keys
 * @param {Set<unknown>} titles
 * @returns {string[]}
 */
function identityProblems(issues, kind, keys, titles) {
  /** @type {string[]} */
  const problems = [];
  issues.forEach((issue, index) => {
    const name = isText(issue.key) ? issue.key : `${kind} ${index + 1}`;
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
 * @param {any} issue
 * @param {string} name
 * @param {Set<string>} parentKeys
 * @param {number[]} numbers
 * @returns {string[]}
 */
function parentLinkProblems(issue, name, parentKeys, numbers) {
  const { parent } = issue;
  if (parent === undefined) return [];
  if (typeof parent === 'string') return parentKeys.has(parent) ? [] : [`${name}: parent has unknown key ${parent}`];
  if (!Number.isInteger(parent) || parent <= 0) return [`${name}: parent ${parent} must be a parents key or a positive issue number`];
  return numbers.includes(parent) ? [] : [`${name}: parent issue #${parent} does not exist`];
}

/**
 * @param {any} parent
 * @param {string} name
 * @param {string[]} labels
 * @param {string[]} forbidden
 * @returns {string[]}
 */
function parentProblems(parent, name, labels, forbidden) {
  const problems = labelProblems(parent, name, labels);
  if (Array.isArray(parent.labels)) {
    for (const label of forbidden) {
      if (parent.labels.includes(label)) problems.push(`${name}: label ${label} is not allowed on a parent`);
    }
  }
  if (!isText(parent.context)) problems.push(`${name}: context must be a non-empty string`);
  return problems;
}

/**
 * @param {any} file
 * @param {{ labels: string[], milestones: string[], issues: number[], parentForbidden: string[] }} known
 * @returns {string[]}
 */
export function validateDrafts(file, { labels, milestones, issues: numbers, parentForbidden }) {
  if (!Array.isArray(file?.issues)) return ['issues must be an array'];
  if (file.parents !== undefined && !Array.isArray(file.parents)) return ['parents must be an array'];
  /** @type {any[]} */
  const issues = file.issues;
  /** @type {any[]} */
  const parents = file.parents ?? [];
  const keys = new Set(issues.map((issue) => issue.key).filter(isText));
  const parentKeys = new Set(parents.map((parent) => parent.key).filter(isText));
  const problems = milestones.includes(file.milestone) ? [] : [`milestone ${file.milestone} does not exist`];
  const usedKeys = new Set();
  const usedTitles = new Set();
  problems.push(...identityProblems(parents, 'parent', usedKeys, usedTitles), ...identityProblems(issues, 'issue', usedKeys, usedTitles));
  parents.forEach((parent, index) => {
    problems.push(...parentProblems(parent, isText(parent.key) ? parent.key : `parent ${index + 1}`, labels, parentForbidden));
  });
  issues.forEach((issue, index) => {
    const name = isText(issue.key) ? issue.key : `issue ${index + 1}`;
    problems.push(
      ...labelProblems(issue, name, labels),
      ...sectionProblems(issue, name),
      ...dependencyProblems(issue, name, keys, numbers),
      ...parentLinkProblems(issue, name, parentKeys, numbers),
    );
  });
  const named = new Set(issues.map((issue) => issue.parent));
  for (const key of parentKeys) {
    if (!named.has(key)) problems.push(`${key}: no draft names this parent`);
  }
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
 * @param {Parent} parent
 * @returns {string}
 */
export function renderParentBody({ context }) {
  return `## Context\n${context}\n`;
}

/**
 * @param {DraftsFile} file
 * @param {ExistingIssue[]} existing
 * @param {ListedIssue[]} [listed]
 * @returns {(PlannedParent | PlannedIssue)[]}
 */
export function planRun(file, existing, listed = []) {
  /** @type {Map<string, ExistingIssue>} */
  const matches = new Map();
  for (const draft of file.issues) {
    const match = existing.find((issue) => issue.title === draft.title);
    if (match) matches.set(draft.key, match);
  }
  const numbers = new Map([...matches].map(([key, match]) => [key, match.number]));
  const parents = (file.parents ?? []).map((parent) => {
    const match = listed.find((issue) => issue.state === 'OPEN' && issue.milestone === null && issue.title === parent.title);
    return { parent, number: match?.number ?? null };
  });
  const drafts = orderDrafts(file.issues).map((draft) => ({
    draft,
    number: numbers.get(draft.key) ?? null,
    links: matches.get(draft.key)?.links ?? [],
    blockedBy: draft.dependsOn.map((dependency) => (typeof dependency === 'number' ? dependency : (numbers.get(dependency) ?? dependency))),
    currentParent: matches.get(draft.key)?.parent ?? null,
  }));
  return [...parents, ...drafts];
}

/**
 * @param {(number | string)[]} blockers
 * @returns {string}
 */
function formatBlockers(blockers) {
  return blockers.length === 0 ? 'none' : blockers.map((blocker) => (typeof blocker === 'number' ? `#${blocker}` : blocker)).join(', ');
}

/**
 * @template T
 * @param {string} key
 * @param {string} action
 * @param {() => T} step
 * @returns {T}
 */
function attempt(key, action, step) {
  try {
    return step();
  } catch (error) {
    throw new Error(`${key}: ${action} failed: ${error instanceof Error ? error.message : String(error)}`);
  }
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
 * @param {PlannedParent | PlannedIssue} entry
 * @returns {entry is PlannedIssue}
 */
function isDraftEntry(entry) {
  return 'draft' in entry;
}

/**
 * @param {(PlannedParent | PlannedIssue)[]} plan
 * @returns {Map<string, number>}
 */
function knownNumbers(plan) {
  return new Map(plan.flatMap((entry) => (entry.number === null ? [] : [[isDraftEntry(entry) ? entry.draft.key : entry.parent.key, entry.number]])));
}

/**
 * @param {(PlannedParent | PlannedIssue)[]} plan
 * @returns {string}
 */
export function renderPreview(plan) {
  const numbers = knownNumbers(plan);
  return plan
    .map((entry) => {
      const item = isDraftEntry(entry) ? entry.draft : entry.parent;
      const body = isDraftEntry(entry) ? renderBody(entry.draft, numbers, true) : renderParentBody(entry.parent);
      const heading = `# ${entry.number === null ? 'new' : `#${entry.number}`} ${item.key}: ${item.title}`;
      return `${heading}\n\nLabels: ${item.labels.join(', ') || 'none'}\n\n${body}`;
    })
    .join('\n');
}

/**
 * @param {PlannedIssue} entry
 * @param {(number | string)[]} blockedBy
 * @param {Map<string, number>} numbers
 * @param {Actions | null} actions
 * @returns {string}
 */
function linkMissing({ draft, number, links }, blockedBy, numbers, actions) {
  const missing = [...new Set(blockedBy)].filter((blocker) => typeof blocker === 'string' || !links.includes(blocker));
  if (number === null || missing.length === 0) return '';
  if (!actions) return ` | missing links ${formatBlockers(missing)}`;
  const blockers = missing.map((blocker) => resolve(blocker, numbers));
  attempt(draft.key, 'gh issue edit', () => actions.link(number, blockers));
  return ` | added links ${formatBlockers(missing)}`;
}

/**
 * @param {PlannedIssue} entry
 * @param {Map<string, number>} numbers
 * @param {Actions | null} actions
 * @returns {string}
 */
function parentMissing({ draft, number, currentParent }, numbers, actions) {
  if (number === null || draft.parent === undefined) return '';
  const target = typeof draft.parent === 'number' ? draft.parent : numbers.get(draft.parent);
  if (currentParent !== null) return currentParent === target ? '' : ` | parent #${currentParent} kept`;
  if (target === undefined || !actions) return ` | missing parent ${typeof draft.parent === 'number' ? `#${draft.parent}` : draft.parent}`;
  attempt(draft.key, 'gh issue edit', () => actions.addSubIssue(target, number));
  return ` | added parent #${target}`;
}

/**
 * @param {PlannedParent} entry
 * @param {Map<string, number>} numbers
 * @param {Actions | null} actions
 * @param {(line: string) => void} log
 */
function runParent({ parent, number: planned }, numbers, actions, log) {
  const number = planned ?? (actions ? attempt(parent.key, 'gh issue create', () => actions.createParent(parent)) : null);
  if (number !== null) numbers.set(parent.key, number);
  log(`${number === null ? 'new' : `#${number}`} parent ${parent.key} ${parent.title}`);
}

/**
 * @param {PlannedIssue} entry
 * @param {Map<string, number>} numbers
 * @param {Actions | null} actions
 * @param {(line: string) => void} log
 */
function runDraft(entry, numbers, actions, log) {
  const { draft } = entry;
  const number = entry.number ?? (actions ? attempt(draft.key, 'gh issue create', () => actions.create(entry, numbers)) : null);
  if (number !== null) numbers.set(draft.key, number);
  const blockedBy = entry.blockedBy.map((blocker) => (typeof blocker === 'string' ? (numbers.get(blocker) ?? blocker) : blocker));
  const suffix = linkMissing(entry, blockedBy, numbers, actions) + parentMissing(entry, numbers, actions);
  log(`${number === null ? 'new' : `#${number}`} ${draft.key} ${draft.title} | blocked by ${formatBlockers(blockedBy)}${suffix}`);
}

/**
 * @param {(PlannedParent | PlannedIssue)[]} plan
 * @param {Actions | null} actions
 * @param {(line: string) => void} log
 */
export function runPlan(plan, actions, log) {
  const numbers = knownNumbers(plan);
  for (const entry of plan) {
    if (isDraftEntry(entry)) runDraft(entry, numbers, actions, log);
    else runParent(entry, numbers, actions, log);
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
 * @param {number} [parent]
 * @returns {string[]}
 */
export function createCommand(draft, milestone, bodyFile, blockers, parent) {
  const command = ['gh', 'issue', 'create', '--title', draft.title, '--milestone', milestone];
  for (const label of draft.labels) command.push('--label', label);
  command.push('--body-file', bodyFile);
  if (parent !== undefined) command.push('--parent', String(parent));
  if (blockers.length > 0) command.push('--blocked-by', [...new Set(blockers)].join(','));
  return command;
}

/**
 * @param {Parent} parent
 * @param {string} bodyFile
 * @returns {string[]}
 */
export function parentCommand(parent, bodyFile) {
  const command = ['gh', 'issue', 'create', '--title', parent.title];
  for (const label of parent.labels) command.push('--label', label);
  command.push('--body-file', bodyFile);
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
  const parent = draft.parent === undefined ? undefined : resolve(draft.parent, numbers);
  return issueNumberFromUrl(run(createCommand(draft, milestone, bodyFile, blockers, parent)));
}

/**
 * @param {Parent} parent
 * @param {string} directory
 * @returns {number}
 */
function createParent(parent, directory) {
  const bodyFile = join(directory, `${parent.key}.md`);
  writeFileSync(bodyFile, renderParentBody(parent));
  return issueNumberFromUrl(run(parentCommand(parent, bodyFile)));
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
  /** @type {{ number: number, title: string, state: string, milestone: { title: string } | null, parent: { number: number } | null, blockedBy: { nodes: { number: number }[] } }[]} */
  const all = runJson(['gh', 'issue', 'list', '--state', 'all', '--json', 'number,title,state,milestone,parent,blockedBy', '--limit', '1000']);
  /** @type {import('./flow/config.mjs').FlowConfig} */
  const config = JSON.parse(cli(['config', 'show', '--json'], process.env)).values;
  const parentForbidden = [config.labels.priority, config.labels.parked];
  const problems = validateDrafts(file, { labels, milestones, issues: all.map((issue) => issue.number), parentForbidden });
  if (problems.length > 0) throw new Error(problems.join('\n'));
  const existing = all
    .filter((issue) => issue.milestone?.title === file.milestone)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      links: issue.blockedBy.nodes.map((node) => node.number),
      parent: issue.parent?.number ?? null,
    }));
  const listed = all.map((issue) => ({ number: issue.number, title: issue.title, state: issue.state, milestone: issue.milestone?.title ?? null }));
  const plan = planRun(file, existing, listed);
  if (dryRun) {
    const preview = `${path.replace(/\.json$/, '')}.preview.md`;
    writeFileSync(preview, renderPreview(plan));
    console.error(`preview: ${preview}`);
    runPlan(plan, null, console.log);
    return;
  }
  const directory = mkdtempSync(join(tmpdir(), 'create-issues-'));
  try {
    const actions = {
      create: (/** @type {PlannedIssue} */ entry, /** @type {Map<string, number>} */ numbers) =>
        createIssue(entry, file.milestone, numbers, directory),
      createParent: (/** @type {Parent} */ parent) => createParent(parent, directory),
      link: (/** @type {number} */ number, /** @type {number[]} */ blockers) => {
        run(['gh', 'issue', 'edit', String(number), '--add-blocked-by', blockers.join(',')]);
      },
      addSubIssue: (/** @type {number} */ parent, /** @type {number} */ number) => {
        run(['gh', 'issue', 'edit', String(parent), '--add-sub-issue', String(number)]);
      },
    };
    runPlan(plan, actions, console.log);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

if (isMainModule(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
