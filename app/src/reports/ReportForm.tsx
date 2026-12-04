import { Dialog } from '@base-ui/react/dialog';
import { OPEN_REPORT_CAP, REPORT_REASONS, REPORT_TEXT_MAX, type ReportReason } from '@repentitor/core/store/report';
import { type JSX, useId, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useLearnerData, useTraining } from '../learner/LearnerData.tsx';
import type { ReportFields } from '../learner/writes.ts';
import { ClipIcon } from '../nav/icons.tsx';
import { Notice } from '../notices/Notice.tsx';
import { useToast } from '../notices/toast.tsx';
import { useProfile } from '../profile/ProfileGate.tsx';
import * as styles from './report-form.css.ts';
import { targetOf } from './target.ts';

export type ReportAnswer = { userAnswer: string; verdict: NonNullable<ReportFields['verdict']> };

type Props = {
  open: boolean;
  entryKey: string;
  answer: ReportAnswer | null;
  line: 'items' | 'grammar';
  onClose: () => void;
};

export function ReportForm({ open, entryKey, answer, line, onClose }: Props): JSX.Element {
  const t = useT();
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Viewport className={styles.viewport}>
          <Dialog.Popup className={styles.popup} data-line={line}>
            <Dialog.Title className={styles.title}>{t('report.title')}</Dialog.Title>
            <ReportBody entryKey={entryKey} answer={answer} onClose={onClose} />
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ReportBody({ entryKey, answer, onClose }: Omit<Props, 'open' | 'line'>): JSX.Element {
  const t = useT();
  const toast = useToast();
  const trainer = useTraining();
  const learner = useLearnerData();
  const { openReports, reportSeq } = useProfile().data;
  const id = useId();
  const [reason, setReason] = useState<ReportReason>(answer?.verdict === 'wrong' ? 'accept' : 'nonsense');
  const [comment, setComment] = useState('');
  const capped = openReports >= OPEN_REPORT_CAP;
  const target = learner.status === 'loading' ? null : targetOf(entryKey, learner.data);
  const missing = learner.status !== 'loading' && target === null;
  const submit = (): void => {
    if (trainer === null || target === null) return;
    const fields: ReportFields = {
      ...target,
      key: entryKey,
      reason,
      comment: comment.trim(),
      userAnswer: answer?.userAnswer ?? null,
      verdict: answer?.verdict ?? null,
    };
    trainer.report(fields, { openReports, reportSeq }).catch(() => toast(t('report.failed')));
    onClose();
  };
  return (
    <>
      {capped ? (
        <div id={`${id}-cap`}>
          <Notice tone="warn" title={t('report.cap.title', { cap: OPEN_REPORT_CAP })}>
            {t('report.cap.text')}
          </Notice>
        </div>
      ) : (
        <>
          <fieldset className={styles.group}>
            <legend className={styles.legend}>{t('report.reasons')}</legend>
            {REPORT_REASONS.map((each) => (
              <label key={each} className={styles.reason}>
                <input type="radio" name={`${id}-reason`} className={styles.radio} checked={reason === each} onChange={() => setReason(each)} />
                {t(`report.reason.${each}`)}
              </label>
            ))}
          </fieldset>
          <div className={styles.field}>
            <label className={styles.commentLabel} htmlFor={`${id}-comment`}>
              {t('report.comment')}
            </label>
            <textarea
              id={`${id}-comment`}
              className={styles.comment}
              maxLength={REPORT_TEXT_MAX.comment}
              placeholder={t('report.comment.placeholder')}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
            />
          </div>
          {answer !== null && (
            <p className={styles.snapshot}>
              <span className={styles.snapshotIcon}>
                <ClipIcon />
              </span>
              {t('report.snapshot')}
            </p>
          )}
        </>
      )}
      {!capped && missing && (
        <div id={`${id}-missing`}>
          <Notice tone="info" title={t('report.missing')} />
        </div>
      )}
      <button
        type="button"
        className={styles.send}
        disabled={capped || trainer === null || target === null}
        aria-describedby={capped ? `${id}-cap` : missing ? `${id}-missing` : undefined}
        onClick={submit}
      >
        {t('report.send')}
      </button>
      <button type="button" className={styles.cancel} onClick={onClose}>
        {t('report.cancel')}
      </button>
    </>
  );
}
