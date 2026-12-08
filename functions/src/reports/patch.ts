import { isDeepStrictEqual } from 'node:util';
import { parseKey } from '@repentitor/core/entry/key';
import type { Learner } from '@repentitor/core/store/learner';
import { learnerPath, lessonPath, platformConfigPath, wordPagePath } from '@repentitor/core/store/paths';
import { serviceStateOf } from '@repentitor/core/store/platform-config';
import type { Report } from '@repentitor/core/store/report';
import type { Word } from '@repentitor/core/store/words';
import { loadPrompt } from '@repentitor/pipeline/request';
import {
  applyLessonPatch,
  applyWordPatch,
  blocksPatch,
  patchEntryCap,
  type ReportAnswer,
  reportAnswerSchema,
  reportFailureLimit,
  reportJsonSchema,
  reportRequest,
  snapshotCap,
} from '@repentitor/pipeline/tasks/report';
import { type DocumentData, FieldPath, FieldValue, type Transaction, type UpdateData } from 'firebase-admin/firestore';
import parameters from '../../../docs/parameters.md?raw';
import prompt from '../../../packages/pipeline/prompts/report.md?raw';
import { type ModelCallDeps, type ModelRunResult, runModelCall, settingsFor } from '../model/call.ts';
import { logModelCallRejected } from '../model/log.ts';

const { version, body } = loadPrompt(prompt);
const SNAPSHOT_CAP = snapshotCap(parameters);
const ENTRY_CAP = patchEntryCap(parameters);
const FAILURE_LIMIT = reportFailureLimit(parameters);

const LISTS = ['items', 'exercises'] as const;
const OPEN: readonly Report['status'][] = ['open', 'limited'];
const STATUS = { fix: 'fixed', 'no-change': 'rejected', 'needs-code': 'needs-code' } as const;

type Entry = Record<string, unknown>;
type List = (typeof LISTS)[number];
type Changes = UpdateData<DocumentData>;
type Applied = { kind: 'ok'; changed?: string[] } | { kind: 'changed' | 'schema' };

type Target = { kind: 'lesson'; path: string; lessonId: string; list: List; id: string } | { kind: 'own'; path: string; id: string };

type Copy = { kind: 'lesson'; path: string; lessonId: string; lesson: DocumentData } | { kind: 'own'; path: string; id: string; word: Word };

type Read = { kind: 'ready'; profile: Learner; copy: Copy } | { kind: 'missing' | 'stop' };

export type ReportPatchDeps = ModelCallDeps & { isAdmin: (uid: string) => Promise<boolean> };

const targetOf = (uid: string, report: Report): Target | undefined => {
  try {
    const entry = parseKey(report.key);
    if (entry.kind !== 'own') {
      const list = entry.kind === 'item' ? 'items' : 'exercises';
      return { kind: 'lesson', path: lessonPath(uid, entry.lessonId), lessonId: entry.lessonId, list, id: entry.id };
    }
    if (report.pageId === undefined) return undefined;
    return { kind: 'own', path: wordPagePath(uid, report.pageId), id: entry.id };
  } catch {
    return undefined;
  }
};

const entryOf = (lesson: DocumentData, list: List, id: string): Entry | undefined => {
  const entries: unknown = lesson[list];
  return Array.isArray(entries) ? (entries as Entry[]).find((entry) => entry.id === id) : undefined;
};

const liveLesson = (data: DocumentData | undefined): DocumentData | undefined => (data?.deletedAt === undefined ? data : undefined);

const wordOf = (page: DocumentData | undefined, id: string): Word | undefined => {
  const words: unknown = page?.words;
  return typeof words === 'object' && words !== null && Object.hasOwn(words, id) ? (words as Record<string, Word>)[id] : undefined;
};

const copyOf = (target: Target, data: DocumentData | undefined): Copy | undefined => {
  if (target.kind === 'own') {
    const word = wordOf(data, target.id);
    return word === undefined ? undefined : { ...target, word };
  }
  const lesson = liveLesson(data);
  return lesson === undefined || entryOf(lesson, target.list, target.id) === undefined
    ? undefined
    : { kind: 'lesson', path: target.path, lessonId: target.lessonId, lesson };
};

