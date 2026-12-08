import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { parseKey } from '@repentitor/core/entry/key';
import { REPORT_ID } from '@repentitor/core/store/ids';
import { learnerPath, lessonPath } from '@repentitor/core/store/paths';
import { REPORT_REASONS, type Report } from '@repentitor/core/store/report';
import { initializeApp } from 'firebase-admin/app';
import { type DocumentData, type Firestore, getFirestore, Timestamp } from 'firebase-admin/firestore';

const USAGE =
  'usage: node tools/reports.ts list --project <id> | approve <uid> <reportId> [--issue <n>] --project <id> | reject <uid> <reportId> [--note <text>] --project <id>';
const ITEM_KINDS = ['vocab', 'correction'];
const EXERCISE_TYPES = ['gap', 'fix', 'choice', 'translate'];
const ISSUE_URL = /\/issues\/([1-9]\d*)$/;

interface Deps {
  db(projectId: string): Firestore;
  gh(args: string[]): Promise<string>;
  log(line: string): void;
  now(): number;
}

type Command =
  | { name: 'list'; project: string }
  | { name: 'approve'; project: string; uid: string; reportId: string; issue: number | undefined }
  | { name: 'reject'; project: string; uid: string; reportId: string; note: string | undefined };

class Refused extends Error {}

const reasonOf = (reason: string): string => ((REPORT_REASONS as readonly string[]).includes(reason) ? reason : 'other');

const entryKind = (lesson: DocumentData | undefined, entry: { kind: 'item' | 'exercise'; id: string }): string | undefined => {
  if (lesson === undefined || lesson.deletedAt !== undefined) return undefined;
  const list: unknown = entry.kind === 'item' ? lesson.items : lesson.exercises;
  if (!Array.isArray(list)) return undefined;
  const found = list.find((candidate) => candidate?.id === entry.id);
  const value: unknown = entry.kind === 'item' ? found?.kind : found?.type;
  const allowed = entry.kind === 'item' ? ITEM_KINDS : EXERCISE_TYPES;
  return typeof value === 'string' && allowed.includes(value) ? value : undefined;
};

export function issueText(report: Report, lesson: DocumentData | undefined): { title: string; body: string } {
  const reason = reasonOf(report.reason);
  const entry = parseKey(report.key);
  let title: string;
  let step: string;
  if (entry.kind === 'own') {
    title = `Report on an own word: ${reason}`;
    step = '1. Open an own word.';
  } else {
    const kind = entryKind(lesson, entry);
    const label = entry.kind === 'item' ? 'Item kind' : 'Exercise type';
    title = `Report on ${entry.lessonId} ${entry.id}: ${reason}`;
    step = `1. Open ${entry.kind} \`${entry.id}\` of lesson \`${entry.lessonId}\`.${kind === undefined ? '' : ` ${label}: \`${kind}\`.`}`;
  }
  const body = [
    '## Steps to reproduce',
    step,
    '',
    '## Expected behaviour',
    'The entry works as the lesson intends.',
    '',
    '## Actual behaviour',
    `A learner reported it with reason \`${reason}\`. The report is in the admin queue for a code fix.`,
    '',
    '## Acceptance criteria',
    '- [ ] The steps above no longer reproduce the bug.',
    '- [ ] A test covers the fixed behaviour.',
    '',
  ].join('\n');
  return { title, body };
}

function parseFlags(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      strict: true,
      options: { project: { type: 'string' }, note: { type: 'string' }, issue: { type: 'string' } },
    });
  } catch {
    return undefined;
  }
}

function targetOf([uid, reportId, ...rest]: string[]): { uid: string; reportId: string } | undefined {
  if (uid === undefined || reportId === undefined || rest.length > 0 || !REPORT_ID.test(reportId)) return undefined;
  try {
    learnerPath(uid);
    return { uid, reportId };
  } catch {
    return undefined;
  }
}

function parse(argv: string[]): Command | undefined {
  const parsed = parseFlags(argv);
  if (parsed === undefined) return undefined;
  const [name, ...args] = parsed.positionals;
  const { project, note, issue } = parsed.values;
  if (typeof project !== 'string' || project === '') return undefined;
  if (name === 'list') return args.length === 0 && note === undefined && issue === undefined ? { name, project } : undefined;
  const target = targetOf(args);
  if (target === undefined) return undefined;
  if (name === 'reject') return issue === undefined && note !== '' ? { name, project, ...target, note } : undefined;
  if (name !== 'approve' || note !== undefined) return undefined;
  const number = issueOf(issue);
  return number === null ? undefined : { name, project, ...target, issue: number };
}

