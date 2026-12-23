import { type AccountRow, setLimitOverrideInput } from '@repentitor/core/platform/admin-actions';
import type { LimitOverride, Limits } from '@repentitor/core/store/platform-config';
import { type JSX, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useAuthUser } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { useOnline } from '../model/ModelCalls.tsx';
import { BanIcon } from '../nav/icons.tsx';
import { useToast } from '../notices/toast.tsx';
import { formatRunTime, type Source } from '../sync/source.ts';
import { destructive, secondary, textButton } from '../theme/button.css.ts';
import * as form from '../views/form.css.ts';
import { dataHeading } from '../views/profile.css.ts';
import { AccountReports } from './AccountReports.tsx';
import { AdminConfirmDialog } from './AdminConfirmDialog.tsx';
import { useAdminPort } from './AdminData.tsx';
import * as styles from './accounts.css.ts';
import * as admin from './admin.css.ts';
import { RegenerateDialog } from './RegenerateDialog.tsx';
import { OneLoadingLine, SectionLoading } from './ReportQueue.tsx';
import { useRun } from './ReportView.tsx';

const COST_DECIMALS = 4;

export const useUsd = (): Intl.NumberFormat =>
  new Intl.NumberFormat(useLanguage(), { minimumFractionDigits: COST_DECIMALS, maximumFractionDigits: COST_DECIMALS });

export type RowChange = (row: AccountRow) => AccountRow | undefined;

type Props = { account: AccountRow; onBack: () => void; onChanged: (change?: RowChange) => void };

function Fact({ label, value }: { label: string; value: ReactNode }): JSX.Element {
  return (
    <div>
      <dt className={admin.factLabel}>{label}</dt>
      <dd className={admin.factValue}>{value}</dd>
    </div>
  );
}

function Facts({ account }: { account: AccountRow }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const usd = useUsd();
  return (
    <dl className={admin.facts}>
      <Fact
        label={t('admin.accounts.col.status')}
        value={
          account.blocked ? (
            <span className={styles.blocked}>
              <BanIcon />
              {t('admin.accounts.state.blocked')}
            </span>
          ) : (
            t('admin.accounts.state.active')
          )
        }
      />
      <Fact label={t('admin.accounts.col.created')} value={formatRemovalDate(account.createdAt, timeZone, language)} />
      <Fact
        label={t('admin.accounts.col.lastSignIn')}
        value={account.lastSignInAt === undefined ? t('admin.accounts.noSignIn') : formatRunTime(account.lastSignInAt, language, timeZone)}
      />
      <Fact label={t('admin.accounts.col.cost')} value={usd.format(account.monthCost)} />
      <Fact label={t('admin.accounts.col.requests')} value={String(account.dayRequests)} />
    </dl>
  );
}

const LIMIT_KEYS = ['dailyRequests', 'monthCost', 'weekOneCost'] as const;

type Draft = Record<(typeof LIMIT_KEYS)[number], string>;

const draftOf = (override: LimitOverride | undefined): Draft => ({
  dailyRequests: String(override?.dailyRequests ?? ''),
  monthCost: String(override?.monthCost ?? ''),
  weekOneCost: String(override?.weekOneCost ?? ''),
});

function parseDraft(draft: Draft): ReturnType<typeof setLimitOverrideInput.shape.override.safeParse> {
  const filled = LIMIT_KEYS.filter((key) => draft[key].trim() !== '').map((key) => [
    key,
    Number(key === 'dailyRequests' ? draft[key] : draft[key].replace(',', '.')),
  ]);
  return setLimitOverrideInput.shape.override.safeParse(filled.length === 0 ? null : Object.fromEntries(filled));
}

function LimitFacts({ account, limits }: { account: AccountRow; limits: Limits }): JSX.Element {
  const t = useT();
  const usd = useUsd();
  const shown = (key: (typeof LIMIT_KEYS)[number]): string => {
    const format = (value: number): string => (key === 'dailyRequests' ? String(value) : usd.format(value));
    const override = account.override?.[key];
    return override === undefined
      ? format(limits[key])
      : t('admin.accounts.limits.overridden', { value: format(override), limit: format(limits[key]) });
  };
  return (
    <dl className={admin.facts}>
      {LIMIT_KEYS.map((key) => (
        <Fact key={key} label={t(`admin.accounts.limits.${key}`)} value={shown(key)} />
      ))}
    </dl>
  );
}

