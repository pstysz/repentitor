import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { createAdapters } from './flow/adapters/index.mjs';
import { cli, gitCommonDir, listSlots, readCommand, readOnlyExec, slotsDir, staleLookup } from './flow/flow.mjs';
import { authorProblem, boardProblem, branchProblem, claimProblem, parkedProblem } from './flow/start-issue.mjs';
import { isMainModule } from './main-module.mjs';

/**
 * @typedef {{
 *   number: number,
 *   title: string,
 *   state: string,
 *   milestone: { title: string } | null,
 *   assignees: { login: string }[],
 *   labels: { name: string }[],
 *   blockedBy: { nodes: { state: string, number: number, url: string }[] },
 *   projectItems: { title: string, status?: { name: string } | null }[],
 *   subIssuesSummary: { total: number },
 *   authorAssociation?: string | undefined,
 * }} Issue
 * @typedef {{ priority: string, first?: string | undefined }} OrderLabels
 */

/**
 * @param {string[]} argv
 * @returns {{ json: boolean, first: string | undefined }}
 */
export function orderOptions(argv) {
  const { values } = parseArgs({ args: argv, options: { json: { type: 'boolean' }, 'first-label': { type: 'string' } } });
  return { json: values.json === true, first: values['first-label'] };
}

/**
 * @param {Issue[]} issues
 * @param {string} lines
 * @returns {Issue[]}
 */
export function withRoles(issues, lines) {
  const roles = new Map(
    lines
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const [number, role] = line.split('\t');
        return [Number(number), role];
      }),
  );
  return issues.map((issue) => ({ ...issue, authorAssociation: roles.get(issue.number) }));
}

/**
 * @param {Issue} issue
 * @param {{ worktrees: string, local: string, remote: string }} refs
 * @param {{ parked: string, question: string, inProgress: string }} names
 * @returns {string | null}
 */
export function startProblem(issue, refs, names) {
  const author = authorProblem(issue.authorAssociation);
  if (author !== null) return author;
  const label = [names.parked, names.question].find((name) => issue.labels.some((item) => item.name === name));
  if (label !== undefined) return `label ${label}`;
  const open = issue.blockedBy.nodes.filter((node) => node.state === 'OPEN');
  if (open.length > 0) return `blocked by ${open.map((node) => `#${node.number}`).join(' ')}`;
  if (branchProblem(issue.number, refs) !== null || boardProblem(issue.projectItems, names.inProgress) !== null) return 'claimed';
  return claimProblem(issue, '') === null ? null : 'assigned';
}

/**
 * @param {Issue[]} issues
 * @param {{ worktrees: string, local: string, remote: string }} refs
 * @param {{ parked: string, question: string, inProgress: string }} names
 * @returns {Issue[]}
 */
export function startable(issues, refs, names) {
  return issues.filter((issue) => issue.subIssuesSummary.total === 0 && startProblem(issue, refs, names) === null);
}

/**
 * @param {Issue[]} issues
 * @param {{ worktrees: string, local: string, remote: string }} refs
 * @param {{ parked: string, question: string, inProgress: string }} names
 * @param {number[]} exitChecks
 * @param {OrderLabels} order
 * @returns {{ number: number, title: string, cause: string }[]}
 */
export function skippedOf(issues, refs, names, exitChecks, order) {
  const { stage, backlog } = byPlan(
    issues.filter((issue) => issue.subIssuesSummary.total === 0),
    order,
  );
  return queueOf(stage, backlog, order).flatMap((issue) => {
    const cause = startProblem(issue, refs, names) ?? (exitChecks.includes(issue.number) ? 'exit checks before dependencies' : null);
    return cause === null ? [] : [{ number: issue.number, title: issue.title, cause }];
  });
}

/**
 * @param {Issue[]} issues
 * @param {string} parkedLabel
 * @returns {Issue[]}
 */
export function parkedIssues(issues, parkedLabel) {
  return issues.filter((issue) => parkedProblem(issue.labels, parkedLabel) !== null);
}

/**
 * @param {Issue[]} issues
 * @param {OrderLabels} order
 * @returns {{ stage: Issue[], backlog: Issue[] }}
 */
export function byPlan(issues, { first }) {
  const sorted = issues.toSorted((a, b) => a.number - b.number);
  const planned = (/** @type {Issue} */ issue) =>
    issue.milestone !== null || (first !== undefined && issue.labels.some((label) => label.name === first));
  return {
    stage: sorted.filter(planned),
    backlog: sorted.filter((issue) => !planned(issue)),
  };
}

