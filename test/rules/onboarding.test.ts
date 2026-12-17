import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { type DocumentData, deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { describe, it } from 'vitest';
import { cefrLevel, INTEREST_CAP, INTEREST_MAX, NATIVE_LANGUAGE_MAX } from '../../packages/core/src/store/learner.ts';
import { accountPath, learnerPath } from '../../packages/core/src/store/paths.ts';
import { BERLIN } from '../../packages/core/src/test-support.ts';
import { OWNER, rulesEnv } from './env.ts';

const { owner, other, anonymous, seed } = rulesEnv();

const account = accountPath(OWNER);
const learner = learnerPath(OWNER);
const settings = { timezone: BERLIN, reminders: { on: true, time: '18:30', days: [1, 3, 5] }, pushTokens: [] };
const profile = { displayName: 'Ada', nativeLanguage: 'pl', level: 'B1', interests: ['travel', 'music'], openReports: 0, reportSeq: 0 };
const consents = { '2026-11_2026-10': { acceptedAt: serverTimestamp() } };
const levelSuggestion = { level: 'B2', at: 1 };

const without = (data: DocumentData, field: string) => Object.fromEntries(Object.entries(data).filter(([key]) => key !== field));

const onboard = (db: ReturnType<typeof owner>, accountData: DocumentData = settings, learnerData: DocumentData = profile) => {
  const batch = writeBatch(db);
  batch.set(doc(db, account), accountData);
  batch.set(doc(db, learner), learnerData);
  return batch.commit();
};

const onboarded = async () => {
  await seed(account, { ...settings, consents });
  await seed(learner, { ...profile, levelSuggestion });
};

describe('onboarding rules', () => {
  it('lets the owner create the account and the learner in one batch', async () => {
    await assertSucceeds(onboard(owner()));
  });

  it('lets the owner create the account and the learner with a UI language', async () => {
    await assertSucceeds(onboard(owner(), { ...settings, uiLanguage: 'pl' }));
  });

  it('rejects an account create with consents', async () => {
    await assertFails(onboard(owner(), { ...settings, consents }));
  });

  it('rejects a learner create with levelSuggestion', async () => {
    await assertFails(onboard(owner(), settings, { ...profile, levelSuggestion }));
  });

  it('rejects a learner create with openReports other than 0', async () => {
    await assertFails(onboard(owner(), settings, { ...profile, openReports: 1 }));
  });

  it('rejects a learner create with reportSeq other than 0', async () => {
    await assertFails(onboard(owner(), settings, { ...profile, reportSeq: 1 }));
  });

  it('rejects an unknown field on create', async () => {
    await assertFails(onboard(owner(), { ...settings, extra: true }));
    await assertFails(onboard(owner(), settings, { ...profile, extra: true }));
  });

  it('rejects a create without a required field', async () => {
    await assertFails(onboard(owner(), without(settings, 'timezone')));
    await assertFails(onboard(owner(), settings, without(profile, 'displayName')));
    await assertFails(onboard(owner(), settings, without(profile, 'reportSeq')));
  });

  it('lets the owner update a learner field next to the function-written fields', async () => {
    await onboarded();
    await assertSucceeds(updateDoc(doc(owner(), account), 'uiLanguage', 'en'));
    await assertSucceeds(updateDoc(doc(owner(), learner), 'displayName', 'Ada L.'));
    await assertSucceeds(setDoc(doc(owner(), learner), { ...profile, level: 'B2', levelSuggestion }));
  });

  it('rejects an owner update of consents', async () => {
    await onboarded();
    await assertFails(updateDoc(doc(owner(), account), 'consents', { '2026-12_2026-10': { acceptedAt: serverTimestamp() } }));
  });

  it('rejects an owner update of levelSuggestion', async () => {
    await onboarded();
    await assertFails(updateDoc(doc(owner(), learner), 'levelSuggestion', { level: 'C1', at: 2 }));
  });

  it('rejects an owner update of the counters without a report', async () => {
    await onboarded();
    await assertFails(updateDoc(doc(owner(), learner), { openReports: 1, reportSeq: 1 }));
  });

  it('lets the owner read the account and the learner', async () => {
    await onboarded();
    await assertSucceeds(getDoc(doc(owner(), account)));
    await assertSucceeds(getDoc(doc(owner(), learner)));
  });

  it('rejects another account', async () => {
    await assertFails(onboard(other()));
    await onboarded();
    await assertFails(getDoc(doc(other(), account)));
    await assertFails(getDoc(doc(other(), learner)));
    await assertFails(updateDoc(doc(other(), account), 'uiLanguage', 'en'));
    await assertFails(updateDoc(doc(other(), learner), 'displayName', 'Ada L.'));
  });

  it('rejects an unauthenticated client', async () => {
    await assertFails(onboard(anonymous()));
    await onboarded();
    await assertFails(getDoc(doc(anonymous(), account)));
    await assertFails(getDoc(doc(anonymous(), learner)));
    await assertFails(updateDoc(doc(anonymous(), account), 'uiLanguage', 'en'));
    await assertFails(updateDoc(doc(anonymous(), learner), 'displayName', 'Ada L.'));
  });

  describe('the learner profile', () => {
    const interests = (count: number, length = INTEREST_MAX) => Array.from({ length: count }, (_, index) => String(index).padEnd(length, 'x'));
    const emoji = (count: number) => '😀'.repeat(count);
    const create = (data: DocumentData) => onboard(owner(), settings, { ...profile, ...data });

    it('accepts a create at the caps', async () => {
      await assertSucceeds(create({ nativeLanguage: 'a'.repeat(NATIVE_LANGUAGE_MAX), interests: interests(INTEREST_CAP) }));
    });

    it.each(cefrLevel.options)('accepts level %s', async (level) => {
      await assertSucceeds(create({ level }));
    });

    it('accepts an interest of 25 emoji, which are 50 units', async () => {
      await assertSucceeds(create({ interests: [emoji(INTEREST_MAX / 2)] }));
    });

    it('rejects an interest of 26 emoji, which are 52 units', async () => {
      await assertFails(create({ interests: [emoji(INTEREST_MAX / 2 + 1)] }));
    });

    it.each(['C3', '1', 1, null])('rejects the level %j on create', async (level) => {
      await assertFails(create({ level }));
    });

    it('rejects a long text level on create', async () => {
      await assertFails(create({ level: 'x'.repeat(5000) }));
    });

    it.each([[7], [null], [['pl']], ['a'.repeat(NATIVE_LANGUAGE_MAX + 1)]])('rejects the nativeLanguage %j on create', async (nativeLanguage) => {
      await assertFails(create({ nativeLanguage }));
    });

    it.each([['music'], [{}], [null], [interests(INTEREST_CAP + 1)], [[7]], [[null]], [[{ a: 'x' }]], [interests(1, INTEREST_MAX + 1)]])(
      'rejects the interests %j on create',
      async (value) => {
        await assertFails(create({ interests: value }));
      },
    );

    it('rejects an update of the level to C3', async () => {
      await onboarded();
      await assertFails(updateDoc(doc(owner(), learner), 'level', 'C3'));
    });

    it('rejects an update of the interests over the cap', async () => {
      await onboarded();
      await assertFails(updateDoc(doc(owner(), learner), 'interests', interests(INTEREST_CAP + 1)));
    });

    it('rejects an update of the nativeLanguage over the cap', async () => {
      await onboarded();
      await assertFails(updateDoc(doc(owner(), learner), 'nativeLanguage', 'a'.repeat(NATIVE_LANGUAGE_MAX + 1)));
    });

    it('accepts an update of the level to a listed value', async () => {
      await onboarded();
      await assertSucceeds(updateDoc(doc(owner(), learner), 'level', 'C2'));
    });
  });

  it('rejects a delete', async () => {
    await onboarded();
    await assertFails(deleteDoc(doc(owner(), account)));
    await assertFails(deleteDoc(doc(owner(), learner)));
  });
});