function LimitsSection({ account }: { account: AccountRow }): JSX.Element {
  const t = useT();
  const port = useAdminPort();
  const online = useOnline();
  const [limits, setLimits] = useState<Limits | undefined | null>(null);

  useEffect(() => {
    if (port === undefined || !online) return undefined;
    let live = true;
    setLimits((current) => (current === undefined ? null : current));
    port.limits().then(
      (found) => {
        if (live) setLimits(found);
      },
      () => {
        if (live) setLimits(undefined);
      },
    );
    return () => {
      live = false;
    };
  }, [port, online]);

  return (
    <section className={styles.sourcesSection}>
      <h3 className={dataHeading}>{t('admin.accounts.limits')}</h3>
      {limits === null && online && port !== undefined && <SectionLoading />}
      <div role="status" className={admin.statusSlot}>
        {limits === undefined && <p className={form.help}>{t('admin.accounts.limits.unloaded')}</p>}
      </div>
      {limits !== undefined && limits !== null && <LimitFacts account={account} limits={limits} />}
    </section>
  );
}

function LimitsDialog({
  account,
  open,
  onClose,
  onDone,
}: {
  account: AccountRow;
  open: boolean;
  onClose: () => void;
  onDone: (override: LimitOverride | null) => void;
}): JSX.Element {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const id = useId();
  const [draft, setDraft] = useState<Draft | undefined>(undefined);
  const fields = draft ?? draftOf(account.override);
  const parsed = parseDraft(fields);
  const { busy, failure, dismiss, run } = useRun(() => {
    setDraft(undefined);
    onClose();
  });
  return (
    <AdminConfirmDialog
      open={open}
      title={t('admin.accounts.limits.title')}
      subjectLabel={t('admin.accounts.subject')}
      subject={account.email ?? account.uid}
      effects={t('admin.accounts.limits.effect')}
      verb={t('admin.accounts.limits.save')}
      busyVerb={t('admin.accounts.limits.busy')}
      busy={busy}
      invalid={parsed.success ? undefined : `${id}-invalid`}
      failure={failure}
      onConfirm={() =>
        void run(
          async () => {
            if (port === undefined || !parsed.success) throw new Error('not ready');
            await port.setLimitOverride({ uid: account.uid, override: parsed.data });
          },
          () => {
            toast(t(parsed.data === null ? 'admin.accounts.limits.removed' : 'admin.accounts.limits.done'));
            dismiss();
            onDone(parsed.data ?? null);
          },
        )
      }
      onCancel={dismiss}
    >
      {LIMIT_KEYS.map((key) => (
        <div key={key} className={form.field}>
          <label className={form.label} htmlFor={`${id}-${key}`}>
            {t(`admin.accounts.limits.${key}`)}
          </label>
          <input
            id={`${id}-${key}`}
            className={form.input}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            aria-describedby={parsed.success ? undefined : `${id}-invalid`}
            value={fields[key]}
            onChange={(event) => setDraft({ ...fields, [key]: event.target.value })}
          />
        </div>
      ))}
      {!parsed.success && (
        <p id={`${id}-invalid`} className={form.help}>
          {t('admin.accounts.limits.invalid')}
        </p>
      )}
    </AdminConfirmDialog>
  );
}

function BlockDialog({
  account,
  blocking,
  open,
  onClose,
  onDone,
}: {
  account: AccountRow;
  blocking: boolean;
  open: boolean;
  onClose: () => void;
  onDone: (blocked: boolean) => void;
}): JSX.Element {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const { busy, failure, dismiss, run } = useRun(onClose);
  const key = blocking ? 'block' : 'unblock';
  return (
    <AdminConfirmDialog
      open={open}
      title={t(`admin.accounts.${key}.title`)}
      subjectLabel={t('admin.accounts.subject')}
      subject={account.email ?? account.uid}
      effects={t(`admin.accounts.${key}.effect`)}
      verb={t(`admin.accounts.${key}`)}
      busyVerb={t(`admin.accounts.${key}.busy`)}
      busy={busy}
      failure={failure}
      onConfirm={() =>
        void run(
          async () => {
            if (port === undefined) throw new Error('not ready');
            await (blocking ? port.blockAccount(account.uid) : port.unblockAccount(account.uid));
          },
          () => {
            toast(t(`admin.accounts.${key}.done`));
            dismiss();
            onDone(blocking);
          },
        )
      }
      onCancel={dismiss}
    />
  );
}

