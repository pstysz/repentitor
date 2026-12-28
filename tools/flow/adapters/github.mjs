import { createHash } from 'node:crypto';
import { baseRemote } from '../config-command.mjs';
import { UPKEEP_PREFIX } from '../upkeep.mjs';

export const collaboratorRoles = ['OWNER', 'COLLABORATOR'];
export const trustedBotRole = 'trusted-bot';

export const PROJECT_ITEM_QUERY =
  'query($owner:String!,$name:String!,$number:Int!,$field:String!){repository(owner:$owner,name:$name){issue(number:$number){projectItems(first:20){nodes{id project{id title field(name:$field){... on ProjectV2SingleSelectField{id options{id name}}}}}}}}}';

/** @typedef {{ id: string, options?: { id: string, name: string }[] }} StatusField */

/**
 * @param {{ data: { repository: { issue: { projectItems: { nodes: { id: string, project: { id: string, title: string, field: { id?: string, options?: { id: string, name: string }[] } | null } }[] } } } } }} response
 * @param {number} issue
 * @param {string} projectTitle
 * @param {import('../config.mjs').FlowConfig['board']} board
 * @returns {{ itemId: string, projectId: string, field: StatusField }}
 */
export function findBoardItem(response, issue, projectTitle, board) {
  const item = response.data.repository.issue.projectItems.nodes.find(({ project }) => project.title === projectTitle);
  if (!item) throw new Error(`project item of issue ${issue} not found`);
  const { field } = item.project;
  if (field?.id === undefined) throw new Error(`project field ${board.statusField} not found`);
  return { itemId: item.id, projectId: item.project.id, field: { ...field, id: field.id } };
}

/**
 * @param {StatusField} field
 * @param {import('../config.mjs').FlowConfig['board']} board
 * @returns {string}
 */
export function findStatusOption(field, board) {
  const option = field.options?.find((candidate) => candidate.name === board.inProgress);
  if (!option) throw new Error(`${board.statusField} option ${board.inProgress} not found`);
  return option.id;
}

const OPTIONS_QUERY = 'query($id: ID!) { node(id: $id) { ... on ProjectV2SingleSelectField { options { id name color description } } } }';

/**
 * @param {{ id?: string, name: string, color: string, description: string }} option
 * @returns {string}
 */
function optionInput({ id, name, color, description }) {
  if (!/^[A-Z]+$/.test(color)) throw new Error(`option ${name} has an unexpected color ${color}`);
  const identity = id === undefined ? '' : `id: ${JSON.stringify(id)}, `;
  return `{ ${identity}name: ${JSON.stringify(name)}, color: ${color}, description: ${JSON.stringify(description)} }`;
}

/**
 * @param {{ number: number, title: string, parent: { number: number, title: string } | null }} issue
 * @returns {import('./index.mjs').Group}
 */
function groupOf({ number, title, parent }) {
  return parent ? { key: `parent:${parent.number}`, name: parent.title } : { key: `issue:${number}`, name: title };
}

const PASSING_RESULTS = ['SUCCESS', 'NEUTRAL', 'SKIPPED'];
const UNFINISHED_RESULTS = ['PENDING', 'EXPECTED'];

/**
 * @param {{ name?: string, context?: string, workflowName?: string, state?: string, conclusion?: string, startedAt?: string }[]} rollup
 * @returns {{ failedChecks: string[], unfinished: boolean }}
 */
function checkResults(rollup) {
  /** @type {Map<string, { name: string, startedAt: string, result: string }>} */
  const newest = new Map();
  for (const check of rollup) {
    const name = check.name ?? check.context ?? '';
    const key = `${check.workflowName ?? ''}/${name}`;
    const startedAt = check.startedAt ?? '';
    if (startedAt >= (newest.get(key)?.startedAt ?? '')) newest.set(key, { name, startedAt, result: check.state ?? (check.conclusion || 'PENDING') });
  }
  const checks = [...newest.values()];
  return {
    failedChecks: checks.filter(({ result }) => !PASSING_RESULTS.includes(result) && !UNFINISHED_RESULTS.includes(result)).map(({ name }) => name),
    unfinished: checks.some(({ result }) => UNFINISHED_RESULTS.includes(result)),
  };
}

/**
 * @param {string} url
 * @returns {{ nameWithOwner: string, owner: string }}
 */
export function repositoryOf(url) {
  const parts = url
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
    .split(/[/:]/);
  const [owner, name] = parts.slice(-2);
  if (parts.length < 3 || !owner || !name) throw new Error(`cannot read the repository from the remote url ${url}`);
  return { nameWithOwner: `${owner}/${name}`, owner };
}