/**
 * @param {Issue[]} stage
 * @param {Issue[]} backlog
 * @param {OrderLabels} order
 * @returns {Issue[]}
 */
export function queueOf(stage, backlog, { priority, first }) {
  const hasLabel = (/** @type {Issue} */ issue, /** @type {string} */ name) => issue.labels.some((label) => label.name === name);
  const labelled = (/** @type {Issue} */ issue) => hasLabel(issue, priority);
  return [
    ...stage.filter((issue) => first !== undefined && hasLabel(issue, first)),
    ...stage.filter((issue) => first === undefined || !hasLabel(issue, first)),
    ...backlog.filter(labelled),
    ...backlog.filter((issue) => !labelled(issue)),
  ];
}

/**
 * @param {Issue[]} issues
 * @returns {{ number: number, title: string, labels: string[] }[]}
 */
export function orderEntries(issues) {
  return issues.map(({ number, title, labels }) => ({ number, title, labels: labels.map((label) => label.name) }));
}

/**
 * @param {Issue} issue
 * @returns {string}
 */
export function formatIssue(issue) {
  return `#${issue.number} [${issue.milestone?.title ?? 'no milestone'}] ${issue.title}`;
}

/**
 * @param {number} held
 * @param {number} cap
 * @returns {string}
 */
export function freeSlotsLine(held, cap) {
  return `free slots: ${Math.max(cap - held, 0)} of ${cap}`;
}

/**
 * @param {string} dir
 * @param {(slot: import('./flow/flow.mjs').Slot) => boolean} isStale
 * @returns {number}
 */
export function heldSlots(dir, isStale) {
  return listSlots(dir).filter((slot) => !isStale(slot)).length;
}

/**
 * @typedef {{ number: number, state: string, milestone: { title: string } | null, labels: { name: string }[], body: string }} StageIssue
 * @typedef {{ title: string, state: string }} Milestone
 * @typedef {{ file: string, text: string }} Spec
 * @typedef {{ roadmap: string, specs: Spec[], milestones: Milestone[], issues: StageIssue[] }} StageData
 */

/**
 * @param {string} text
 * @returns {string}
 */
