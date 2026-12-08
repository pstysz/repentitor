import { type Account, accountSchema } from '@repentitor/core/store/account';
import { cefrLevel, type Learner, learnerSchema } from '@repentitor/core/store/learner';
import { accountPath, learnerPath, platformConfigPath } from '@repentitor/core/store/paths';
import { legalVersionsOf } from '@repentitor/core/store/platform-config';
import { reportSchema } from '@repentitor/core/store/report';
import type { FirebaseApp } from 'firebase/app';
import {
  collection,
  type DocumentData,
  type DocumentSnapshot,
  deleteField,
  doc,
  getDoc,
  getDocsFromServer,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_REMINDERS } from './fields.ts';
import type { LevelSuggestion, LinkedDoc, ProfileFields, ProfilePort, ProfileState, Reminders, ReportRow } from './port.ts';

export const REPORT_LIST_LENGTH = 40;

const PROFILE_KEYS = ['displayName', 'nativeLanguage', 'level', 'interests'] as const satisfies readonly (keyof ProfileFields)[];

type Snap = { exists: boolean; fromCache: boolean; data?: DocumentData } | undefined;

export function profileState(account: Snap, learner: Snap): ProfileState {
  if (account === undefined || learner === undefined) return { status: 'loading' };
  if (!learner.exists) return { status: learner.fromCache ? 'loading' : 'absent' };
  const { displayName, nativeLanguage, level, interests, openReports, reportSeq, answeredReports } = learner.data as Learner;
  const timezone: unknown = account.exists ? account.data?.timezone : undefined;
  if (typeof timezone !== 'string') return { status: account.fromCache ? 'loading' : 'error' };
  const uiLanguage: unknown = account.data?.uiLanguage;
  const levelSuggestion = storedSuggestion(learner.data?.levelSuggestion);
  const consents = storedConsents(account.data?.consents);
  return {
    status: 'present',
    data: {
      displayName,
      nativeLanguage,
      level,
      interests,
      openReports,
      reportSeq,
      answeredReports: answeredReports ?? 0,
      timezone,
      ...(typeof uiLanguage === 'string' ? { uiLanguage } : {}),
      reminders: storedReminders(account.data?.reminders),
      ...(levelSuggestion === undefined ? {} : { levelSuggestion }),
      ...(consents.length === 0 ? {} : { consents }),
    },
  };
}

function storedSuggestion(value: unknown): LevelSuggestion | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { level, reason, at } = value as Record<string, unknown>;
  const parsed = cefrLevel.safeParse(level);
  return parsed.success && typeof reason === 'string' && at instanceof Timestamp ? { level: parsed.data, reason, at: at.toMillis() } : undefined;
}

function storedConsents(value: unknown): string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value) : [];
}

function storedReminders(value: unknown): Reminders {
  if (typeof value !== 'object' || value === null) return DEFAULT_REMINDERS;
  const { on, time, days } = value as Record<string, unknown>;
  return typeof on === 'boolean' && typeof time === 'string' && Array.isArray(days) ? (value as Reminders) : DEFAULT_REMINDERS;
}

function reportRow(id: string, data: DocumentData): ReportRow | undefined {
  const parsed = reportSchema.safeParse(data);
  if (!parsed.success || !(parsed.data.createdAt instanceof Timestamp)) return undefined;
  const { key, status, snapshot, resolution } = parsed.data;
  return {
    id,
    key,
    status,
    createdAt: parsed.data.createdAt.toMillis(),
    snapshot,
    ...(resolution === undefined
      ? {}
      : {
          resolution: {
            at: resolution.at,
            ...(resolution.note === undefined ? {} : { note: resolution.note }),
            ...(resolution.code === undefined ? {} : { code: resolution.code }),
          },
        }),
  };
}

function linkedDoc(id: string, data: DocumentData): LinkedDoc | undefined {
  if (typeof data.docId !== 'string') return undefined;
  const title: unknown = data.sync?.title;
  return typeof title === 'string' ? { id, title } : { id };
}

function toSnap(snapshot: DocumentSnapshot): Snap {
  const data = snapshot.data();
  return { exists: snapshot.exists(), fromCache: snapshot.metadata.fromCache, ...(data === undefined ? {} : { data }) };
}

function checkedOnboarding(account: Account, learner: Learner): [Account, Learner] {
  if ('consents' in account) throw new Error('consents are written by a function');
  if ('levelSuggestion' in learner) throw new Error('levelSuggestion is written by a function');
  return [accountSchema.parse(account), learnerSchema.parse(learner)];
}

export function firestoreProfilePort(app: FirebaseApp): ProfilePort {
  const db = getFirestore(app);
  return {
    watch: (uid, listener) => {
      let account: Snap;
      let learner: Snap;
      let failed = false;
      const fail = () => {
        failed = true;
        listener({ status: 'error' });
      };
      const emit = () => {
        if (!failed) listener(profileState(account, learner));
      };
      const options = { includeMetadataChanges: true };
      const stopAccount = onSnapshot(
        doc(db, accountPath(uid)),
        options,
        (snapshot) => {
          account = toSnap(snapshot);
          emit();
        },
        fail,
      );
      const stopLearner = onSnapshot(
        doc(db, learnerPath(uid)),
        options,
        (snapshot) => {
          learner = toSnap(snapshot);
          emit();
        },
        fail,
      );
      return () => {
        stopAccount();
        stopLearner();
      };
    },
    onboard: async (uid, account, learner) => {
      const [accountData, learnerData] = checkedOnboarding(account, learner);
      const batch = writeBatch(db);
      batch.set(doc(db, accountPath(uid)), accountData);
      batch.set(doc(db, learnerPath(uid)), learnerData);
      await batch.commit();
    },
    updateProfile: async (uid, fields) => {
      const update = Object.fromEntries(PROFILE_KEYS.filter((key) => key in fields).map((key) => [key, fields[key]]));
      if (Object.keys(update).length === 0) return;
      await updateDoc(doc(db, learnerPath(uid)), update);
    },
    setUiLanguage: async (uid, language, reminderLanguage) => {
      await updateDoc(doc(db, accountPath(uid)), {
        uiLanguage: language === null ? deleteField() : language,
        ...(reminderLanguage === undefined ? {} : { 'reminders.language': reminderLanguage }),
      });
    },
    setReminders: async (uid, reminders) => {
      await updateDoc(doc(db, accountPath(uid)), { reminders: accountSchema.shape.reminders.parse(reminders) });
    },
    legalVersions: async () => {
      try {
        return legalVersionsOf((await getDoc(doc(db, platformConfigPath()))).data());
      } catch {
        return undefined;
      }
    },
    reports: async (uid) => {
      const found = await getDocsFromServer(
        query(collection(db, `${learnerPath(uid)}/reports`), orderBy('createdAt', 'desc'), limit(REPORT_LIST_LENGTH)),
      );
      return found.docs.flatMap((each) => reportRow(each.id, each.data()) ?? []);
    },
    watchLinkedDocs: (uid, listener) =>
      onSnapshot(
        collection(db, `${learnerPath(uid)}/sources`),
        (snapshot) => listener(snapshot.docs.flatMap((each) => linkedDoc(each.id, each.data()) ?? [])),
        () => listener([]),
      ),
  };
}
