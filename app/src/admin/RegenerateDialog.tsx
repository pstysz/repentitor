import type { AccountRow, RegenerateLessonsResult } from '@repentitor/core/platform/admin-actions';
import { type JSX, useEffect, useId, useRef, useState } from 'react';
import { useT } from '../i18n/LanguageProvider.tsx';
import { CheckIcon } from '../nav/icons.tsx';
import { Notice } from '../notices/Notice.tsx';
import { useToast } from '../notices/toast.tsx';
import * as form from '../views/form.css.ts';
import { AdminConfirmDialog } from './AdminConfirmDialog.tsx';
import { useAdminPort } from './AdminData.tsx';
import * as admin from './admin.css.ts';
import { useRun } from './ReportView.tsx';
import * as styles from './regenerate.css.ts';

type Props = {
  account: AccountRow;
  open: boolean;
  formatUsd: (value: number) => string;
  onClose: () => void;
  onDone: () => void;
};

type DryRun = { result: RegenerateLessonsResult; headroom: number | undefined };

function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className={styles.row}>
      <dt className={styles.rowLabel}>{label}</dt>
      <dd className={styles.rowValue}>{value}</dd>
    </div>
  );
}

export function RegenerateDialog({ account, open, formatUsd, onClose, onDone }: Props): JSX.Element {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const id = useId();
  const [dry, setDry] = useState<DryRun | undefined>(undefined);
  const { busy, failure, dismiss, run } = useRun(() => {
    setDry(undefined);
    onClose();
  });
  const none = dry !== undefined && dry.result.below === 0;
  const marking = dry !== undefined && !none;
  const count = dry?.result.marked ?? 0;
  const summary = useRef<HTMLDListElement>(null);

  useEffect(() => {
    if (marking) summary.current?.focus();
  }, [marking]);

  const dryRun = async (): Promise<void> => {
    if (port === undefined) throw new Error('not ready');
    const [result, limits] = await Promise.all([port.regenerateLessons({ uid: account.uid, dryRun: true }), port.limits().catch(() => undefined)]);
    const month = account.override?.monthCost ?? limits?.monthCost;
    setDry({ result, headroom: month === undefined ? undefined : month - account.monthCost });
  };

  const mark = async (): Promise<void> => {
    if (port === undefined) throw new Error('not ready');
    const { marked } = await port.regenerateLessons({ uid: account.uid, dryRun: false });
    toast(t('admin.accounts.regenerate.done', { count: marked }));
  };

  return (
    <AdminConfirmDialog
      open={open}
      title={t('admin.accounts.regenerate.title')}
      subjectLabel={t('admin.accounts.subject')}
      subject={account.email ?? account.uid}
      effects={t(marking ? 'admin.accounts.regenerate.effect.result' : 'admin.accounts.regenerate.effect')}
      verb={marking ? t('admin.accounts.regenerate.mark', { count }) : t('admin.accounts.regenerate.dryRun')}
      busyVerb={t(marking ? 'admin.accounts.regenerate.mark.busy' : 'admin.accounts.regenerate.dryRun.busy')}
      cancel={none ? t('admin.accounts.regenerate.close') : undefined}
      busy={busy}
      invalid={none ? `${id}-none` : undefined}
      failure={failure}
      onConfirm={() =>
        void (marking
          ? run(mark, () => {
              dismiss();
              onDone();
            })
          : run(dryRun, () => undefined))
      }
      onCancel={dismiss}
    >
      <div role="status" className={styles.result}>
        {none && (
          <p id={`${id}-none`} className={admin.outcome}>
            <CheckIcon />
            {t('admin.accounts.regenerate.none')}
          </p>
        )}
        {marking && (
          <>
            <dl ref={summary} tabIndex={-1} className={styles.summary}>
              <Row label={t('admin.accounts.regenerate.below')} value={String(dry.result.below)} />
              <Row label={t('admin.accounts.regenerate.marked')} value={String(dry.result.marked)} />
              <Row label={t('admin.accounts.regenerate.reservation')} value={formatUsd(dry.result.reservation)} />
            </dl>
            {dry.headroom === undefined && <p className={form.help}>{t('admin.accounts.limits.unloaded')}</p>}
            {dry.headroom !== undefined && dry.result.reservation > dry.headroom && (
              <Notice tone="warn" title={t('admin.accounts.regenerate.limit.title')}>
                {t('admin.accounts.regenerate.limit.text')}
              </Notice>
            )}
          </>
        )}
      </div>
    </AdminConfirmDialog>
  );
}