function escapePattern(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * @param {string} text
 * @param {string} heading
 * @returns {string | null}
 */
function section(text, heading) {
  const start = text.match(new RegExp(`^${heading}\\n`, 'm'));
  if (start?.index === undefined) return null;
  const rest = text.slice(start.index + start[0].length);
  const end = rest.search(/^## /m);
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * @param {string} text
 * @param {string[]} headings
 * @returns {string[]}
 */
function namedHeadings(text, headings) {
  let rest = text;
  return headings
    .toSorted((a, b) => b.length - a.length)
    .filter((heading) => {
      const next = rest.replace(new RegExp(`(?<![A-Za-z])${escapePattern(heading)}(?![A-Za-z])`, 'g'), ' ');
      const found = next !== rest;
      rest = next;
      return found;
    });
}

/**
 * @param {string} text
 * @returns {string[]}
 */
function specHeadings(text) {
  return [...text.matchAll(/^#{2,3} (.+)$/gm)].map((match) => (match[1] ?? '').trim()).filter((heading) => heading !== 'Order of work');
}

/**
 * @param {StageIssue} issue
 * @param {Spec} spec
 * @returns {string[]}
 */
function coveredSections(issue, spec) {
  const context = section(issue.body, '## Context') ?? '';
  if (!context.includes(`\`${spec.file}\``)) return [];
  const headings = specHeadings(spec.text);
  let from = 0;
  return [...context.matchAll(/ (sections?)\b(?: of `(docs\/specs\/[^`]+)`)?| of `(docs\/specs\/[^`]+)`/g)].flatMap((match) => {
    const [phrase, word, sectionFile, bareFile] = match;
    const start = Math.max(from, context.lastIndexOf('.', match.index) + 1, context.lastIndexOf('\n', match.index) + 1);
    const text = context.slice(start, match.index);
    const last = headings.filter((heading) => text === heading || text.endsWith(` ${heading}`)).toSorted((a, b) => b.length - a.length)[0];
    if (last === undefined) return [];
    from = match.index + phrase.length;
    const other = sectionFile ?? bareFile;
    if (other !== undefined && other !== spec.file) return [];
    if (word === undefined) return [last, ...parentSections(spec.text, last)];
    return word === 'sections' ? namedHeadings(text, headings) : [last];
  });
}

/**
 * @param {string} text
 * @param {string} heading
 * @returns {string[]}
 */
function parentSections(text, heading) {
  const index = text.match(new RegExp(`^### ${escapePattern(heading)}$`, 'm'))?.index;
  if (index === undefined) return [];
  const parent = [...text.slice(0, index).matchAll(/^## (.+)$/gm)].at(-1)?.[1];
  return parent === undefined ? [] : [parent.trim()];
}

/**
 * @param {Milestone[]} milestones
 * @returns {(Milestone & { stage: number })[]}
 */
function stages(milestones) {
  return milestones
    .flatMap((milestone) => {
      const stage = milestone.title.match(/^Stage (\d+): /)?.[1];
      return stage === undefined ? [] : [{ ...milestone, stage: Number(stage) }];
    })
    .toSorted((a, b) => a.stage - b.stage);
}

/**
 * @param {Spec[]} specs
 * @param {number} stage
 * @returns {Spec | undefined}
 */
function stageSpec(specs, stage) {
  return specs.find((spec) => spec.text.match(/^Status:.*roadmap\.md#stage-(\d+)-/m)?.[1] === String(stage));
}

/**
 * @param {Spec | undefined} spec
 * @param {string} milestone
 * @param {StageIssue[]} issues
 * @returns {'spec' | 'issues' | 'close' | null}
 */
function stageStep(spec, milestone, issues) {
  if (spec === undefined) return 'spec';
  const order = section(spec.text, '## Order of work');
  if (order === null) return 'spec';
  const numbered = [...order.matchAll(/^\d+\. .*(?:\n[ \t]+\S.*)*/gm)].map((match) => match[0]).join('\n');
  const work = namedHeadings(numbered, specHeadings(spec.text));
  if (work.length === 0) return 'spec';
  const own = issues.filter((issue) => issue.milestone?.title === milestone);
  const covered = new Set(own.flatMap((issue) => coveredSections(issue, spec)));
  if (work.every((heading) => covered.has(heading))) return own.some((issue) => issue.state === 'OPEN') ? null : 'close';
  const named = [...order.matchAll(/#(\d+)/g)].map((match) => Number(match[1]));
  const waits = issues.some((issue) => named.includes(issue.number) && issue.state === 'OPEN' && issue.milestone?.title !== milestone);
  return waits ? null : 'issues';
}

/**
 * @param {StageData} data
 * @returns {{ milestone: string, step: 'spec' | 'issues' | 'close' }[]}
 */
export function stageSteps({ specs, milestones, issues }) {
  return stages(milestones)
    .filter((milestone) => milestone.state === 'open')
    .flatMap(({ title, stage }) => {
      const step = stageStep(stageSpec(specs, stage), title, issues);
      return step === null ? [] : [{ milestone: title, step }];
    });
}

/**
 * @param {{ milestone: string, step: string }[]} steps
 * @param {StageIssue[]} issues
 * @param {string | undefined} label
 * @returns {{ step: string, milestone: string }[]}
 */
export function planningOf(steps, issues, label) {
  if (label === undefined) return [];
  return steps.flatMap(({ milestone, step }) => {
    if (step !== 'spec' && step !== 'issues') return [];
    const planned = issues.some(
      (issue) => issue.state === 'OPEN' && issue.milestone?.title === milestone && issue.labels.some((item) => item.name === label),
    );
    return planned ? [] : [{ step, milestone }];
  });
}

/**
 * @param {{ milestone: string, step: string }[]} steps
 * @returns {{ argument: string, title: string }[]}
 */
export function closableOf(steps) {
  return steps.flatMap(({ milestone, step }) => {
    const argument = milestone.match(/^Stage (\d+): /)?.[1];
    return step === 'close' && argument !== undefined ? [{ argument, title: milestone }] : [];
  });
}

/**
 * @param {StageData} data
 * @returns {number[]}
 */
export function waitingExitChecks({ roadmap, specs, milestones, issues }) {
  return stages(milestones).flatMap(({ title, stage }) => {
    const spec = stageSpec(specs, stage);
    if (spec === undefined) return [];
    const dependencies = section(roadmap, `## Stage ${stage}: .*`)?.match(/^- Dependencies:.*$/m)?.[0] ?? '';
    const names = [...dependencies.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    const open = milestones.some((milestone) => milestone.state === 'open' && names.some((name) => milestone.title.endsWith(`: ${name}`)));
    if (!open) return [];
    return issues
      .filter((issue) => issue.milestone?.title === title && coveredSections(issue, spec).includes('Exit checks'))
      .map((issue) => issue.number);
  });
}

/**
 * @param {string[]} command
 * @returns {string}
 */
function read(command) {
  const [file, ...args] = /** @type {[string, ...string[]]} */ (command);
  return execFileSync(file, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

export function fetchOrigin() {
  execFileSync('git', ['fetch', '--quiet', '--prune', 'origin'], { stdio: ['ignore', 2, 'inherit'] });
}

function main() {
  /** @type {import('./flow/config.mjs').FlowConfig} */
  const config = JSON.parse(cli(['config', 'show', '--json'], process.env)).values;
  const { tracker } = createAdapters(config, readOnlyExec(read), process.env);
  const { json, first } = orderOptions(process.argv.slice(2));
  if (!json) {
    console.log(
      freeSlotsLine(heldSlots(slotsDir(gitCommonDir(readCommand), config.stateDir), staleLookup(readCommand, tracker.issueState)), config.slotCap),
    );
  }
  fetchOrigin();
  const issues = withRoles(
    JSON.parse(
      read([
        'gh',
        'issue',
        'list',
        '--state',
        'open',
        '--limit',
        '500',
        '--json',
        'number,title,state,milestone,assignees,labels,blockedBy,projectItems,subIssuesSummary',
      ]),
    ),
    read(['gh', 'api', '--paginate', 'repos/{owner}/{repo}/issues?state=open&per_page=100', '--jq', '.[] | [.number, .author_association] | @tsv']),
  );
  const refs = {
    worktrees: read(['git', 'worktree', 'list', '--porcelain']),
    local: read(['git', 'branch', '--format=%(refname:short)']),
    remote: read(['git', 'branch', '-r', '--format=%(refname:short)']),
  };
  /** @type {Milestone[]} */
  const milestones = JSON.parse(read(['gh', 'api', 'repos/{owner}/{repo}/milestones?state=all&per_page=100']));
  if (milestones.length >= 100) throw new Error('next-issues: the milestone list holds 100 entries and may be cut off.');
  /** @type {StageIssue[]} */
  const all = JSON.parse(read(['gh', 'issue', 'list', '--state', 'all', '--limit', '5000', '--json', 'number,state,milestone,labels,body']));
  if (all.length >= 5000) throw new Error('next-issues: the issue list holds 5000 entries and may be cut off.');
  const specs = read(['git', 'ls-tree', '--name-only', 'origin/main', 'docs/specs/'])
    .split('\n')
    .map((file) => ({ file, text: read(['git', 'show', `origin/main:${file}`]) }));
  const data = { roadmap: read(['git', 'show', 'origin/main:docs/roadmap.md']), specs, milestones, issues: all };
  const exitChecks = waitingExitChecks(data);
  const startNames = { parked: config.labels.parked, question: config.labels.question, inProgress: config.board.inProgress };
  const order = { priority: config.labels.priority, first };
  const { stage, backlog } = byPlan(
    startable(issues, refs, startNames).filter((issue) => !exitChecks.includes(issue.number)),
    order,
  );
  const steps = stageSteps(data);
  if (json) {
    console.log(
      JSON.stringify({
        issues: orderEntries(queueOf(stage, backlog, order)),
        closable: closableOf(steps),
        planning: planningOf(steps, all, config.labels.planning),
        skipped: skippedOf(issues, refs, startNames, exitChecks, order),
      }),
    );
    return;
  }
  for (const issue of stage) console.log(formatIssue(issue));
  if (steps.length > 0) {
    console.log('stages:');
    for (const line of steps) console.log(`${line.step} [${line.milestone}]`);
  }
  if (backlog.length > 0) {
    console.log('backlog:');
    for (const issue of backlog) console.log(formatIssue(issue));
  }
  const parked = parkedIssues(issues, config.labels.parked);
  if (parked.length > 0) {
    console.log('parked:');
    for (const issue of parked) console.log(formatIssue(issue));
  }
}

if (isMainModule(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
