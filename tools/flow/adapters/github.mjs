import { createHash } from 'node:crypto';
import { UPKEEP_PREFIX } from '../upkeep.mjs';

export const collaboratorRoles = ['OWNER', 'COLLABORATOR'];

export const BOARD_READ_BUFFER = 64 * 1024 * 1024;

/**
 * @param {{ projects: { number: number, id: string, title: string }[] }} list
 * @param {string} title
 * @returns {{ number: number, id: string }}
 */
export function findProject(list, title) {
  const project = list.projects.find((candidate) => candidate.title === title);
  if (!project) throw new Error(`project ${title} not found`);
  return { number: project.number, id: project.id };
}

/**
 * @param {{ items: { id: string, content: { number?: number, repository?: string } }[] }} list
 * @param {number} issue
 * @param {string} repository
 * @returns {string}
 */
export function findItemId(list, issue, repository) {
  const item = list.items.find(({ content }) => content.number === issue && content.repository === repository);
  if (!item) throw new Error(`project item of issue ${issue} not found`);
  return item.id;
}

/**
 * @param {{ fields: { id: string, name: string, options?: { id: string, name: string }[] }[] }} list
 * @param {import('../config.mjs').FlowConfig['board']} board
 * @returns {{ id: string, name: string, options?: { id: string, name: string }[] }}
 */
function findStatusField(list, board) {
  const field = list.fields.find((candidate) => candidate.name === board.statusField);
  if (!field) throw new Error(`project field ${board.statusField} not found`);
  return field;
}

/**
 * @param {{ fields: { id: string, name: string, options?: { id: string, name: string }[] }[] }} list
 * @param {import('../config.mjs').FlowConfig['board']} board
 * @returns {{ fieldId: string, optionId: string }}
 */
export function findStatusOption(list, board) {
  const field = findStatusField(list, board);
  const option = field.options?.find((candidate) => candidate.name === board.inProgress);
  if (!option) throw new Error(`${board.statusField} option ${board.inProgress} not found`);
  return { fieldId: field.id, optionId: option.id };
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

/**
 * @param {import('./index.mjs').Exec} exec
 * @param {import('../config.mjs').FlowConfig['board']} board
 * @returns {import('./index.mjs').Tracker}
 */
export function createGithubTracker(exec, board) {
  /**
   * @param {string[]} command
   * @param {number} [maxBuffer]
   */
  const readJson = (command, maxBuffer) => JSON.parse(exec.read(command, maxBuffer));
  /** @type {{ nameWithOwner: string, owner: string } | undefined} */
  let cached;
  const repository = () => {
    if (!cached) {
      const { nameWithOwner, owner } = readJson(['gh', 'repo', 'view', '--json', 'nameWithOwner,owner']);
      cached = { nameWithOwner, owner: owner.login };
    }
    return cached;
  };
  /** @param {string} projectTitle */
  const readBoard = (projectTitle) => {
    const { nameWithOwner, owner } = repository();
    const project = findProject(readJson(['gh', 'project', 'list', '--owner', owner, '--format', 'json']), projectTitle);
    const projectNumber = String(project.number);
    const items = readJson(['gh', 'project', 'item-list', projectNumber, '--owner', owner, '--format', 'json', '--limit', '1000'], BOARD_READ_BUFFER);
    const fields = readJson(['gh', 'project', 'field-list', projectNumber, '--owner', owner, '--format', 'json']);
    return { nameWithOwner, projectId: project.id, items, fields };
  };
  return {
    repository,
    issue: (number) => {
      const { title, parent, ...issue } = readJson([
        'gh',
        'issue',
        'view',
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
        '.[] | [.number, .author_association, (.pull_request != null)] | @tsv',
      ]);
      /** @type {Record<number, string>} */
      const roles = {};
      for (const line of lines.split('\n')) {
        const [number, role, pullRequest] = line.split('\t');
        if (number && role && pullRequest === 'false') roles[Number(number)] = role;
      }
      return roles;
    },
    issueState: (number) => exec.read(['gh', 'issue', 'view', String(number), '--json', 'state', '--jq', '.state']),
    login: () => exec.read(['gh', 'api', 'user', '--jq', '.login']),
    pullRequestState: (branch) =>
      readJson(['gh', 'pr', 'list', '--head', branch, '--state', 'all', '--json', 'state', '--limit', '1'])[0]?.state ?? 'none',
    openPullRequests: () => readJson(['gh', 'pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,title,headRefName,createdAt']),
    workflowRuns: (workflow, branch) =>
      readJson([
        'gh',
        'run',
        'list',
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
      const { attempt, jobs } = readJson(['gh', 'run', 'view', String(id), '--json', 'attempt,jobs']);
      return {
        attempt,
        jobs: jobs.map((/** @type {{ name: string, conclusion: string }} */ job) => ({ name: job.name, conclusion: job.conclusion })),
      };
    },
    blockers: (number) => readJson(['gh', 'api', `repos/${repository().nameWithOwner}/issues/${number}/dependencies/blocked_by?per_page=100`]),
    assign: (number) => exec.write(['gh', 'issue', 'edit', String(number), '--add-assignee', '@me']),
    unassign: (number) => exec.write(['gh', 'issue', 'edit', String(number), '--remove-assignee', '@me']),
    label: (number, name, add) => exec.write(['gh', 'issue', 'edit', String(number), add ? '--add-label' : '--remove-label', name]),
    addBlocker: (number, blocker) => exec.write(['gh', 'issue', 'edit', String(number), '--add-blocked-by', String(blocker)]),
    comment: (number, body) => exec.write(['gh', 'issue', 'comment', String(number), '--body', body]),
    labels: () => readJson(['gh', 'label', 'list', '--limit', '1000', '--json', 'name']).map((/** @type {{ name: string }} */ label) => label.name),
    createLabel: (name, description) => exec.write(['gh', 'label', 'create', name, '--description', description]),
    boardGaps() {
      const { nameWithOwner, owner, projectsV2 } = readJson(['gh', 'repo', 'view', '--json', 'nameWithOwner,owner,projectsV2']);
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
    closeIssue: (number, comment) => exec.write(['gh', 'issue', 'close', String(number), '--comment', comment]),
    createIssue({ title, body, milestone, labels }) {
      const output = exec.write([
        'gh',
        'issue',
        'create',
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
      readJson(['gh', 'issue', 'list', '--state', 'open', '--limit', '500', '--json', 'number,title,subIssuesSummary,subIssues'])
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
      readJson(['gh', 'issue', 'list', '--state', 'open', '--limit', '500', '--json', 'number,title,labels,milestone']).map(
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
      const { nameWithOwner, projectId, items, fields } = readBoard(projectTitle);
      const { fieldId, optionId } = findStatusOption(fields, board);
      exec.write([
        'gh',
        'project',
        'item-edit',
        '--id',
        findItemId(items, number, nameWithOwner),
        '--project-id',
        projectId,
        '--field-id',
        fieldId,
        '--single-select-option-id',
        optionId,
      ]);
    },
    clearStatus(number, projectTitle) {
      const { nameWithOwner, projectId, items, fields } = readBoard(projectTitle);
      const { id } = findStatusField(fields, board);
      exec.write([
        'gh',
        'project',
        'item-edit',
        '--id',
        findItemId(items, number, nameWithOwner),
        '--project-id',
        projectId,
        '--field-id',
        id,
        '--clear',
      ]);
    },
  };
}