export const createReportPatch = (deps: ReportPatchDeps) => {
  const { db, allowlist, timeoutMs, now = Date.now, isAdmin, write } = deps;

  const reportRef = (uid: string, reportId: string) => db.doc(`${learnerPath(uid)}/reports/${reportId}`);
  const sources = (uid: string) => db.collection(`${learnerPath(uid)}/sources`);

  const claim = (uid: string, reportId: string): Promise<number | undefined> =>
    db.runTransaction(async (tx) => {
      const snapshot = await tx.get(reportRef(uid, reportId));
      const report = snapshot.data() as Report | undefined;
      const at = now();
      const claimedAt = report?.handling?.claimedAt;
      if (report === undefined || !OPEN.includes(report.status) || (claimedAt !== undefined && at - claimedAt < timeoutMs)) return undefined;
      tx.update(snapshot.ref, { 'handling.claimedAt': at });
      return at;
    });

  const end = (uid: string, reportId: string, claimed: number, changesOf?: (tx: Transaction, report: Report) => Promise<Changes>) =>
    db.runTransaction(async (tx) => {
      const ref = reportRef(uid, reportId);
      const report = (await tx.get(ref)).data() as Report | undefined;
      if (report === undefined || !OPEN.includes(report.status) || report.handling?.claimedAt !== claimed) return;
      const changes = changesOf === undefined ? {} : await changesOf(tx, report);
      tx.update(ref, { ...changes, 'handling.claimedAt': FieldValue.delete() });
    });

  const paidFailure = (report: Report, diagnosis: string): Changes => {
    const failures = (report.handling?.failures ?? 0) + 1;
    if (failures < FAILURE_LIMIT) return { 'handling.failures': failures };
    return {
      'handling.failures': failures,
      status: 'needs-code',
      claudeVerdict: { outcome: 'needs-code', diagnosis },
      resolution: { at: now(), by: 'code', code: 'failed' },
    };
  };

  const answered = (answer: ReportAnswer, changed: string[] | undefined): Changes => ({
    status: STATUS[answer.outcome],
    claudeVerdict: { outcome: answer.outcome, diagnosis: answer.diagnosis },
    resolution: { at: now(), by: 'model', note: answer.note, ...(changed === undefined ? {} : { changed }) },
  });

  const blocked = (found: { docs: { data(): DocumentData }[] }, lessonId: string): boolean =>
    found.docs.some((source) => blocksPatch(source.data(), lessonId));

  const applyLesson = async (tx: Transaction, uid: string, copy: Extract<Copy, { kind: 'lesson' }>, answer: ReportAnswer): Promise<Applied> => {
    const ref = db.doc(copy.path);
    const [snapshot, found] = await Promise.all([tx.get(ref), tx.get(sources(uid))]);
    if (blocked(found, copy.lessonId)) return { kind: 'changed' };
    if (answer.outcome !== 'fix') return { kind: 'ok' };
    const lesson = liveLesson(snapshot.data());
    if (lesson === undefined) return { kind: 'changed' };
    const replaced = LISTS.some((list) =>
      answer[list].some(({ id }) => !isDeepStrictEqual(entryOf(lesson, list, id), entryOf(copy.lesson, list, id))),
    );
    if (replaced) return { kind: 'changed' };
    const result = applyLessonPatch(lesson, answer, ENTRY_CAP);
    if (result.kind === 'schema') return result;
    tx.update(ref, { items: result.items, exercises: result.exercises, updatedAt: FieldValue.serverTimestamp() });
    return { kind: 'ok', changed: result.changed };
  };

  const applyWord = async (tx: Transaction, copy: Extract<Copy, { kind: 'own' }>, answer: ReportAnswer): Promise<Applied> => {
    if (answer.outcome !== 'fix') return { kind: 'ok' };
    const ref = db.doc(copy.path);
    const current = wordOf((await tx.get(ref)).data(), copy.id);
    if (!isDeepStrictEqual(current, copy.word)) return { kind: 'changed' };
    const result = applyWordPatch(current, answer.word);
    if (result.kind === 'schema') return result;
    const field = (name: string) => new FieldPath('words', copy.id, name);
    const { en, example, note, accept } = result.fields;
    tx.update(
      ref,
      field('en'),
      en,
      field('example'),
      example,
      field('note'),
      note,
      field('accept'),
      accept,
      'updatedAt',
      FieldValue.serverTimestamp(),
    );
    return { kind: 'ok', changed: [copy.id] };
  };

  const readTarget = async (uid: string, report: Report): Promise<Read> => {
    const target = targetOf(uid, report);
    if (target === undefined) return { kind: 'missing' };
    const [learner, stored, found] = await Promise.all([
      db.doc(learnerPath(uid)).get(),
      db.doc(target.path).get(),
      target.kind === 'lesson' ? sources(uid).get() : undefined,
    ]);
    const profile = learner.data() as Learner | undefined;
    if (profile === undefined) return { kind: 'stop' };
    const copy = copyOf(target, stored.data());
    if (copy === undefined) return { kind: 'missing' };
    if (copy.kind === 'lesson' && found !== undefined && blocked(found, copy.lessonId)) return { kind: 'stop' };
    return { kind: 'ready', profile, copy };
  };

  const settle = async (uid: string, reportId: string, claimed: number, copy: Copy, result: ModelRunResult<ReportAnswer>): Promise<void> => {
    if (result.kind === 'refused') {
      await end(uid, reportId, claimed, async () => ({ status: 'limited', 'handling.limitedBy': result.limit }));
      return;
    }
    if (result.kind === 'failed') {
      if (result.paid) await end(uid, reportId, claimed, async (_tx, current) => paidFailure(current, result.failure));
      return;
    }
    const { answer } = result;
    await end(uid, reportId, claimed, async (tx, current) => {
      const applied = copy.kind === 'lesson' ? await applyLesson(tx, uid, copy, answer) : await applyWord(tx, copy, answer);
      return applied.kind === 'ok' ? answered(answer, applied.changed) : paidFailure(current, applied.kind);
    });
  };

  const run = async (uid: string, reportId: string, claimed: number): Promise<void> => {
    const config = (await db.doc(platformConfigPath()).get()).data();
    const state = serviceStateOf(config);
    if (state !== 'normal') {
      logModelCallRejected({ uid, taskClass: 'report', reason: state }, write);
      return;
    }

    const report = (await reportRef(uid, reportId).get()).data() as Report | undefined;
    if (report === undefined) return;
    const read = await readTarget(uid, report);
    if (read.kind !== 'ready') {
      if (read.kind === 'missing') {
        await end(uid, reportId, claimed, async () => ({ status: 'rejected', resolution: { at: now(), by: 'code', code: 'missing' } }));
      }
      return;
    }
    const { profile, copy } = read;

    const result = await runModelCall(
      {
        settings: settingsFor(config, 'report', allowlist),
        request: reportRequest(
          body,
          {
            profile: { nativeLanguage: profile.nativeLanguage, level: profile.level },
            report,
            content: copy.kind === 'lesson' ? { lesson: copy.lesson } : { word: copy.word },
          },
          SNAPSHOT_CAP,
        ),
        output: reportAnswerSchema,
        format: { type: 'json_schema', schema: reportJsonSchema },
        promptVersion: version,
        uid,
        taskClass: 'report',
        admin: await isAdmin(uid),
        budget: 'sync',
        begin: claimed,
      },
      deps,
    );
    await settle(uid, reportId, claimed, copy, result);
  };

  return async (uid: string, reportId: string): Promise<void> => {
    const claimed = await claim(uid, reportId);
    if (claimed === undefined) return;
    try {
      await run(uid, reportId, claimed);
    } finally {
      await end(uid, reportId, claimed);
    }
  };
};