function DeleteDialog({
  account,
  open,
  onClose,
  onDone,
}: {
  account: AccountRow;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}): JSX.Element {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const { busy, failure, dismiss, run } = useRun(onClose);
  return (
    <AdminConfirmDialog
      open={open}
      title={t('admin.accounts.delete.title')}
      subjectLabel={t('admin.accounts.subject')}
      subject={account.email ?? account.uid}
      effects={t('admin.accounts.delete.effect')}
      verb={t('admin.accounts.delete')}
      busyVerb={t('admin.accounts.delete.busy')}
      keep={t('admin.accounts.delete.keep')}
      busy={busy}
      failure={failure}
      onConfirm={() =>
        void run(
          async () => {
            if (port === undefined) throw new Error('not ready');
            await port.deleteAccount(account.uid);
          },
          () => {
            toast(t('admin.accounts.delete.done'));
            dismiss();
            onDone();
          },
        )
      }
      onCancel={dismiss}
    />
  );
}

function SourceItem({
  account,
  source,
  disabled,
  onDone,
}: {
  account: AccountRow;
  source: Source;
  disabled: boolean;
  onDone: () => void;
}): JSX.Element {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const [open, setOpen] = useState(false);
  const { busy, failure, dismiss, run } = useRun(() => setOpen(false));
  const name = source.title ?? t('profile.docLink.untitled');
  const status = source.paused ? 'paused' : source.result;
  return (
    <li className={styles.source}>
      <h4 className={styles.sourceTitle}>{name}</h4>
      {status !== undefined && <p className={styles.sourceMeta}>{t(`sync.result.${status}`)}</p>}
      {source.lastRunAt !== undefined && (
        <p className={styles.sourceMeta}>{t('sync.lastRun', { time: formatRunTime(source.lastRunAt, language, timeZone) })}</p>
      )}
      {source.regenerationDropped !== undefined && (
        <p className={styles.sourceMeta}>{t('admin.accounts.regenerate.dropped', { count: source.regenerationDropped })}</p>
      )}
      <button type="button" className={destructive} disabled={disabled} onClick={() => setOpen(true)}>
        {t('admin.accounts.unlink')}
      </button>
      <AdminConfirmDialog
        open={open}
        title={t('admin.accounts.unlink.title')}
        subjectLabel={t('admin.accounts.sourceSubject')}
        subject={name}
        effects={t('admin.accounts.unlink.effect')}
        verb={t('admin.accounts.unlink')}
        busyVerb={t('admin.accounts.unlink.busy')}
        keep={t('admin.accounts.unlink.keep')}
        busy={busy}
        failure={failure}
        onConfirm={() =>
          void run(
            async () => {
              if (port === undefined) throw new Error('not ready');
              await port.unlinkSource({ uid: account.uid, sourceId: source.id });
            },
            () => {
              toast(t('admin.accounts.unlink.done'));
              dismiss();
              onDone();
            },
          )
        }
        onCancel={dismiss}
      />
    </li>
  );
}

