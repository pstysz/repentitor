/**
 * @typedef {{ status: number, stdout: string }} RunResult
 * @typedef {'candidate' | 'upkeep' | 'propose'} JudgeKind
 * @typedef {{
 *   process: (() => void)[],
 *   judge: Map<JudgeKind, string[]>,
 *   channel: string[],
 *   call: (argv: string[]) => RunResult,
 * }} Plan
 * @typedef {(line: string, plan: Plan) => void} Handler
 */

/**
 * @param {(words: string[]) => string[]} build
 * @returns {Handler}
 */
function act(build) {
  return (line, plan) => {
    const argv = build(line.split(' ').slice(1));
    plan.process.push(() => void plan.call(argv));
  };
}

/**
 * @param {JudgeKind} kind
 * @returns {(line: string, plan: Plan) => void}
 */
function judged(kind) {
  return (line, plan) => {
    plan.judge.set(kind, [...(plan.judge.get(kind) ?? []), line]);
  };
}

/** @type {Handler} */
const channel = (line, plan) => {
  plan.channel.push(line);
};

/** @type {Handler} */
const none = () => {};

/**
 * @param {string[]} words
 * @param {number} from
 * @returns {string}
 */
const tail = (words, from) => words.slice(from).join(' ');

/** @type {Handler} */
const candidate = (line, plan) => {
  const [, issue = '', mark] = line.split(' ');
  if (mark !== 'resume') return judged('candidate')(line, plan);
  plan.process.push(() => {
    const result = plan.call(['resume-claim', issue]);
    if (result.status !== 0) plan.call(['note', 'start-refused', issue, result.stdout.trim()]);
  });
};

/** @type {Record<string, Handler>} */
export const LINE_HANDLERS = {
  unknown: channel,
  ask: channel,
  'close-tab': act(([name = '']) => ['close-tab', name]),
  respawn: act(([issue = '']) => ['respawn', issue]),
  nudge: act(([issue = '']) => ['nudge', issue]),
  question: channel,
  push: channel,
  propose: judged('propose'),
  'close-parent': act(([issue = '']) => ['close-parent', issue]),
  'open-milestone': act((words) => ['open-milestone', words[0] ?? '', tail(words, 1)]),
  plan: act((words) => ['plan', words[0] ?? '', tail(words, 1)]),
  wait: none,
  kept: none,
  queued: none,
  upkeep: judged('upkeep'),
  candidate,
  work: none,
};

const JUDGE_ORDER = /** @type {JudgeKind[]} */ (['candidate', 'upkeep', 'propose']);

/**
 * @param {{
 *   run: (argv: string[]) => RunResult,
 *   judge: (kind: JudgeKind, lines: string[], all: string[]) => void,
 *   forward: (line: string) => void,
 *   config: { file?: string },
 *   first: boolean,
 * }} options
 * @returns {{ ok: true } | { ok: false, command: string, status: number, output: string }}
 */
export function loopWake({ run, judge, forward, config, first }) {
  const prefix = config.file === undefined ? [] : ['--config', config.file];
  const call = (/** @type {string[]} */ argv) => run([...prefix, ...argv]);
  const name = first ? 'tick' : 'watch';
  const { status, stdout } = call([name]);
  const printed = stdout.split('\n').filter((line) => line.trim() !== '');
  const unknown = printed.length === 1 && printed[0] === 'unknown';
  if (status !== 0 && !unknown) return { ok: false, command: name, status, output: stdout };
  const lines = name === 'watch' && !unknown ? printed.slice(1) : printed;
  /** @type {Plan} */
  const plan = { process: [], judge: new Map(), channel: [], call };
  for (const line of lines) (LINE_HANDLERS[line.split(' ')[0] ?? ''] ?? channel)(line, plan);
  for (const step of plan.process) step();
  for (const kind of JUDGE_ORDER) {
    const own = plan.judge.get(kind);
    if (own !== undefined) judge(kind, own, lines);
  }
  for (const line of plan.channel) forward(line);
  return { ok: true };
}
