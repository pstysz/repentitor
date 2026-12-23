import { parseKey } from '@repentitor/core/entry/key';
import { newIssueUrl } from '@repentitor/core/report/issue';
import { REPORT_REASONS, REPORT_TEXT_MAX } from '@repentitor/core/store/report';
import { type JSX, type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { CheckIcon, NewTabIcon } from '../nav/icons.tsx';
import { useToast } from '../notices/toast.tsx';
import { nativeLanguageName } from '../profile/languages.ts';
import { destructive, primary, secondary, spinner, textButton } from '../theme/button.css.ts';
import { ignoreHeldEnter, pressProps, useFocusFallback } from '../theme/press.ts';
import { hidden } from '../training/session.css.ts';
import * as form from '../views/form.css.ts';
import { AdminConfirmDialog, codeOf } from './AdminConfirmDialog.tsx';
import { useAdminPort } from './AdminData.tsx';
import * as styles from './admin.css.ts';
import { offlineLineId } from './pages.tsx';
import type { AdminReport } from './port.ts';

type Props = { report: AdminReport; onBack: () => void; onDone: () => void };

type Text = { title: string; body: string };

type IssueText = Text | 'failed' | 'retrying' | null;

const ISSUE_NUMBER = /^[1-9]\d*$/;

const issueNumber = (value: string): number | null => (ISSUE_NUMBER.test(value.trim()) && Number.isSafeInteger(Number(value)) ? Number(value) : null);

function useTarget(key: string): string {
  const t = useT();
  const entry = parseKey(key);
  return entry.kind === 'own' ? t('admin.reports.own') : t('admin.reports.target', { lesson: entry.lessonId, entry: entry.id });
}

function Fact({ label, value, lang }: { label: string; value: string; lang?: string | undefined }): JSX.Element {
  return (
    <div>
      <dt className={styles.factLabel}>{label}</dt>
      <dd className={styles.factValue} lang={lang} dir="auto">
        {value}
      </dd>
    </div>
  );
}

function Facts({ report }: { report: AdminReport }): JSX.Element {
  const t = useT();
  const reason = REPORT_REASONS.find((each) => each === report.reason) ?? 'other';
  const verdict = report.verdict === null || report.verdict === 'empty' ? null : report.verdict;
  return (
    <dl className={styles.facts}>
      <Fact label={t('admin.reports.fact.reason')} value={t(`report.reason.${reason}`)} />
      {report.comment !== '' && <Fact label={t('admin.reports.fact.comment')} value={report.comment} lang={report.nativeLanguage} />}
      {report.userAnswer !== null && <Fact label={t('admin.reports.fact.answer')} value={report.userAnswer} lang="en" />}
      {verdict !== null && <Fact label={t('admin.reports.fact.verdict')} value={t(`session.verdict.${verdict}`)} />}
      {report.diagnosis !== undefined && <Fact label={t('admin.reports.fact.diagnosis')} value={report.diagnosis} lang="en" />}
      {report.status === 'needs-code' && report.resolution?.note !== undefined && (
        <Fact label={t('admin.reports.fact.note')} value={report.resolution.note} lang={report.nativeLanguage} />
      )}
    </dl>
  );
}

function Outcome({ report }: { report: AdminReport }): JSX.Element {
  const t = useT();
  const { resolution } = report;
  return (
    <div className={styles.reject}>
      <p className={styles.outcome}>
        {resolution?.issue !== undefined ? (
          <>
            <CheckIcon />
            {t('admin.reports.recorded', { number: resolution.issue })}
          </>
        ) : report.status === 'rejected' ? (
          t('admin.reports.rejected')
        ) : (
          t('admin.reports.notWaiting')
        )}
      </p>
      {resolution?.note !== undefined && (
        <p className={styles.stepText} lang={report.nativeLanguage} dir="auto">
          {resolution.note}
        </p>
      )}
      <p className={form.help}>{t('admin.reports.actionsOff')}</p>
    </div>
  );
}

type TextStatusProps = { ref: RefObject<HTMLButtonElement | null>; text: IssueText; failedId: string; onRetry: () => void };

function TextStatus({ ref, text, failedId, onRetry }: TextStatusProps): JSX.Element {
  const t = useT();
  const online = useOnline();
  const failed = text === 'failed';
  const retrying = text === 'retrying';
  const busy = online && retrying;
  return (
    <>
      <div role="status" className={styles.statusSlot}>
        {failed && (
          <p id={failedId} className={form.help}>
            {t('admin.reports.textFailed')}
          </p>
        )}
        {busy && <p className={form.help}>{t('admin.reports.textLoading')}</p>}
      </div>
      {(failed || retrying) && (
        <button
          ref={ref}
          type="button"
          className={`${textButton} ${styles.create}`}
          {...pressProps(!online || retrying, onRetry)}
          aria-busy={busy || undefined}
          aria-describedby={online ? (failed ? failedId : undefined) : offlineLineId}
        >
          {busy && <span className={spinner} aria-hidden="true" />}
          {t('admin.health.retry')}
        </button>
      )}
    </>
  );
}

function CreateStep({ report }: { report: AdminReport }): JSX.Element {
  const t = useT();
  const online = useOnline();
  const port = useAdminPort();
  const id = useId();
  const [text, setText] = useState<IssueText>(null);
  const [opened, setOpened] = useState(false);
  const retry = useRef<HTMLButtonElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const focusLink = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const fallbackRef = useFocusFallback(title);
  const left = useRef<HTMLAnchorElement | null>(null);
  const linkRef = useCallback(
    (node: HTMLAnchorElement) => {
      link.current = node;
      if (left.current === node) node.focus();
      const release = fallbackRef(node);
      return () => {
        left.current = document.activeElement === node ? node : null;
        if (typeof release === 'function') release();
        link.current = null;
      };
    },
    [fallbackRef],
  );
  const pending = text === null || text === 'retrying';

  useEffect(() => {
    if (!online || port === undefined || !pending) return undefined;
    let live = true;
    port.issueText(report).then(
      (found) => {
        if (!live) return;
        focusLink.current = retry.current !== null && document.activeElement === retry.current;
        setText(found);
      },
      () => {
        if (live) setText('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [online, port, report, pending]);

  useEffect(() => {
    if (typeof text === 'object' && focusLink.current) link.current?.focus();
  }, [text]);

  const loading = online && port !== undefined && pending;

  return (
    <li className={styles.step}>
      <span className={opened ? styles.stepMark.done : styles.stepMark.todo} aria-hidden="true">
        {opened ? <CheckIcon /> : 1}
      </span>
      <div className={styles.stepBody}>
        <h3 ref={title} tabIndex={-1} className={styles.stepTitle}>
          {t('admin.reports.step.create')}
        </h3>
        <p className={styles.stepText}>{t('admin.reports.step.createText')}</p>
        {online && typeof text === 'object' && text !== null ? (
          <a
            ref={linkRef}
            className={`${secondary} ${styles.create}`}
            href={newIssueUrl(text)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpened(true)}
            onKeyDown={ignoreHeldEnter}
          >
            {t('admin.reports.create')}
            <NewTabIcon /> <span className={hidden}>{t('legal.newTab')}</span>
          </a>
        ) : (
          <button
            type="button"
            className={`${secondary} ${styles.create}`}
            disabled
            aria-busy={loading || undefined}
            aria-describedby={text === 'failed' ? `${id}-failed` : undefined}
          >
            {loading && <span className={spinner} aria-hidden="true" />}
            {t('admin.reports.create')}
            <NewTabIcon />
          </button>
        )}
        <TextStatus ref={retry} text={text} failedId={`${id}-failed`} onRetry={() => setText('retrying')} />
      </div>
    </li>
  );
}

function RecordStep({
  issue,
  onChange,
  disabled,
  onRecord,
}: {
  issue: string;
  onChange: (value: string) => void;
  disabled: boolean;
  onRecord: () => void;
}): JSX.Element {
  const t = useT();
  const id = useId();
  const number = issueNumber(issue);
  return (
    <li className={styles.step}>
      <span className={styles.stepMark.todo} aria-hidden="true">
        2
      </span>
      <div className={styles.stepBody}>
        <h3 className={styles.stepTitle}>{t('admin.reports.step.record')}</h3>
        <div className={form.field}>
          <label className={form.label} htmlFor={`${id}-issue`}>
            {t('admin.reports.number')}
          </label>
          <div className={styles.numberBox}>
            <span className={styles.hash} aria-hidden="true">
              #
            </span>
            <input
              id={`${id}-issue`}
              className={`${form.input} ${styles.numberInput}`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              aria-describedby={`${id}-help`}
              value={issue}
              onChange={(event) => onChange(event.target.value)}
            />
          </div>
          <p id={`${id}-help`} className={form.help}>
            {t('admin.reports.numberHelp')}
          </p>
        </div>
        <button
          type="button"
          className={primary}
          disabled={disabled || number === null}
          aria-describedby={number === null ? `${id}-why` : undefined}
          onClick={onRecord}
        >
          {t('admin.reports.record')}
        </button>
        {number === null && (
          <p id={`${id}-why`} className={form.help}>
            {t('admin.reports.numberWhy')}
          </p>
        )}
      </div>
    </li>
  );
}

type DialogProps = { report: AdminReport; open: boolean; onClose: () => void; onDone: () => void };

export function useRun(onClose: () => void): {
  busy: boolean;
  failure: string | undefined;
  dismiss: () => void;
  run: (action: () => Promise<void>, done: () => void) => Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const dismiss = (): void => {
    setFailure(undefined);
    onClose();
  };
  async function run(action: () => Promise<void>, done: () => void): Promise<void> {
    setBusy(true);
    setFailure(undefined);
    try {
      await action();
    } catch (error) {
      setFailure(codeOf(error));
      setBusy(false);
      return;
    }
    setBusy(false);
    done();
  }
  return { busy, failure, dismiss, run };
}

function RecordDialog({ report, open, issue, onClose, onDone }: DialogProps & { issue: string }): JSX.Element {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const target = useTarget(report.key);
  const shown = issue.trim();
  const number = issueNumber(issue);
  const { busy, failure, dismiss, run } = useRun(onClose);
  return (
    <AdminConfirmDialog
      open={open}
      title={t('admin.reports.record.title', { number: shown })}
      subjectLabel={t('admin.confirm.subject')}
      subject={target}
      detail={t('admin.reports.issue', { number: shown })}
      effects={t('admin.reports.record.effect')}
      verb={t('admin.reports.record')}
      busyVerb={t('admin.reports.record.busy')}
      busy={busy}
      failure={failure}
      onConfirm={() =>
        void run(
          async () => {
            if (port === undefined || number === null) throw new Error('not ready');
            await port.recordIssue({ uid: report.uid, reportId: report.id, issue: number });
          },
          () => {
            toast(t('admin.reports.recorded', { number: shown }));
            dismiss();
            onDone();
          },
        )
      }
      onCancel={dismiss}
    />
  );
}

function RejectDialog({ report, open, onClose, onDone }: DialogProps): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const toast = useToast();
  const port = useAdminPort();
  const target = useTarget(report.key);
  const id = useId();
  const [note, setNote] = useState('');
  const trimmed = note.trim();
  const { busy, failure, dismiss, run } = useRun(() => {
    setNote('');
    onClose();
  });
  return (
    <AdminConfirmDialog
      open={open}
      title={t('admin.reports.reject.title')}
      subjectLabel={t('admin.confirm.subject')}
      subject={target}
      effects={t('admin.reports.reject.effect')}
      verb={t('admin.reports.reject')}
      busyVerb={t('admin.reports.reject.busy')}
      keep={t('admin.reports.reject.keep')}
      busy={busy}
      failure={failure}
      onConfirm={() =>
        void run(
          async () => {
            if (port === undefined) throw new Error('not ready');
            await port.rejectReport({ uid: report.uid, reportId: report.id, ...(trimmed === '' ? {} : { note: trimmed }) });
          },
          () => {
            toast(t('admin.reports.rejected'));
            dismiss();
            onDone();
          },
        )
      }
      onCancel={dismiss}
    >
      <label className={form.label} htmlFor={`${id}-note`}>
        {report.nativeLanguage === undefined
          ? t('admin.reports.note')
          : t('admin.reports.note.in', { language: nativeLanguageName(language, report.nativeLanguage) })}
      </label>
      <textarea
        id={`${id}-note`}
        className={`${form.input} ${styles.noteInput}`}
        lang={report.nativeLanguage}
        dir="auto"
        maxLength={REPORT_TEXT_MAX.comment}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
    </AdminConfirmDialog>
  );
}

function Steps({ report, onDone }: { report: AdminReport; onDone: () => void }): JSX.Element {
  const t = useT();
  const online = useOnline();
  const port = useAdminPort();
  const [issue, setIssue] = useState('');
  const [confirm, setConfirm] = useState<'record' | 'reject' | null>(null);
  const disabled = !online || port === undefined;
  const close = (): void => setConfirm(null);
  return (
    <>
      <ol className={styles.steps}>
        <CreateStep report={report} />
        <RecordStep issue={issue} onChange={setIssue} disabled={disabled} onRecord={() => setConfirm('record')} />
      </ol>
      <div className={styles.reject}>
        <button type="button" className={`${destructive} ${styles.create}`} disabled={disabled} onClick={() => setConfirm('reject')}>
          {t('admin.reports.reject')}
        </button>
        <p className={form.help}>{t('admin.reports.rejectHelp')}</p>
      </div>
      <RecordDialog report={report} open={confirm === 'record'} issue={issue} onClose={close} onDone={onDone} />
      <RejectDialog report={report} open={confirm === 'reject'} onClose={close} onDone={onDone} />
    </>
  );
}

export function ReportView({ report, onBack, onDone }: Props): JSX.Element {
  const t = useT();
  const target = useTarget(report.key);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <section className={styles.view}>
      <button type="button" className={textButton} onClick={onBack}>
        {t('admin.reports.back')}
      </button>
      <h2 ref={heading} tabIndex={-1} className={form.heading}>
        {target}
      </h2>
      <Facts report={report} />
      {report.status === 'needs-code' ? <Steps report={report} onDone={onDone} /> : <Outcome report={report} />}
    </section>
  );
}
