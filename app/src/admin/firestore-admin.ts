import { parseKey } from '@repentitor/core/entry/key';
import { type AdminAction, listAccountsResult, regenerateLessonsResult } from '@repentitor/core/platform/admin-actions';
import { issueText } from '@repentitor/core/report/issue';
import { auditEntrySchema } from '@repentitor/core/store/audit-log';
import { learnerSchema } from '@repentitor/core/store/learner';
import {
  learnerPath,
  lessonPath,
  platformConfigPath,
  platformDayPath,
  platformHealthHoursPath,
  platformHealthPath,
  platformUsageMonthPath,
  platformUsagePath,
  reportPath,
  sourcePath,
} from '@repentitor/core/store/paths';
import { modelFeaturesOf, modelSettingsSchema, serviceStateOf } from '@repentitor/core/store/platform-config';
import { platformDaySchema } from '@repentitor/core/store/platform-day';
import { healthHourSchema, platformHealthSchema } from '@repentitor/core/store/platform-health';
import { registrationRefusal } from '@repentitor/core/store/registration';
import { reportSchema } from '@repentitor/core/store/report';
import { closedMonthSchema, platformUsageSchema, utcMonth } from '@repentitor/core/store/usage';
import {
  collection,
  type DocumentData,
  type DocumentSnapshot,
  doc,
  documentId,
  type Firestore,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  type QueryDocumentSnapshot,
  query,
  startAfter,
  Timestamp,
  where,
} from 'firebase/firestore';
import { z } from 'zod';
import { REPORT_LIST_LENGTH } from '../profile/firestore-profile.ts';
import { sourceOf } from '../sync/source.ts';
import { hourWindow } from './health-figures.ts';
import type { AdminPort, AdminReport, AuditRow, Cursor, FailedSync, Page } from './port.ts';

export const PAGE_LENGTH = 50;

async function readPage(db: Firestore, path: string, field: string, after: Cursor | undefined): Promise<Page<QueryDocumentSnapshot>> {
  const ordered = [collection(db, path), orderBy(field, 'desc'), limit(PAGE_LENGTH + 1)] as const;
  const snapshot = await getDocsFromServer(after ? query(...ordered, startAfter(after as unknown as QueryDocumentSnapshot)) : query(...ordered));
  const entries = snapshot.docs.slice(0, PAGE_LENGTH);
  const last = entries.at(-1);
  return { entries, next: snapshot.size > PAGE_LENGTH && last ? (last as unknown as Cursor) : null };
}

function rowOf(snapshot: QueryDocumentSnapshot): AuditRow {
  const { at: _at, ...entry } = auditEntrySchema.parse(snapshot.data());
  return { ...entry, id: snapshot.id, at: (snapshot.get('at') as Timestamp).toMillis() };
}

function nativeLanguageOf(learner: DocumentSnapshot): string | undefined {
  const parsed = learnerSchema.shape.nativeLanguage.safeParse(learner.get('nativeLanguage'));
  return parsed.success ? parsed.data : undefined;
}

function reportOf(uid: string, id: string, data: DocumentData, nativeLanguage: string | undefined): AdminReport | undefined {
  const parsed = reportSchema.safeParse(data);
  if (!parsed.success) return undefined;
  const report = parsed.data;
  const { createdAt } = report;
  if (!(createdAt instanceof Timestamp)) return undefined;
  const { resolution, claudeVerdict } = report;
  return {
    uid,
    id,
    key: report.key,
    reason: report.reason,
    status: report.status,
    createdAt: createdAt.toMillis(),
    comment: report.comment,
    userAnswer: report.userAnswer,
    verdict: report.verdict,
    ...(claudeVerdict === undefined ? {} : { diagnosis: claudeVerdict.diagnosis }),
    ...(nativeLanguage === undefined ? {} : { nativeLanguage }),
    ...(resolution === undefined
      ? {}
      : {
          resolution: {
            at: resolution.at,
            ...(resolution.code === undefined ? {} : { code: resolution.code }),
            ...(resolution.issue === undefined ? {} : { issue: resolution.issue }),
            ...(resolution.note === undefined ? {} : { note: resolution.note }),
          },
        }),
  };
}

const mirrorSchema = () =>
  z.object({
    sources: z.record(
      z.string(),
      z.looseObject({
        cause: z.string().exactOptional(),
        failedRuns: z.number(),
        paused: z.boolean(),
        at: z.instanceof(Timestamp).exactOptional(),
        held: z.record(z.string(), z.unknown()).exactOptional(),
      }),
    ),
  });

