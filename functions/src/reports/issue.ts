import { parseKey } from '@repentitor/core/entry/key';
import { awaitsIssue, type IssueSlots, issueKeyOf, issueText, linkable, returnIssueSlot, takeIssueSlot } from '@repentitor/core/report/issue';
import { learnerPath, lessonPath, platformHealthPath } from '@repentitor/core/store/paths';
import type { Report } from '@repentitor/core/store/report';
import { utcDay } from '@repentitor/core/store/usage';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { LogWrite } from '../model/log.ts';
import type { Github } from './github.ts';

type Claim = { claimedAt: number; candidate: number | undefined; report: Report };

export const createReportIssue = ({
  db,
  github,
  now,
  timeoutMs,
  cap,
  windowMs,
  log,
}: {
  db: Firestore;
  github: Github;
  now: () => number;
  timeoutMs: number;
  cap: number;
  windowMs: number;
  log: LogWrite;
}): ((uid: string, reportId: string) => Promise<void>) => {
  const reportRef = (uid: string, reportId: string) => db.doc(`${learnerPath(uid)}/reports/${reportId}`);
  const live = (report: Report, at: number): boolean => {
    const claimedAt = report.handling?.claimedAt;
    return claimedAt !== undefined && at - claimedAt < timeoutMs;
  };

  const claim = (uid: string, reportId: string): Promise<Claim | undefined> =>
    db.runTransaction(async (tx) => {
      const [snapshot, learner] = await tx.getAll(reportRef(uid, reportId), db.doc(learnerPath(uid)));
      const report = snapshot?.data() as Report | undefined;
      const at = now();
      if (snapshot === undefined || report === undefined || !awaitsIssue(report) || live(report, at) || !learner?.exists) return undefined;
      const { key, reason } = issueKeyOf(report);
      const found = await tx.get(db.collection(`${learnerPath(uid)}/reports`).where('key', '==', key));
      const siblings = found.docs
        .filter((doc) => doc.id !== reportId)
        .map((doc) => doc.data() as Report)
        .filter((sibling) => issueKeyOf(sibling).reason === reason);
      if (siblings.some((sibling) => live(sibling, at))) return undefined;
      const earlier = siblings
        .filter((sibling) => sibling.status === 'issued' && sibling.resolution?.issue !== undefined)
        .sort((a, b) => (b.resolution?.at ?? 0) - (a.resolution?.at ?? 0))[0];
      tx.update(snapshot.ref, { 'handling.claimedAt': at });
      return { claimedAt: at, candidate: earlier?.resolution?.issue, report };
    });

  const release = (uid: string, reportId: string, claimedAt: number): Promise<void> =>
    db.runTransaction(async (tx) => {
      const snapshot = await tx.get(reportRef(uid, reportId));
      if ((snapshot.data() as Report | undefined)?.handling?.claimedAt !== claimedAt) return;
      tx.update(snapshot.ref, { 'handling.claimedAt': FieldValue.delete() });
    });

  const moveSlot = (next: (counter: IssueSlots | undefined) => IssueSlots | undefined): Promise<IssueSlots | undefined> =>
    db.runTransaction(async (tx) => {
      const ref = db.doc(platformHealthPath());
      const moved = next((await tx.get(ref)).data()?.reportIssues as IssueSlots | undefined);
      if (moved !== undefined) tx.set(ref, { reportIssues: moved }, { merge: true });
      return moved;
    });

  const open = async (uid: string, report: Report): Promise<number | undefined> => {
    const entry = parseKey(report.key);
    const lesson = entry.kind === 'own' ? undefined : (await db.doc(lessonPath(uid, entry.lessonId)).get()).data();
    const text = issueText(report, lesson);
    const slot = await moveSlot((counter) => takeIssueSlot(counter, utcDay(now()), cap));
    if (slot === undefined) return undefined;
    try {
      return await github.createIssue(text);
    } catch (error) {
      await moveSlot((counter) => returnIssueSlot(counter, slot.day)).catch(() => undefined);
      throw error;
    }
  };

  const finish = (uid: string, reportId: string, claimedAt: number, issue: number): Promise<void> =>
    db.runTransaction(async (tx) => {
      const snapshot = await tx.get(reportRef(uid, reportId));
      const report = snapshot.data() as Report | undefined;
      if (report?.status !== 'needs-code' || report.handling?.claimedAt !== claimedAt) return;
      tx.update(snapshot.ref, {
        status: 'issued',
        resolution: { at: now(), by: 'code', code: 'issued', issue },
        'handling.claimedAt': FieldValue.delete(),
      });
    });

  return async (uid, reportId) => {
    const claimed = await claim(uid, reportId);
    if (claimed === undefined) return;
    const { claimedAt, candidate, report } = claimed;
    try {
      let issue: number | undefined;
      const earlier = candidate === undefined ? undefined : await github.getIssue(candidate);
      if (earlier !== undefined && earlier !== 'gone' && linkable(earlier, now(), windowMs)) issue = candidate;
      issue ??= await open(uid, report);
      if (issue === undefined) {
        log({ severity: 'WARNING', message: 'reportIssueCapped', uid, reportId });
        await release(uid, reportId, claimedAt);
        return;
      }
      await finish(uid, reportId, claimedAt, issue);
    } catch (error) {
      log({
        severity: 'ERROR',
        message: 'reportIssueFailed',
        uid,
        reportId,
        errorName: error instanceof Error && error.name !== '' ? error.name : 'Error',
      });
      await release(uid, reportId, claimedAt);
    }
  };
};
