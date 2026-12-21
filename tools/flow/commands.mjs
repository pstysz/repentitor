import { fileURLToPath } from 'node:url';

/**
 * @typedef {'owner' | 'orchestrator' | 'worker'} Audience
 * @typedef {{ command: string, sub?: string, args: string, flags: string[], audience: Audience[], does: string, example: string }} Form
 */

/** @type {Audience[]} */
export const AUDIENCES = ['owner', 'worker', 'orchestrator'];

const AUDIENCE_TITLES = { owner: 'For the owner', worker: 'For a worker', orchestrator: 'For the orchestrator' };

export const GLOBAL_FLAGS = ['root', 'config'];

/** @type {Record<string, { usage: string, does: string }>} */
export const FLAGS = {
  root: { usage: '--root <dir>', does: 'Work in the repository at <dir>. Default: the current directory.' },
  config: { usage: '--config <file>', does: 'Read this project config file. Default: flow.config.json of the repository.' },
  'dry-run': { usage: '--dry-run', does: 'Print what would run and change nothing.' },
  wait: { usage: '--wait', does: 'Wait for the state to settle: every slot idle for stop, the pause gone for paused.' },
  first: { usage: '--first', does: 'Put the issue at the front of the queue.' },
  json: { usage: '--json', does: 'Print JSON.' },
  ledger: { usage: '--ledger <path>', does: 'Read the cost ledger at <path>. Repeat the flag for several ledgers.' },
  user: { usage: '--user', does: 'Use the user config of this machine.' },
  local: { usage: '--local', does: 'Use the local config of this clone.' },
  project: { usage: '--project', does: 'Use the project config file, which needs a PR.' },
  fix: { usage: '--fix <check>', does: 'Run the fix of one failed check.' },
};

export const TICK_WORDS = [
  'unknown',
  'ask',
  'close-tab',
  'respawn',
  'nudge',
  'question',
  'push',
  'propose',
  'close-parent',
  'open-milestone',
  'plan',
  'wait',
  'kept',
  'queued',
  'upkeep',
  'candidate',
  'work',
];

const issueOrDash = '<issue or ->';

