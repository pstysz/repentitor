import { flattenDoc, type GoogleDoc } from '@repentitor/core/lesson/flatten';
import { hashSection } from '@repentitor/core/lesson/hash';
import type { Lesson } from '@repentitor/core/lesson/schema';
import { splitSections } from '@repentitor/core/lesson/split';
import type { BatchReport } from './batch.ts';
import { type CheckCounts, countChecks, type Outcome, type ResponseContext, timedOut } from './failure.ts';
import type { Budget, Trigger } from './guard.ts';
import { HOLD_AFTER } from './hold.ts';
import type { PipelineSettings } from './models.ts';
import { type CodeFields, codeFields, type LearnerProfile, type LessonCall, lessonCall } from './request.ts';

type Section = ReturnType<typeof splitSections>['sections'][number];

export { HOLD_AFTER };

export type SectionState = {
  hash?: string;
  notImported?: true;
  failures?: { hash: string; count: number; class?: Exclude<Outcome['kind'], 'lesson'> };
  short?: true;
  missing?: true;
  inOtherSource?: true;
  regenerate?: true;
};

export type BatchSection = { hash: string; fields: CodeFields; change: 'new' | 'changed' };

export type BatchRecord = {
  runId: string;
  model: string;
  promptVersion: number;
  submittedAt: string;
  batchId?: string;
  sections: Record<string, BatchSection>;
};

export type SourceState = { sections: Record<string, SectionState>; firstImport?: true; batch?: BatchRecord };

export type PlannedSection = { section: Section; fields: CodeFields; hash: string; change: 'new' | 'changed' };

export type Plan = {
  firstImport: boolean;
  send: PlannedSection[];
  unchanged: string[];
  empty: string[];
  notImported: string[];
  held: string[];
  short: string[];
  inOtherSource: string[];
  state: SourceState;
};

type Skip = 'unchanged' | 'empty' | 'notImported' | 'held' | 'short' | 'inOtherSource';

const skipOf = (section: Section, stored: SectionState | undefined, hash: string, threshold: number, regenerate: boolean): Skip | undefined => {
  if (stored?.inOtherSource) return 'inOtherSource';
  if (stored?.notImported) return 'notImported';
  if (section.chars === 0) return 'empty';
  const failures = stored?.failures;
  if (failures !== undefined && failures.count >= HOLD_AFTER && failures.hash === hash) return 'held';
  if (regenerate && stored?.regenerate === true) return undefined;
  if (stored?.hash === hash) return 'unchanged';
  if (stored?.hash !== undefined && section.chars < threshold) return 'short';
  return undefined;
};

const recheck = (stored: SectionState | undefined, hash: string, short: boolean): SectionState | undefined => {
  if (stored === undefined) return undefined;
  const { short: _unmarked, missing: _returned, ...rest } = stored;
  const { failures, ...kept } = rest;
  const next = failures !== undefined && failures.hash === hash ? rest : kept;
  return short ? { ...next, short: true } : next;
};

export const isFirstImport = (state: SourceState): boolean => {
  const entries = Object.values(state.sections).filter(({ inOtherSource }) => inOtherSource !== true);
  return entries.length === 0 || (state.firstImport === true && entries.every(({ hash }) => hash === undefined));
};

export const markMissing = (next: SourceState['sections'], stored: SourceState['sections'], sections: readonly Section[]): void => {
  const inDoc = new Set(sections.map(({ id }) => id));
  for (const [id, state] of Object.entries(stored)) {
    if (inDoc.has(id) || state.inOtherSource === true) continue;
    const { regenerate: _dropped, ...rest } = state;
    next[id] = { ...rest, missing: true };
  }
};

export const planRun = async (
  doc: GoogleDoc,
  state: SourceState,
  {
    firstImportSize,
    shortSectionThreshold,
    regenerate = false,
  }: Pick<PipelineSettings, 'firstImportSize' | 'shortSectionThreshold'> & { regenerate?: boolean },
): Promise<Plan> => {
  const { sections, duplicates } = splitSections(flattenDoc(doc));
  if (duplicates.length > 0) throw new Error(`duplicate section headings: ${duplicates.join(', ')}`);
  const firstImport = isFirstImport(state);
  const plan: Plan = {
    firstImport,
    send: [],
    unchanged: [],
    empty: [],
    notImported: [],
    held: [],
    short: [],
    inOtherSource: [],
    state: {
      ...(firstImport ? { firstImport: true as const } : {}),
      ...(state.batch === undefined ? {} : { batch: state.batch }),
      sections: { ...state.sections },
    },
  };
  const candidates: PlannedSection[] = [];
  for (const [index, section] of sections.entries()) {
    const stored = state.sections[section.id];
    const hash = await hashSection(section.text);
    const skip = skipOf(section, stored, hash, shortSectionThreshold, regenerate);
    const rechecked = recheck(stored, hash, skip === 'short');
    if (rechecked !== undefined) plan.state.sections[section.id] = rechecked;
    if (skip !== undefined) plan[skip].push(section.id);
    else candidates.push({ section, fields: codeFields(sections, index), hash, change: stored?.hash === undefined ? 'new' : 'changed' });
  }
  markMissing(plan.state.sections, state.sections, sections);
  if (!firstImport) {
    plan.send = candidates;
    return plan;
  }
  candidates.sort((a, b) => b.fields.order - a.fields.order);
  plan.send = candidates.slice(0, firstImportSize);
  for (const { section } of candidates.slice(firstImportSize)) {
    plan.notImported.push(section.id);
    plan.state.sections[section.id] = { notImported: true };
  }
  return plan;
};

export type StoredLesson = { lesson: Lesson; hash: string; promptVersion: number };

