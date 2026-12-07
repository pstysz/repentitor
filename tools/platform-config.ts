import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { platformConfigPath } from '@repentitor/core/store/paths';
import { type ModelSettings, serviceStateOf, TASK_CLASSES, type TaskClassSettings } from '@repentitor/core/store/platform-config';
import { MODEL_IDS, parameterCell, parsePipelineSettings } from '@repentitor/pipeline/models';
import { parsePrices } from '@repentitor/pipeline/prices';
import { initializeApp } from 'firebase-admin/app';
import { type Firestore, getFirestore } from 'firebase-admin/firestore';

const USAGE = 'usage: node tools/platform-config.ts --project <id>';
const FIELDS = ['prices', 'batchFactor', 'limits', 'taskClasses'];

interface Deps {
  db(projectId: string): Firestore;
  log(line: string): void;
}

const modelPattern = /^(Claude [A-Za-z]+ \d+(?:\.\d+)?)(?:\.|$)/;
const effortPattern = /^effort `(low|medium|high)` and ([\d,]+) tokens/;

const read = (markdown: string, name: string, pattern: RegExp): string[] => {
  const found = pattern.exec(parameterCell(markdown, name));
  if (found === null) throw new Error(`cannot read the "${name}" row`);
  return found.slice(1);
};

const numberOf = (value: string): number => Number(value.replaceAll(',', ''));

const groups = (markdown: string, name: string, pattern: RegExp): number[] => read(markdown, name, pattern).map(numberOf);

const modelId = (name: string): string => {
  const id = MODEL_IDS[name];
  if (id === undefined) throw new Error(`no API id for the model "${name}"`);
  return id;
};

const taskClassSettings = (markdown: string, taskClass: string): TaskClassSettings => {
  const [model = ''] = read(markdown, `Interactive call model, \`${taskClass}\``, modelPattern);
  const [effort, maxTokens = ''] = read(markdown, `Interactive effort and \`max_tokens\`, \`${taskClass}\``, effortPattern);
  return { model: modelId(model), effort: effort as TaskClassSettings['effort'], maxTokens: numberOf(maxTokens) };
};

export function configValues(markdown: string): ModelSettings {
  const { models, batchFactor } = parsePrices(markdown);
  const { allowlist, callTimeoutMs } = parsePipelineSettings(markdown);
  const prices: ModelSettings['prices'] = {};
  for (const [name, id] of Object.entries(MODEL_IDS)) {
    if (!allowlist.includes(id)) continue;
    const modelPrices = models.get(name);
    if (modelPrices === undefined) throw new Error(`docs/parameters.md has no prices for "${name}"`);
    prices[id] = modelPrices;
  }
  const [dailyRequests = 0] = groups(markdown, 'Per-learner model requests', /^(\d+) a day/);
  const [monthCost = 0] = groups(markdown, 'Per-learner model cost', /^([\d.]+) USD a month/);
  const [burstPerMinute = 0] = groups(markdown, 'Burst limit', /^(\d+) model requests per learner per minute/);
  const [weekOneCost = 0, weekOneDays = 0] = groups(markdown, 'Week-one cap', /^([\d.]+) USD of interactive calls in the first (\d+) days/);
  const [learnerShare = 0] = groups(markdown, 'Learner share', /^([\d.]+) USD a month/);
  return {
    prices,
    batchFactor,
    limits: { dailyRequests, monthCost, burstPerMinute, weekOneCost, weekOneDays, learnerShare, callTimeoutMs },
    taskClasses: Object.fromEntries(TASK_CLASSES.map((name) => [name, taskClassSettings(markdown, name)])) as ModelSettings['taskClasses'],
  };
}

export async function writeModelSettings(db: Firestore, values: ModelSettings): Promise<void> {
  const { prices, batchFactor, limits, taskClasses } = values;
  await db.doc(platformConfigPath()).set({ prices, batchFactor, limits, taskClasses }, { mergeFields: FIELDS });
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const { values } = parseArgs({ args: argv, strict: false, options: { project: { type: 'string' } } });
  const project = values.project;
  if (typeof project !== 'string' || project === '') {
    deps.log(USAGE);
    return 2;
  }
  const db = deps.db(project);
  await writeModelSettings(db, configValues(readFileSync(new URL('../docs/parameters.md', import.meta.url), 'utf8')));
  deps.log(`written: ${FIELDS.join(', ')}`);
  deps.log(`serviceState: ${serviceStateOf((await db.doc(platformConfigPath()).get()).data())}`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), { db: (projectId) => getFirestore(initializeApp({ projectId })), log: console.log });
}