/** @type {Form[]} */
export const COMMANDS = [
  {
    command: 'release',
    args: '<issue>',
    flags: [],
    audience: ['worker'],
    does: 'Free the slot of an issue and remove its question label when it has one.',
    example: 'flow release 12',
  },
  {
    command: 'unclaim',
    args: '<issue>',
    flags: [],
    audience: ['owner'],
    does: 'Return an issue to the pick once its owner steps are done.',
    example: 'flow unclaim 12',
  },
  {
    command: 'phase',
    args: '<issue> [phase]',
    flags: [],
    audience: ['worker'],
    does: 'Record the phase of the slot of an issue, for example implemented.',
    example: 'flow phase 12 implemented',
  },
  {
    command: 'next',
    args: '<issue>',
    flags: [],
    audience: ['worker', 'orchestrator'],
    does: 'Print the step a resumed worker continues at, and the stored owner answer, else the stored owner question, of its slot or wait record.',
    example: 'flow next 12',
  },
  {
    command: 'fresh',
    args: '<issue>',
    flags: [],
    audience: ['worker'],
    does: 'Print the evidence that shows whether an issue is still current before its start.',
    example: 'flow fresh 12',
  },
  {
    command: 'status',
    args: '',
    flags: ['json'],
    audience: ['owner', 'orchestrator'],
    does: 'Print the slots, the stop, the pause, the hold and the queue of the flow.',
    example: 'flow status',
  },
  {
    command: 'owner',
    args: '',
    flags: [],
    audience: ['owner'],
    does: 'Show the lines that wait for the owner and print them again when they change.',
    example: 'flow owner',
  },
  {
    command: 'tick',
    args: '',
    flags: [],
    audience: ['orchestrator'],
    does: 'Print the lines the orchestrator acts on, such as a question to ask or an issue to start.',
    example: 'flow tick',
  },
  {
    command: 'watch',
    args: '',
    flags: [],
    audience: ['orchestrator'],
    does: 'Wait for an event, then run the tick and print its lines.',
    example: 'flow watch',
  },
  {
    command: 'watch',
    sub: 'moved',
    args: '',
    flags: [],
    audience: ['orchestrator'],
    does: 'Print the lines of a watch that ended after its tick.',
    example: 'flow watch moved',
  },
  {
    command: 'loop',
    args: '',
    flags: [],
    audience: ['orchestrator'],
    does: 'Run the wake loop: tick, watch and the line actions.',
    example: 'flow loop',
  },
  {
    command: 'upkeep',
    args: '',
    flags: [],
    audience: ['orchestrator'],
    does: 'Print the findings about open issues that an agent still has to judge.',
    example: 'flow upkeep',
  },
  {
    command: 'upkeep',
    sub: 'link',
    args: '<issue> <blocker> <reason>',
    flags: ['dry-run'],
    audience: ['orchestrator', 'worker'],
    does: 'Make one issue blocked by another and comment the reason.',
    example: 'flow upkeep link 12 7 "needs the schema first"',
  },
  {
    command: 'upkeep',
    sub: 'apply',
    args: '<file>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Apply the verdicts of a judged upkeep batch.',
    example: 'flow upkeep apply verdicts.json --dry-run',
  },
  {
    command: 'stop',
    args: '',
    flags: ['wait'],
    audience: ['owner'],
    does: 'Stop new starts and, with --wait, wait until it is safe to shut down.',
    example: 'flow stop --wait',
  },
  {
    command: 'pause',
    args: '<reason>',
    flags: [],
    audience: ['owner', 'worker'],
    does: 'Pause every start and merge, for example while main is red.',
    example: 'flow pause "main is red"',
  },
  {
    command: 'unpause',
    args: '',
    flags: [],
    audience: ['owner', 'worker'],
    does: 'Remove the pause.',
    example: 'flow unpause',
  },
  {
    command: 'paused',
    args: issueOrDash,
    flags: ['wait'],
    audience: ['worker'],
    does: 'Exit 0 when no pause exists or the pause allows the issue, else print the pause.',
    example: 'flow paused 12 --wait',
  },
  {
    command: 'allow',
    args: '<issue>',
    flags: [],
    audience: ['owner', 'worker'],
    does: 'Let one fix issue start and merge during a pause.',
    example: 'flow allow 12',
  },
  {
    command: 'hold',
    args: '<issue>...',
    flags: [],
    audience: ['owner'],
    does: 'Start only the listed issues and replace an earlier hold.',
    example: 'flow hold 12 14',
  },
  {
    command: 'hold',
    sub: 'add',
    args: '<issue>...',
    flags: [],
    audience: ['owner'],
    does: 'Add issues to the hold.',
    example: 'flow hold add 15',
  },
  {
    command: 'hold',
    sub: 'rm',
    args: '<issue>...',
    flags: [],
    audience: ['owner'],
    does: 'Remove issues from the hold.',
    example: 'flow hold rm 15',
  },
  {
    command: 'hold',
    sub: 'clear',
    args: '',
    flags: [],
    audience: ['owner'],
    does: 'Remove the hold.',
    example: 'flow hold clear',
  },
  {
    command: 'queue',
    sub: 'add',
    args: '<issue>',
    flags: ['first'],
    audience: ['owner'],
    does: 'Queue an issue to start before the others.',
    example: 'flow queue add 12 --first',
  },
  {
    command: 'queue',
    sub: 'rm',
    args: '<issue>',
    flags: [],
    audience: ['owner'],
    does: 'Remove an issue from the queue.',
    example: 'flow queue rm 12',
  },
  {
    command: 'locked',
    args: `<name> ${issueOrDash} <command>`,
    flags: [],
    audience: ['worker'],
    does: 'Run a shell command under a named lock so that only one holder runs it at a time.',
    example: 'flow locked deploy 12 "./deploy.sh"',
  },
  {
    command: 'gate',
    args: '',
    flags: [],
    audience: ['worker'],
    does: 'Run the gate command of the config once per commit and reuse a pass.',
    example: 'flow gate',
  },
  {
    command: 'unlock',
    args: '',
    flags: [],
    audience: ['owner'],
    does: 'Remove the lock file of the slot list and of the named-locks folder without a holder check, only after the holder process is gone.',
    example: 'flow unlock',
  },
  {
    command: 'cost',
    args: '<estimate>',
    flags: ['ledger'],
    audience: ['worker'],
    does: 'Print whether a run of the estimated cost may go on: run, ask or wait.',
    example: 'flow cost 0.9 --ledger ledger.json',
  },
  {
    command: 'start',
    args: '<issue> <branch>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Claim a slot for an issue and open its worker tab.',
    example: 'flow start 12 feat/12-add-search',
  },
  {
    command: 'respawn',
    args: '<issue>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Open the worker tab of a slot again after its session ended.',
    example: 'flow respawn 12',
  },
  {
    command: 'resume-claim',
    args: '<issue>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Start a worker for an issue that holds a worktree but no slot record.',
    example: 'flow resume-claim 12',
  },
  {
    command: 'nudge',
    args: '<issue>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Tell an idle worker to continue from its recorded phase.',
    example: 'flow nudge 12',
  },
  {
    command: 'ask',
    args: '<issue> <file>',
    flags: ['dry-run'],
    audience: ['worker'],
    does: 'Store the owner question that a worker wrote to a file and label the issue.',
    example: 'flow ask 12 input.json',
  },
  {
    command: 'answer',
    args: '<issue> <file>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Send the owner answer in a file to the worker tab and clear the question, or store the answer in the wait record of a worker that gave its slot back.',
    example: 'flow answer 12 reply.txt',
  },
  {
    command: 'answered',
    args: '<issue>',
    flags: [],
    audience: ['worker'],
    does: 'Clear the stored owner question and the stored owner answer after the answer reached the worker.',
    example: 'flow answered 12',
  },
  {
    command: 'propose',
    args: '<file>',
    flags: [],
    audience: ['orchestrator'],
    does: 'Store the issues the orchestrator proposes to start and print the push line.',
    example: 'flow propose proposal.json',
  },
  {
    command: 'close-tab',
    args: '<name>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Close a tab that the flow opened, by its name.',
    example: 'flow close-tab 12-add-search',
  },
  {
    command: 'close-parent',
    args: '<issue>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Close a parent issue whose sub-issues are all closed.',
    example: 'flow close-parent 4',
  },
  {
    command: 'open-milestone',
    args: '<argument> <title>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Open a tab that works on one milestone, as the tick line names it.',
    example: 'flow open-milestone 3 "Search"',
  },
  {
    command: 'plan',
    args: '<step> <milestone title>',
    flags: ['dry-run'],
    audience: ['orchestrator'],
    does: 'Create the planning issue of one step of a milestone.',
    example: 'flow plan spec "Search"',
  },
  {
    command: 'note',
    args: `<action> ${issueOrDash} <reason> [evidence]`,
    flags: ['dry-run'],
    audience: ['orchestrator', 'worker'],
    does: 'Write one entry to the flow log.',
    example: 'flow note skip 12 "same files as 9"',
  },
  {
    command: 'note',
    args: `<action> ${issueOrDash} <reason> <evidence> [${issueOrDash} <reason> <evidence> ...]`,
    flags: ['dry-run'],
    audience: ['orchestrator', 'worker'],
    does: 'Write several entries of one action to the flow log.',
    example: 'flow note skip 12 "same files as 9" branch-a 14 "same files as 9" branch-b',
  },
  {
    command: 'config',
    args: '',
    flags: [],
    audience: ['owner'],
    does: 'List every config key with its type, default and range.',
    example: 'flow config',
  },
  {
    command: 'config',
    sub: 'show',
    args: '',
    flags: ['json'],
    audience: ['owner'],
    does: 'Show the effective value of every config key and the layer it comes from.',
    example: 'flow config show --json',
  },
  {
    command: 'config',
    sub: 'set',
    args: '<key> <value>',
    flags: ['user', 'local', 'project'],
    audience: ['owner'],
    does: 'Set a config key in one layer.',
    example: 'flow config set slotCap 4 --user',
  },
  {
    command: 'config',
    sub: 'unset',
    args: '<key>',
    flags: ['user', 'local', 'project'],
    audience: ['owner'],
    does: 'Remove a config key from one layer.',
    example: 'flow config unset slotCap --user',
  },
  {
    command: 'doctor',
    args: '',
    flags: ['fix'],
    audience: ['owner'],
    does: 'Check the config against the environment and print one line per check.',
    example: 'flow doctor',
  },
  {
    command: 'init',
    args: '[<key>=<value>...]',
    flags: ['dry-run'],
    audience: ['owner'],
    does: 'Write or complete the project config file from what the repository shows.',
    example: 'flow init --dry-run',
  },
  {
    command: 'orchestrate',
    args: '',
    flags: ['dry-run'],
    audience: ['owner'],
    does: 'Start the orchestrator and the owner tab, or reopen the tabs of a running flow.',
    example: 'flow orchestrate',
  },
];