export type RunRequest = { id: string; sectionId: string; hash: string; call: LessonCall; context: ResponseContext };

export type SectionOutcome = { id: string; outcome: Outcome; differed?: readonly string[] };

export type SendResult =
  | { ok: true; outcomes: readonly SectionOutcome[]; stopped?: true }
  | { ok: false; remaining: number; outcomes: readonly SectionOutcome[] }
  | { ok: false; error: unknown; outcomes: readonly SectionOutcome[] };

export type SendPort = (call: { learner: string; budget: Budget; requests: readonly RunRequest[] }) => Promise<SendResult>;

export type RunReport = {
  firstImport: boolean;
  sent: string[];
  unchanged: string[];
  empty: string[];
  notImported: string[];
  held: string[];
  short: string[];
  inOtherSource: string[];
  failures: { sectionId: string; kind: Exclude<Outcome['kind'], 'lesson'> }[];
  written: string[];
  checks: CheckCounts;
  batchOpen?: string;
  batch?: BatchReport;
  stopped?: true;
  regenerationDropped?: { ids: string[]; limit?: string };
};

export type RunInput = {
  doc: GoogleDoc;
  state: SourceState;
  settings: PipelineSettings;
  prompt: { version: number; body: string };
  profile: LearnerProfile;
  date: string;
  runId: string;
  learner: string;
  previous: (sectionId: string) => { lesson: Lesson } | undefined;
  send: SendPort;
  waiting?: readonly string[];
  trigger?: Trigger;
};

export type RunResult =
  | { ok: true; state: SourceState; lessons: { sectionId: string; stored: StoredLesson }[]; report: RunReport }
  | { ok: false; pending: BatchRecord; state: SourceState; lessons: { sectionId: string; stored: StoredLesson }[]; report: RunReport }
  | { ok: false; remaining: number; limit?: string; state: SourceState; lessons: { sectionId: string; stored: StoredLesson }[]; report: RunReport }
  | { ok: false; error: unknown; state: SourceState; lessons: { sectionId: string; stored: StoredLesson }[]; report: RunReport };

export const requestOf = (input: Omit<RunInput, 'send'>, { section, fields, hash, change }: PlannedSection): RunRequest => {
  const stored = change === 'changed' ? input.previous(section.id) : undefined;
  if (change === 'changed' && stored === undefined) throw new Error(`no stored lesson for the changed section "${section.id}"`);
  const previous = stored?.lesson;
  const call = lessonCall(input.settings, {
    prompt: input.prompt.body,
    profile: input.profile,
    date: input.date,
    section,
    ...(previous === undefined ? {} : { previous }),
  });
  return { id: `${input.runId}-${section.id}`, sectionId: section.id, hash, call, context: { fields, previous: previous ?? null } };
};

export const applyOutcomes = (input: {
  state: SourceState;
  report: RunReport;
  promptVersion: number;
  finished: readonly { sectionId: string; hash: string; found: SectionOutcome }[];
}): { sectionId: string; stored: StoredLesson }[] => {
  const { state, report, promptVersion, finished } = input;
  const lessons: { sectionId: string; stored: StoredLesson }[] = [];
  for (const {
    sectionId,
    hash,
    found: { outcome },
  } of finished) {
    if (outcome.kind === 'lesson') {
      lessons.push({ sectionId, stored: { lesson: outcome.lesson, hash, promptVersion } });
      state.sections[sectionId] = { hash };
      report.written.push(sectionId);
      continue;
    }
    report.failures.push({ sectionId, kind: outcome.kind });
    if (outcome.kind === 'api' && outcome.type !== timedOut.type) continue;
    const stored = state.sections[sectionId];
    const count = stored?.failures?.hash === hash ? stored.failures.count + 1 : 1;
    state.sections[sectionId] = { ...stored, failures: { hash, count, class: outcome.kind } };
    if (count >= HOLD_AFTER) report.held.push(sectionId);
  }
  report.checks = countChecks(finished.map(({ found }) => found));
  return lessons;
};

export const runSource = async (input: RunInput): Promise<RunResult> => {
  const plan = await planRun(input.doc, input.state, input.settings);
  const waiting = new Set(input.waiting);
  const requests = plan.send.filter(({ section }) => !waiting.has(section.id)).map((planned) => requestOf(input, planned));
  const { firstImport, unchanged, empty, notImported, held, short, inOtherSource } = plan;
  const report: RunReport = {
    firstImport,
    sent: requests.map(({ sectionId }) => sectionId),
    unchanged,
    empty,
    notImported,
    held,
    short,
    inOtherSource,
    failures: [],
    written: [],
    checks: countChecks([]),
  };
  if (requests.length === 0) return { ok: true, state: plan.state, lessons: [], report };
  const sent = await input.send({ learner: input.learner, budget: firstImport ? 'firstImport' : 'sync', requests });
  const outcomes = new Map(sent.outcomes.map((outcome) => [outcome.id, outcome]));
  const finished = requests.flatMap(({ id, sectionId, hash }) => {
    const found = outcomes.get(id);
    if (found === undefined && sent.ok && sent.stopped !== true) throw new Error(`no outcome for the request "${id}"`);
    return found === undefined ? [] : [{ sectionId, hash, found }];
  });
  report.sent = finished.map(({ sectionId }) => sectionId);
  if (sent.ok && sent.stopped === true) report.stopped = true;
  const lessons = applyOutcomes({ state: plan.state, report, promptVersion: input.prompt.version, finished });
  const result = { state: plan.state, lessons, report };
  if (sent.ok) return { ok: true, ...result };
  return 'error' in sent ? { ok: false, error: sent.error, ...result } : { ok: false, remaining: sent.remaining, ...result };
};
