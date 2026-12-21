import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lessonDocSchema } from '@repentitor/core/store/lesson';
import { learnerPath, lessonPath } from '@repentitor/core/store/paths';
import { countPromptTokens, type MessagesApi, type ModelCall } from '@repentitor/pipeline/client';
import { checkTaskResponse } from '@repentitor/pipeline/failure';
import { guardEntry } from '@repentitor/pipeline/guard';
import { readLedger, spent, writeJson } from '@repentitor/pipeline/ledger';
import { MODEL_IDS, readPipelineSettings } from '@repentitor/pipeline/models';
import { type Prices, readPrices } from '@repentitor/pipeline/prices';
import { loadPrompt } from '@repentitor/pipeline/request';
import { blocksPatch } from '@repentitor/pipeline/tasks/report';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { fileGuard } from '../pipeline/guard.ts';
import { withLock } from '../pipeline/lock.ts';
import { paidCall } from '../pipeline/measure.ts';
import { applyNotes, checkAnswer, type Entry, flaggedNotes, lessonNotes, notesAnswerSchema, notesRequest, type Row } from './notes.ts';

const MAX_TOKENS = 4000;

const rowsSchema = z.array(z.strictObject({ lessonId: z.string(), id: z.string(), old: z.string(), new: z.string() }));

type Proposal = z.infer<typeof rowsSchema>[number];

export type ProposeDeps = {
  log: (line: string) => void;
  messages: MessagesApi;
  cost: (estimate: number, ledger: string) => string;
  now?: () => Date;
};

export type ProposeOptions = {
  uid: string;
  terms: string[];
  dir: string;
  ceiling: number;
  out: string;
  dryRun: boolean;
  ownerApproved: boolean;
};

type Job = { lessonId: string; entries: Entry[] };

type Survey = { jobs: Job[]; flagged: number; flaggedLessons: number; skipped: string[] };

const round = (usd: number): number => Math.round(usd * 10_000) / 10_000;

const surveyOf = async (db: Firestore, uid: string, terms: readonly string[]): Promise<Survey> => {
  const { docs } = await db.collection(`${learnerPath(uid)}/lessons`).get();
  const survey: Survey = { jobs: [], flagged: 0, flaggedLessons: 0, skipped: [] };
  for (const doc of [...docs].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const flagged = flaggedNotes(doc.data(), terms).length;
    survey.flagged += flagged;
    if (flagged > 0) survey.flaggedLessons += 1;
    const entries = lessonNotes(doc.data(), terms);
    if (entries === undefined) survey.skipped.push(doc.id);
    else if (entries.length > 0) survey.jobs.push({ lessonId: doc.id, entries });
  }
  return survey;
};

const pricesOf = (table: Prices, model: string) => {
  const name = Object.keys(MODEL_IDS).find((key) => MODEL_IDS[key] === model);
  const prices = name === undefined ? undefined : table.models.get(name);
  if (prices === undefined) throw new Error(`no prices for the model "${model}"`);
  return prices;
};

const estimateOf = async (messages: MessagesApi, prices: Prices, calls: readonly ModelCall[]): Promise<number> => {
  let total = 0;
  for (const call of calls) {
    const promptTokens = await countPromptTokens(messages, call);
    const entry = guardEntry(
      { id: 'estimate', model: call.model, batch: false, promptTokens, maxTokens: MAX_TOKENS },
      pricesOf(prices, call.model),
      prices.batchFactor,
    );
    total += entry.maxCost;
  }
  return total;
};

const dryRun = async (
  deps: ProposeDeps,
  options: ProposeOptions,
  jobs: readonly Job[],
  prices: Prices,
  calls: readonly ModelCall[],
): Promise<number> => {
  const estimate = round(await estimateOf(deps.messages, prices, calls));
  deps.log(`estimate ${estimate} USD for ${calls.length} calls`);
  deps.log(`cost check: ${deps.cost(estimate, join(options.dir, 'ledger.json'))}`);
  deps.log(`dry run, ${jobs.length} lessons, nothing paid and nothing written`);
  return 0;
};

const costAllowed = (deps: ProposeDeps, options: ProposeOptions, ledger: string): boolean => {
  if (options.ownerApproved) return true;
  const used = spent(readLedger(ledger));
  const estimate = round(Math.max(0, options.ceiling - used));
  const verdict = deps.cost(estimate, ledger);
  if (verdict === 'run') return true;
  deps.log(verdict);
  deps.log(`estimate ${estimate} USD: ceiling ${options.ceiling} minus spent ${round(used)}`);
  deps.log('after an owner answer, run again with --owner-approved');
  return false;
};