function failedSyncsOf(uid: string, data: DocumentData): FailedSync[] {
  const parsed = mirrorSchema().safeParse(data);
  if (!parsed.success) return [];
  return Object.entries(parsed.data.sources).map(([sourceId, entry]) => ({
    uid,
    sourceId,
    cause: entry.cause,
    failedRuns: entry.failedRuns,
    paused: entry.paused,
    at: entry.at?.toMillis(),
    held: Object.keys(entry.held ?? {}).length,
  }));
}

type AdminCall = (name: AdminAction | 'listAccounts' | 'deleteAccount', data: unknown) => Promise<unknown>;

const dataOf = (result: unknown): unknown => (typeof result === 'object' && result !== null && 'data' in result ? result.data : undefined);

export function firestoreAdminPort(db: Firestore, call: AdminCall): AdminPort {
  const readNativeLanguage = async (uid: string): Promise<string | undefined> => nativeLanguageOf(await getDocFromServer(doc(db, learnerPath(uid))));
  return {
    auditLog: async (after) => {
      const { entries, next } = await readPage(db, 'auditLog', 'at', after);
      return { entries: entries.map(rowOf), next };
    },
    registration: async () => {
      const [config, usage] = await Promise.all([getDocFromServer(doc(db, platformConfigPath())), getDocFromServer(doc(db, platformUsagePath()))]);
      return {
        state: config.get('switches.registration') === 'open' ? 'open' : 'closed',
        refusal: registrationRefusal(config.data(), usage.data(), Date.now()),
      };
    },
    setRegistration: async (state) => {
      await call('setRegistration', { state });
    },
    serviceState: async () => {
      const newest = getDocsFromServer(query(collection(db, 'auditLog'), where('action', '==', 'setServiceState'), orderBy('at', 'desc'), limit(1)))
        .then(({ docs: [entry] }) => entry && rowOf(entry))
        .catch(() => undefined);
      const [config, entry] = await Promise.all([getDocFromServer(doc(db, platformConfigPath())), newest]);
      return { state: serviceStateOf(config.data()), setBy: entry && { actor: entry.actor, at: entry.at } };
    },
    setServiceState: async (state) => {
      await call('setServiceState', { state });
    },
    models: async () => {
      const config = await getDocFromServer(doc(db, platformConfigPath()));
      return {
        features: modelFeaturesOf(config.data()),
        models: Object.keys(modelSettingsSchema.shape.prices.parse(config.get('prices'))).sort(),
        taskClasses: modelSettingsSchema.shape.taskClasses.parse(config.get('taskClasses')),
      };
    },
    setModelFeatures: async (state) => {
      await call('setModelFeatures', { state });
    },
    setTaskModel: async (input) => {
      await call('setTaskModel', input);
    },
    platformDays: async (days) => {
      const snapshots = await Promise.all(days.map((day) => getDocFromServer(doc(db, platformDayPath(day)))));
      return snapshots.flatMap((snapshot, index) =>
        snapshot.exists() ? [{ ...platformDaySchema.parse(snapshot.data()), day: days[index] as string }] : [],
      );
    },
    reportQueue: async (after) => {
      const { entries, next } = await readPage(db, 'platform/admin/reports', 'createdAt', after);
      const mirrors = entries.map((each) => {
        const { uid, ...report } = each.data();
        return { uid: String(uid), id: each.id.slice(String(uid).length + 1), report };
      });
      const uids = [...new Set(mirrors.map(({ uid }) => uid))];
      const languages = new Map(await Promise.all(uids.map(async (uid) => [uid, await readNativeLanguage(uid).catch(() => undefined)] as const)));
      return { entries: mirrors.flatMap(({ uid, id, report }) => reportOf(uid, id, report, languages.get(uid)) ?? []), next };
    },
    accountReports: async (uid) => {
      const learner = await getDocFromServer(doc(db, learnerPath(uid)));
      const seq: unknown = learner.get('reportSeq');
      const newest = typeof seq === 'number' ? seq : 0;
      const numbers = Array.from({ length: Math.min(newest, REPORT_LIST_LENGTH) }, (_, index) => newest - index);
      const found = await Promise.all(numbers.map((number) => getDocFromServer(doc(db, reportPath(uid, number)))));
      const language = nativeLanguageOf(learner);
      return found.flatMap((each) => (each.exists() ? (reportOf(uid, each.id, each.data(), language) ?? []) : []));
    },
    issueText: async (report) => {
      const entry = parseKey(report.key);
      const lesson = entry.kind === 'own' ? undefined : (await getDocFromServer(doc(db, lessonPath(report.uid, entry.lessonId)))).data();
      return issueText(report, lesson);
    },
    recordIssue: async (input) => {
      await call('recordIssue', input);
    },
    rejectReport: async (input) => {
      await call('rejectReport', input);
    },
    listAccounts: async () => listAccountsResult.parse(dataOf(await call('listAccounts', {}))).accounts,
    accountSources: async (uid, ids) => {
      const found = await Promise.all(ids.map((id) => getDocFromServer(doc(db, sourcePath(uid, id)))));
      return found.flatMap((each) => (each.exists() ? [sourceOf(each.id, each.data())] : []));
    },
    blockAccount: async (uid) => {
      await call('blockAccount', { uid });
    },
    unblockAccount: async (uid) => {
      await call('unblockAccount', { uid });
    },
    unlinkSource: async (input) => {
      await call('unlinkSource', input);
    },
    deleteAccount: async (uid) => {
      await call('deleteAccount', { uid });
    },
    limits: async () => {
      const parsed = modelSettingsSchema.shape.limits.safeParse((await getDocFromServer(doc(db, platformConfigPath()))).get('limits'));
      return parsed.success ? parsed.data : undefined;
    },
    setLimitOverride: async (input) => {
      await call('setLimitOverride', input);
    },
    regenerateLessons: async (input) => regenerateLessonsResult.parse(dataOf(await call('regenerateLessons', input))),
    retrySync: async (input) => {
      await call('retrySync', input);
    },
    health: async (at) => {
      const [first] = hourWindow(at) as [string];
      const earlier = first.slice(0, 7);
      const [config, health, usage, closed, hours, mirror] = await Promise.all([
        getDocFromServer(doc(db, platformConfigPath())),
        getDocFromServer(doc(db, platformHealthPath())),
        getDocFromServer(doc(db, platformUsagePath())),
        earlier === utcMonth(at) ? undefined : getDocFromServer(doc(db, platformUsageMonthPath(earlier))),
        getDocsFromServer(query(collection(db, platformHealthHoursPath()), where(documentId(), '>=', first))),
        getDocsFromServer(collection(db, 'platform/admin/syncFailures')),
      ]);
      const counters = health.exists() ? platformHealthSchema.parse(health.data()) : undefined;
      const current = usage.exists() ? platformUsageSchema.parse(usage.data()).current : undefined;
      return {
        project: db.app.options.projectId ?? '',
        serviceState: serviceStateOf(config.data()),
        modelFeatures: modelFeaturesOf(config.data()),
        registration: config.get('switches.registration') === 'open' ? 'open' : 'closed',
        dailySumAt: counters?.dailySumAt,
        budget: counters?.budget && { ratio: counters.budget.ratio, at: counters.budget.at },
        waiting: current?.importPool?.waiting ?? 0,
        oldestDeferredAt: counters?.imports?.oldestDeferredAt,
        hours: Object.fromEntries(hours.docs.map((hour) => [hour.id, healthHourSchema.parse(hour.data())])),
        usageHours: {
          ...(closed?.exists() ? closedMonthSchema.parse(closed.data()).hours : undefined),
          ...current?.hours,
        },
        failedSyncs: mirror.docs.flatMap((entry) => failedSyncsOf(entry.id, entry.data())),
      };
    },
    statistics: async ({ days, previousMonth }) => {
      const [first, last] = [days[0], days.at(-1)] as [string, string];
      const [usage, closed, snapshot] = await Promise.all([
        getDocFromServer(doc(db, platformUsagePath())),
        getDocFromServer(doc(db, platformUsageMonthPath(previousMonth))),
        getDocsFromServer(query(doc(db, platformDayPath(first)).parent, where(documentId(), '>=', first), where(documentId(), '<=', last))),
      ]);
      return {
        usage: usage.exists() ? platformUsageSchema.parse(usage.data()) : undefined,
        closed: closed.exists() ? closedMonthSchema.parse(closed.data()) : undefined,
        days: Object.fromEntries(snapshot.docs.map((day) => [day.id, platformDaySchema.parse(day.data())])),
      };
    },
  };
}