const flowPath = fileURLToPath(new URL('./flow.mjs', import.meta.url));

/**
 * @param {string[]} flags
 * @returns {string}
 */
function flagsText(flags) {
  if (flags.includes('user')) return '--user|--local|--project';
  return flags.map((name) => `[${FLAGS[name]?.usage}]`).join(' ');
}

/**
 * @param {Form} form
 * @returns {string}
 */
export function formText(form) {
  return [form.command, form.sub, form.args, flagsText(form.flags)].filter(Boolean).join(' ');
}

/**
 * @param {string | undefined} command
 * @returns {Form[]}
 */
export function formsOf(command) {
  return COMMANDS.filter((form) => form.command === command);
}

/**
 * @param {string} [command]
 * @returns {string}
 */
export function usageText(command = undefined) {
  const forms = formsOf(command);
  const shown = forms.length > 0 ? forms : COMMANDS;
  return `usage: node ${flowPath} [--root <dir>] [--config <file>] ${shown.map(formText).join(' | ')}`;
}

/**
 * @param {Form} form
 * @returns {string}
 */
function helpLine(form) {
  return `${formText(form)}  ${form.audience.join(',')}  ${form.does}  e.g. ${form.example}`;
}

/**
 * @param {string} path
 * @param {string} [command]
 * @returns {string}
 */
export function helpText(path, command = undefined) {
  const forms = formsOf(command);
  const header = `flow is node ${path}. Global flags: ${GLOBAL_FLAGS.map((name) => `${FLAGS[name]?.usage} (${FLAGS[name]?.does})`).join(', ')}`;
  if (forms.length > 0) {
    const names = [...new Set(forms.flatMap((form) => form.flags))];
    return [header, ...forms.map(helpLine), ...names.map((name) => `${FLAGS[name]?.usage}  ${FLAGS[name]?.does}`)].join('\n');
  }
  const groups = AUDIENCES.flatMap((audience) => {
    const own = COMMANDS.filter((form) => form.audience[0] === audience);
    return [`${AUDIENCE_TITLES[audience]}:`, ...own.map(helpLine)];
  });
  return [header, ...groups].join('\n');
}