/**
 * @param {import('./index.mjs').Exec} exec
 * @param {import('../config.mjs').FlowConfig['board']} board
 * @param {string} baseRef
 * @param {number} [trustedBotId]
 * @returns {import('./index.mjs').Tracker}
 */
export function createGithubTracker(exec, board, baseRef, trustedBotId) {
  /** @param {string[]} command */
  const readJson = (command) => JSON.parse(exec.read(command));
  /** @type {{ nameWithOwner: string, owner: string } | undefined} */
  let cached;
  const repository = () => {
    if (!cached) {
      const remote = baseRemote(exec.read, baseRef);
      if (remote === undefined) throw new Error(`no git remote matches baseRef ${baseRef}`);
      cached = repositoryOf(exec.read(['git', 'remote', 'get-url', remote]));
    }
    return cached;
  };
  const repo = () => repository().nameWithOwner;
  /**
   * @param {number} number
   * @param {string} projectTitle
   */
  const readBoardItem = (number, projectTitle) => {
    const [owner, name] = repository().nameWithOwner.split('/');
    const response = readJson([
      'gh',
      'api',
      'graphql',
      '-f',
      `query=${PROJECT_ITEM_QUERY}`,
      '-f',
      `owner=${owner}`,
      '-f',
      `name=${name}`,
      '-F',
      `number=${number}`,
      '-f',
      `field=${board.statusField}`,
    ]);
    return findBoardItem(response, number, projectTitle, board);
  };
  return {
    repository,
    issue: (number) => {
      const { title, parent, ...issue } = readJson([
        'gh',
        'issue',
        'view',
        '-R',
        repo(),
        String(number),
        '--json',
        'title,state,assignees,labels,url,projectItems,parent',
      ]);
      return { ...issue, group: groupOf({ number, title, parent }) };
    },
    history: (number) => {
      const { createdAt, milestone, labels, body, comments } = readJson([
        'gh',
        'issue',
        'view',
        '-R',
        repo(),
        String(number),
        '--json',
        'createdAt,milestone,labels,body,comments',
      ]);
      return {
        createdAt,
        milestone: milestone?.title ?? null,
        labels: labels.map((/** @type {{ name: string }} */ label) => label.name),
        body,
        comments: comments
          .filter(
            (/** @type {{ authorAssociation?: string }} */ comment) =>
              comment.authorAssociation !== undefined && collaboratorRoles.includes(comment.authorAssociation),
          )
          .map((/** @type {{ body: string, createdAt: string }} */ comment) => ({ body: comment.body, createdAt: comment.createdAt })),
      };
    },
    laterIssues: (milestone, since) =>
      readJson([
        'gh',
        'issue',
        'list',
        '-R',
        repo(),
        '--state',
        'all',
        '--limit',
        '500',
        ...(milestone === null ? ['--search', `created:>${since} no:milestone`] : ['--milestone', milestone, '--search', `created:>${since}`]),
        '--json',
        'number,title,state,labels',
      ]).map((/** @type {{ number: number, title: string, state: string, labels: { name: string }[] }} */ issue) => ({
        number: issue.number,
        title: issue.title,
        state: issue.state,
        labels: issue.labels.map((label) => label.name),
      })),
    authorRole: (number) => exec.read(['gh', 'api', `repos/${repository().nameWithOwner}/issues/${number}`, '--jq', '.author_association']),
    authorRoles() {
      const lines = exec.read([
        'gh',
        'api',
        '--paginate',
        `repos/${repository().nameWithOwner}/issues?state=open&per_page=100`,
        '--jq',
        '.[] | [.number, .author_association, (.pull_request != null), .user.id, .user.type] | @tsv',
      ]);
      /** @type {Record<number, string>} */
      const roles = {};
      for (const line of lines.split('\n')) {
        const [number, role, pullRequest, authorId, authorType] = line.split('\t');
        const trustedBot = trustedBotId !== undefined && authorId === String(trustedBotId) && authorType === 'Bot';
        if (number && role && pullRequest === 'false') roles[Number(number)] = trustedBot ? trustedBotRole : role;
      }
      return roles;
    },
    issueState: (number) => exec.read(['gh', 'issue', 'view', '-R', repo(), String(number), '--json', 'state', '--jq', '.state']),
    login: () => exec.read(['gh', 'api', 'user', '--jq', '.login']),
    pullRequestState: (branch) =>
      readJson(['gh', 'pr', 'list', '-R', repo(), '--head', branch, '--state', 'all', '--json', 'state,isCrossRepository', '--limit', '100']).find(
        (/** @type {{ isCrossRepository: boolean }} */ pull) => pull.isCrossRepository === false,
      )?.state ?? 'none',
    openPullRequests: () =>
      readJson([
        'gh',
        'pr',
        'list',
        '-R',
        repo(),
        '--state',
        'open',
        '--limit',
        '100',
        '--json',
        'number,title,headRefName,createdAt,statusCheckRollup,isCrossRepository',
      ]).map((/** @type {{ statusCheckRollup?: Parameters<typeof checkResults>[0] | null }} */ { statusCheckRollup, ...pull }) => ({
        ...pull,
        ...checkResults(statusCheckRollup ?? []),
      })),
    workflowRuns: (workflow, branch) =>
      readJson([
        'gh',
        'run',
        'list',
        '-R',
        repo(),
        '--workflow',
        workflow,
        '--branch',
        branch,
        '--limit',
        '20',
        '--json',
        'databaseId,attempt,status,createdAt,workflowName',
      ]).map((/** @type {{ databaseId: number, attempt: number, status: string, createdAt: string, workflowName: string }} */ run) => ({
        id: run.databaseId,
        attempt: run.attempt,
        status: run.status,
        createdAt: run.createdAt,
        workflowName: run.workflowName,
      })),
    runJobs: (id) => {
      const { attempt, jobs } = readJson(['gh', 'run', 'view', '-R', repo(), String(id), '--json', 'attempt,jobs']);
      return {
        attempt,
        jobs: jobs.map((/** @type {{ name: string, conclusion: string }} */ job) => ({ name: job.name, conclusion: job.conclusion })),
      };
    },
    blockers: (number) => readJson(['gh', 'api', `repos/${repository().nameWithOwner}/issues/${number}/dependencies/blocked_by?per_page=100`]),
    assign: (number) => exec.write(['gh', 'issue', 'edit', '-R', repo(), String(number), '--add-assignee', '@me']),
    unassign: (number) => exec.write(['gh', 'issue', 'edit', '-R', repo(), String(number), '--remove-assignee', '@me']),
    label: (number, name, add) => exec.write(['gh', 'issue', 'edit', '-R', repo(), String(number), add ? '--add-label' : '--remove-label', name]),
    addBlocker: (number, blocker) => exec.write(['gh', 'issue', 'edit', '-R', repo(), String(number), '--add-blocked-by', String(blocker)]),
    comment: (number, body) => exec.write(['gh', 'issue', 'comment', '-R', repo(), String(number), '--body', body]),
    labels: () =>
      readJson(['gh', 'label', 'list', '-R', repo(), '--limit', '1000', '--json', 'name']).map((/** @type {{ name: string }} */ label) => label.name),
    createLabel: (name, description) => exec.write(['gh', 'label', 'create', '-R', repo(), name, '--description', description]),
    boardGaps() {
      const { nameWithOwner, owner, projectsV2 } = readJson(['gh', 'repo', 'view', repo(), '--json', 'nameWithOwner,owner,projectsV2']);
      const open = projectsV2.Nodes.filter((/** @type {{ closed: boolean }} */ project) => !project.closed);
      if (open.length === 0) throw new Error(`no open project linked to ${nameWithOwner}`);
      return open.flatMap((/** @type {{ number: number }} */ { number }) => {
        const { fields } = readJson(['gh', 'project', 'field-list', String(number), '--owner', owner.login, '--format', 'json', '--limit', '1000']);
        const field = fields.find((/** @type {{ name: string }} */ candidate) => candidate.name === board.statusField);
        if (field === undefined) return [{ project: number, owner: owner.login }];
        if (field.options === undefined) return [{ project: number, owner: owner.login, field: { id: field.id }, singleSelect: false }];
        const found = field.options.some((/** @type {{ name: string }} */ option) => option.name === board.inProgress);
        return found ? [] : [{ project: number, owner: owner.login, field: { id: field.id, options: field.options } }];
      });
    },
    fixBoard({ project, owner, field, singleSelect }) {
      if (singleSelect === false) throw new Error(`field ${board.statusField} of project ${project} is not a single select field`);
      if (field === undefined) {
        if (board.inProgress.includes(',')) throw new Error(`${board.inProgress} holds a comma: create the field ${board.statusField} by hand`);
        exec.write([
          'gh',
          'project',
          'field-create',
          String(project),
          '--owner',
          owner,
          '--name',
          board.statusField,
          '--data-type',
          'SINGLE_SELECT',
          '--single-select-options',
          board.inProgress,
        ]);
        return;
      }
      const { data } = readJson(['gh', 'api', 'graphql', '-f', `query=${OPTIONS_QUERY}`, '-f', `id=${field.id}`]);
      const options = [...data.node.options, { name: board.inProgress, color: 'GRAY', description: '' }];
      const mutation = `mutation { updateProjectV2Field(input: { fieldId: ${JSON.stringify(field.id)}, singleSelectOptions: [${options.map(optionInput).join(', ')}] }) { projectV2Field { ... on ProjectV2SingleSelectField { id } } } }`;
      exec.write(['gh', 'api', 'graphql', '-f', `query=${mutation}`]);
    },
    closeIssue: (number, comment) => exec.write(['gh', 'issue', 'close', '-R', repo(), String(number), '--comment', comment]),
    createIssue({ title, body, milestone, labels }) {
      const output = exec.write([
        'gh',
        'issue',
        'create',
        '-R',
        repo(),
        '--title',
        title,
        '--body',
        body,
        '--milestone',
        milestone,
        ...labels.flatMap((label) => ['--label', label]),
      ]);
      const match = /\/issues\/(\d+)/.exec(output);
      if (!match) throw new Error(`issue create printed no issue url: ${output.trim()}`);
      return Number(match[1]);
    },
    openParents: () =>
      readJson(['gh', 'issue', 'list', '-R', repo(), '--state', 'open', '--limit', '500', '--json', 'number,title,subIssuesSummary,subIssues'])
        .filter((/** @type {{ subIssuesSummary?: { total: number } }} */ issue) => (issue.subIssuesSummary?.total ?? 0) > 0)
        .map(
          (
            /** @type {{ number: number, title: string, subIssuesSummary: { total: number, completed: number }, subIssues?: { nodes: { number: number, title: string, state: string }[] } }} */ issue,
          ) => ({
            number: issue.number,
            title: issue.title,
            total: issue.subIssuesSummary.total,
            completed: issue.subIssuesSummary.completed,
            subIssues: (issue.subIssues?.nodes ?? []).map(({ number, title, state }) => ({ number, title, state })),
          }),
        ),
    openIssues: () =>
      readJson(['gh', 'issue', 'list', '-R', repo(), '--state', 'open', '--limit', '500', '--json', 'number,title,labels,milestone']).map(
        (/** @type {{ number: number, title: string, labels: { name: string }[], milestone: { title: string } | null }} */ issue) => ({
          number: issue.number,
          title: issue.title,
          labels: issue.labels.map((label) => label.name),
          milestone: issue.milestone?.title ?? null,
        }),
      ),
    scopes: () =>
      readJson([
        'gh',
        'issue',
        'list',
        '-R',
        repo(),
        '--state',
        'open',
        '--limit',
        '500',
        '--json',
        'number,title,body,comments,assignees,labels,parent,blockedBy,projectItems',
      ]).map(
        (
          /** @type {{ number: number, title: string, body: string, comments: { body: string, authorAssociation?: string }[], assignees: unknown[], labels: { name: string }[], parent: { number: number, title: string, state: string } | null, blockedBy: { nodes: { number: number, state: string }[] }, projectItems: { title: string, status?: { name: string } | null }[] }} */ issue,
        ) => ({
          number: issue.number,
          title: issue.title,
          scope: createHash('sha256')
            .update(
              [
                issue.body,
                ...issue.comments
                  .filter(
                    (comment) =>
                      comment.authorAssociation !== undefined &&
                      collaboratorRoles.includes(comment.authorAssociation) &&
                      !comment.body.startsWith(UPKEEP_PREFIX),
                  )
                  .map((comment) => comment.body),
              ].join('\n'),
            )
            .digest('hex'),
          assigned: issue.assignees.length > 0,
          labels: issue.labels.map((label) => label.name),
          group: groupOf(issue),
          body: issue.body,
          parent: issue.parent ? { number: issue.parent.number, state: issue.parent.state } : null,
          blockedBy: issue.blockedBy.nodes.filter((blocker) => blocker.state === 'OPEN').map((blocker) => blocker.number),
          projectItems: issue.projectItems,
        }),
      ),
    setInProgress(number, projectTitle) {
      const { itemId, projectId, field } = readBoardItem(number, projectTitle);
      const optionId = findStatusOption(field, board);
      exec.write([
        'gh',
        'project',
        'item-edit',
        '--id',
        itemId,
        '--project-id',
        projectId,
        '--field-id',
        field.id,
        '--single-select-option-id',
        optionId,
      ]);
    },
    clearStatus(number, projectTitle) {
      const { itemId, projectId, field } = readBoardItem(number, projectTitle);
      exec.write(['gh', 'project', 'item-edit', '--id', itemId, '--project-id', projectId, '--field-id', field.id, '--clear']);
    },
  };
}