function issueOf(value: string | undefined): number | undefined | null {
  if (value === undefined) return undefined;
  return /^[1-9]\d*$/.test(value) ? Number(value) : null;
}

const reportRef = (db: Firestore, uid: string, reportId: string) => db.doc(`${learnerPath(uid)}/reports/${reportId}`);

const queued = (data: DocumentData | undefined): Report => {
  const status: unknown = data?.status;
  if (status !== 'needs-code') throw new Refused(`refused: the report is ${typeof status === 'string' ? status : 'absent'}, not needs-code`);
  return data as Report;
};

const resolve = async (db: Firestore, uid: string, reportId: string, status: 'issued' | 'rejected', resolution: Report['resolution']) => {
  const ref = reportRef(db, uid, reportId);
  await db.runTransaction(async (tx) => {
    queued((await tx.get(ref)).data());
    tx.update(ref, { status, resolution });
  });
};

const printable = (data: DocumentData): string =>
  JSON.stringify(
    data,
    function (this: Record<string, unknown>, key, value) {
      const raw = this[key];
      return raw instanceof Timestamp ? raw.toDate().toISOString() : value;
    },
    2,
  );

async function list(db: Firestore, log: Deps['log']): Promise<number> {
  const mirrors = await db.collection('platform/admin/reports').where('status', '==', 'needs-code').get();
  if (mirrors.empty) log('no needs-code reports');
  for (const mirror of mirrors.docs) log(printable({ id: mirror.id, ...mirror.data() }));
  return 0;
}

async function approve(db: Firestore, command: Extract<Command, { name: 'approve' }>, deps: Deps): Promise<number> {
  const { uid, reportId } = command;
  const report = queued((await reportRef(db, uid, reportId).get()).data());
  let issue = command.issue;
  let url: string | undefined;
  if (issue === undefined) {
    const entry = parseKey(report.key);
    const lesson = entry.kind === 'own' ? undefined : (await db.doc(lessonPath(uid, entry.lessonId)).get()).data();
    const { title, body } = issueText(report, lesson);
    url = (await deps.gh(['issue', 'create', '--title', title, '--body', body, '--label', 'bug'])).trim();
    const number = ISSUE_URL.exec(url)?.[1];
    if (number === undefined) {
      deps.log(`gh printed no issue URL: ${url}`);
      return 3;
    }
    issue = Number(number);
  }
  try {
    await resolve(db, uid, reportId, 'issued', { at: deps.now(), by: 'admin', code: 'issued', issue });
  } catch (error) {
    if (url !== undefined) deps.log(`issue created: ${url}`);
    if (error instanceof Refused) {
      deps.log(error.message);
      return 3;
    }
    deps.log('the report write failed');
    deps.log(`record the issue with: node tools/reports.ts approve ${uid} ${reportId} --issue ${issue} --project ${command.project}`);
    return 3;
  }
  deps.log(`issued: ${url ?? `#${issue}`}`);
  return 0;
}

async function reject(db: Firestore, command: Extract<Command, { name: 'reject' }>, deps: Deps): Promise<number> {
  const { uid, reportId, note } = command;
  await resolve(db, uid, reportId, 'rejected', { at: deps.now(), by: 'admin', code: 'rejected', ...(note === undefined ? {} : { note }) });
  deps.log('rejected');
  return 0;
}

export async function main(argv: string[], deps: Deps): Promise<number> {
  const command = parse(argv);
  if (command === undefined) {
    deps.log(USAGE);
    return 2;
  }
  const db = deps.db(command.project);
  try {
    if (command.name === 'list') return await list(db, deps.log);
    if (command.name === 'approve') return await approve(db, command, deps);
    return await reject(db, command, deps);
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    deps.log(error.message);
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = promisify(execFile);
  process.exitCode = await main(process.argv.slice(2), {
    db: (projectId) => getFirestore(initializeApp({ projectId })),
    gh: async (args) => (await run('gh', args)).stdout,
    log: console.log,
    now: Date.now,
  });
}