function Sources({
  account,
  disabled,
  refresh,
  onDone,
}: {
  account: AccountRow;
  disabled: boolean;
  refresh: number;
  onDone: (sourceId: string) => void;
}): JSX.Element | null {
  const t = useT();
  const port = useAdminPort();
  const online = useOnline();
  const [sources, setSources] = useState<Source[] | 'failed' | null>(null);
  const [unlinked, setUnlinked] = useState<string[]>([]);
  const ids = [...new Set([...account.sourceIds, ...unlinked])].sort().join();

  // biome-ignore lint/correctness/useExhaustiveDependencies: the joined ids stand for the id list
  useEffect(() => {
    if (port === undefined || !online) return undefined;
    let live = true;
    setSources((current) => (current === 'failed' ? null : current));
    port.accountSources(account.uid, account.sourceIds).then(
      (found) => {
        if (live) setSources(found);
      },
      () => {
        if (live) setSources('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [port, online, account.uid, ids, refresh]);

  const shown = Array.isArray(sources) ? sources.filter((source) => !unlinked.includes(source.id)) : sources;
  return (
    <section className={styles.sourcesSection}>
      <h3 className={dataHeading}>{t('admin.accounts.sources')}</h3>
      {account.sourceIds.length === 0 && <p className={styles.sourceMeta}>{t('admin.accounts.noSources')}</p>}
      {shown === null && online && port !== undefined && account.sourceIds.length > 0 && <SectionLoading />}
      <div role="status" className={admin.statusSlot}>
        {sources === 'failed' && <p className={form.help}>{t('admin.accounts.sourcesFailed')}</p>}
      </div>
      {Array.isArray(shown) && shown.length > 0 && (
        <ul className={styles.sources}>
          {shown.map((source) => (
            <SourceItem
              key={source.id}
              account={account}
              source={source}
              disabled={disabled}
              onDone={() => {
                setUnlinked((current) => [...current, source.id]);
                onDone(source.id);
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function Account({ account, onBack, onChanged }: Props): JSX.Element {
  const t = useT();
  const online = useOnline();
  const port = useAdminPort();
  const own = account.uid === useAuthUser().uid;
  const heading = useRef<HTMLHeadingElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [regenerateOpen, setRegenerateOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [marks, setMarks] = useState(0);
  const usd = useUsd();
  const disabled = !online || port === undefined;
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <section className={admin.view}>
      <button type="button" className={textButton} onClick={onBack}>
        {t('admin.accounts.back')}
      </button>
      <h2 ref={heading} tabIndex={-1} className={form.heading}>
        {account.email ?? account.uid}
      </h2>
      <Facts account={account} />
      <LimitsSection account={account} />
      <div className={styles.actions}>
        <button type="button" className={secondary} disabled={disabled} onClick={() => setConfirm(true)}>
          {t(account.blocked ? 'admin.accounts.unblock' : 'admin.accounts.block')}
        </button>
        <button type="button" className={secondary} disabled={disabled} onClick={() => setLimitsOpen(true)}>
          {t('admin.accounts.limits.change')}
        </button>
        <button type="button" className={secondary} disabled={disabled} onClick={() => setRegenerateOpen(true)}>
          {t('admin.accounts.regenerate')}
        </button>
        {!own && (
          <button type="button" className={destructive} disabled={disabled} onClick={() => setDeleteOpen(true)}>
            {t('admin.accounts.delete')}
          </button>
        )}
      </div>
      <Sources
        account={account}
        disabled={disabled}
        refresh={marks}
        onDone={(sourceId) => onChanged((row) => ({ ...row, sourceIds: row.sourceIds.filter((id) => id !== sourceId) }))}
      />
      <section className={styles.sourcesSection}>
        <h3 className={dataHeading}>{t('admin.accounts.reports')}</h3>
        <AccountReports uid={account.uid} />
      </section>
      <BlockDialog
        account={account}
        blocking={!account.blocked}
        open={confirm}
        onClose={() => setConfirm(false)}
        onDone={(blocked) => onChanged((row) => ({ ...row, blocked }))}
      />
      <LimitsDialog
        account={account}
        open={limitsOpen}
        onClose={() => setLimitsOpen(false)}
        onDone={(override) => onChanged(({ override: _replaced, ...row }) => (override === null ? row : { ...row, override }))}
      />
      {!own && (
        <DeleteDialog
          account={account}
          open={deleteOpen}
          onClose={() => setDeleteOpen(false)}
          onDone={() => {
            onChanged(() => undefined);
            onBack();
          }}
        />
      )}
      <RegenerateDialog
        account={account}
        open={regenerateOpen}
        formatUsd={usd.format}
        onClose={() => setRegenerateOpen(false)}
        onDone={() => {
          setMarks((current) => current + 1);
          onChanged();
        }}
      />
    </section>
  );
}

export function AccountView(props: Props): JSX.Element {
  return (
    <OneLoadingLine>
      <Account {...props} />
    </OneLoadingLine>
  );
}