const pay = async (
  deps: ProposeDeps,
  options: ProposeOptions,
  prices: Prices,
  jobs: readonly Job[],
  calls: readonly ModelCall[],
): Promise<number> => {
  const settings = readPipelineSettings();
  const paidDeps = {
    messages: deps.messages,
    guard: fileGuard(join(options.dir, 'ledger.json'), options.ceiling, settings.callTimeoutMs),
    pricesOf: (model: string) => pricesOf(prices, model),
    batchFactor: prices.batchFactor,
    runId: (deps.now ?? (() => new Date()))().toISOString().replace(/[-:.]/g, ''),
  };
  const rows: Proposal[] = [];
  let refusedCount = 0;
  let failed = 0;
  let actual = 0;
  let exit = 0;
  for (const [index, { lessonId, entries }] of jobs.entries()) {
    const paid = await paidCall(paidDeps, `notes-${lessonId}`, calls[index] as ModelCall);
    if (paid.kind === 'refused') {
      deps.log(`reservation refused, remaining budget: ${paid.remaining.toFixed(4)} USD`);
      exit = 2;
      break;
    }
    actual += paid.cost;
    const checked = paid.kind === 'failed' ? undefined : checkTaskResponse(notesAnswerSchema, paid);
    if (checked?.kind !== 'ok') {
      failed += entries.filter(({ flagged }) => flagged).length;
      deps.log(`${lessonId}: failed`);
      continue;
    }
    const { rows: kept, refused } = checkAnswer(checked.answer, entries, options.terms);
    refusedCount += refused.length;
    for (const { id, reason } of refused) deps.log(`${lessonId} ${id}: refused, ${reason}`);
    for (const { id, note } of kept) rows.push({ lessonId, id, old: (entries.find((entry) => entry.id === id) as Entry).note, new: note });
  }
  writeJson(options.out, rows);
  deps.log(`proposed ${rows.length}, refused ${refusedCount}, failed ${failed}, cost ${round(actual)} USD`);
  return exit;
};

export async function propose(db: Firestore, deps: ProposeDeps, options: ProposeOptions): Promise<number> {
  if (options.terms.length === 0 || options.terms.includes('')) throw new Error('--match must not be empty');
  const { jobs, flagged, flaggedLessons, skipped } = await surveyOf(db, options.uid, options.terms);
  for (const { lessonId, entries } of jobs) deps.log(`${lessonId}: ${entries.length}`);
  deps.log(`matching notes: ${flagged} in ${flaggedLessons} lessons`);
  deps.log(`notes sent: ${jobs.reduce((total, { entries }) => total + entries.length, 0)} in ${jobs.length} lessons`);
  deps.log(`skipped lessons: ${skipped.length}`);
  for (const lessonId of skipped) deps.log(`skipped ${lessonId}`);
  if (jobs.length === 0) return 0;
  const settings = readPipelineSettings();
  const prompt = loadPrompt(readFileSync(new URL('./prompt.md', import.meta.url), 'utf8'));
  const prices = readPrices();
  const calls = jobs.map(
    ({ lessonId, entries }): ModelCall => ({
      model: settings.model,
      effort: 'low',
      maxTokens: MAX_TOKENS,
      ...notesRequest(prompt.body, lessonId, entries),
    }),
  );
  if (options.dryRun) return dryRun(deps, options, jobs, prices, calls);
  mkdirSync(options.dir, { recursive: true });
  return withLock(options.dir, async () =>
    costAllowed(deps, options, join(options.dir, 'ledger.json')) ? pay(deps, options, prices, jobs, calls) : 3,
  );
}

export async function accounts(db: Firestore, log: (line: string) => void): Promise<number> {
  for (const ref of await db.collection('learners').listDocuments()) {
    const count = await ref.collection('lessons').count().get();
    log(`${ref.id}: ${count.data().count} lessons`);
  }
  return 0;
}

export type ApplyOptions = { uid: string; file: string; dryRun: boolean };

type Landed = { kind: 'skipped' } | { kind: 'done'; changed: number; newer: number };

const rowsOfLesson = (rows: readonly Proposal[], lessonId: string): Row[] =>
  rows.filter((row) => row.lessonId === lessonId).map(({ id, old, new: next }) => ({ id, old, new: next }));

const land = (db: Firestore, options: ApplyOptions, lessonId: string, rows: readonly Row[]): Promise<Landed> =>
  db.runTransaction(async (tx) => {
    const ref = db.doc(lessonPath(options.uid, lessonId));
    const [snapshot, sources] = await Promise.all([tx.get(ref), tx.get(db.collection(`${learnerPath(options.uid)}/sources`))]);
    const data = snapshot.data();
    if (data === undefined || data.deletedAt !== undefined) return { kind: 'skipped' };
    if (sources.docs.some((source) => blocksPatch(source.data(), lessonId))) return { kind: 'skipped' };
    const { items, changed, newer } = applyNotes(data, rows);
    if (changed.length > 0) {
      if (!lessonDocSchema.safeParse({ ...data, items }).success) return { kind: 'skipped' };
      if (!options.dryRun) tx.update(ref, { items, updatedAt: FieldValue.serverTimestamp() });
    }
    return { kind: 'done', changed: changed.length, newer: newer.length };
  });

export async function apply(db: Firestore, log: (line: string) => void, options: ApplyOptions): Promise<number> {
  const rows = rowsSchema.parse(JSON.parse(readFileSync(options.file, 'utf8')));
  let changed = 0;
  let newer = 0;
  let skipped = 0;
  for (const lessonId of [...new Set(rows.map((row) => row.lessonId))]) {
    const own = rowsOfLesson(rows, lessonId);
    const landed = await land(db, options, lessonId, own);
    if (landed.kind === 'skipped') skipped += own.length;
    else {
      changed += landed.changed;
      newer += landed.newer;
    }
  }
  log(`${options.dryRun ? 'dry run: would change' : 'changed'} ${changed}, newer ${newer}, skipped ${skipped}`);
  return 0;
}
