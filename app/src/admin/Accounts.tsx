import type { AccountRow } from '@repentitor/core/platform/admin-actions';
import { type JSX, type RefObject, useEffect, useRef, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { formatRemovalDate } from '../lessons/lessons.ts';
import { useOnline } from '../model/ModelCalls.tsx';
import { BanIcon, ChevronIcon, OfflineIcon } from '../nav/icons.tsx';
import { formatRunTime } from '../sync/source.ts';
import { hidden } from '../training/session.css.ts';
import * as form from '../views/form.css.ts';
import * as library from '../views/library.css.ts';
import * as reports from '../views/reports.css.ts';
import { AccountView, type RowChange, useUsd } from './AccountView.tsx';
import { useAdminPort } from './AdminData.tsx';
import * as styles from './accounts.css.ts';
import * as admin from './admin.css.ts';

const COLUMNS = ['account', 'status', 'created', 'lastSignIn', 'cost', 'requests'] as const;

function useAccountRows(): {
  rows: AccountRow[] | null;
  failed: boolean;
  reading: boolean;
  reload: (uid: string, change?: RowChange) => void;
} {
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<AccountRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(true);
  const [version, setVersion] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version reads the list again
  useEffect(() => {
    if (port === undefined || !online) return undefined;
    let live = true;
    setFailed(false);
    setReading(true);
    port.listAccounts().then(
      (rows) => {
        if (!live) return;
        setLoaded(rows);
        setReading(false);
      },
      () => {
        if (!live) return;
        setFailed(true);
        setReading(false);
      },
    );
    return () => {
      live = false;
    };
  }, [port, online, version]);

  function reload(uid: string, change?: RowChange): void {
    if (change !== undefined) {
      setLoaded((current) => current?.flatMap((row) => (row.uid === uid ? (change(row) ?? []) : [row])) ?? null);
    }
    setReading(true);
    setVersion((current) => current + 1);
  }

  return { rows: loaded, failed: port === undefined || failed, reading, reload };
}

function Item({
  account,
  onSelect,
  focusRef,
}: {
  account: AccountRow;
  onSelect: (uid: string) => void;
  focusRef: RefObject<HTMLButtonElement | null> | undefined;
}): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const usd = useUsd();
  const created = formatRemovalDate(account.createdAt, timeZone, language);
  const lastSignIn = account.lastSignInAt === undefined ? t('admin.accounts.noSignIn') : formatRunTime(account.lastSignInAt, language, timeZone);
  const cost = usd.format(account.monthCost);
  return (
    <li className={admin.item}>
      <button type="button" ref={focusRef} className={styles.button} onClick={() => onSelect(account.uid)}>
        <span className={admin.itemText}>
          <span className={`${library.title} ${admin.column.target}`}>{account.email ?? account.uid}</span>
          {account.blocked && (
            <span className={`${reports.chips} ${admin.column.status}`}>
              <span className={styles.blocked}>
                <BanIcon />
                {t('admin.accounts.state.blocked')}
              </span>
            </span>
          )}
          <span className={admin.phoneDate}>{t('admin.accounts.created', { date: created })}</span>
          <span className={styles.created}>
            <span className={hidden}>{t('admin.accounts.col.created')} </span>
            {created}
          </span>
          <span className={admin.phoneDate}>
            {account.lastSignInAt === undefined ? lastSignIn : t('admin.accounts.lastSignIn', { time: lastSignIn })}
          </span>
          <span className={styles.lastSignIn}>
            <span className={hidden}>{t('admin.accounts.col.lastSignIn')} </span>
            {lastSignIn}
          </span>
          <span className={admin.phoneDate}>{t('admin.accounts.cost', { cost })}</span>
          <span className={styles.cost}>
            <span className={hidden}>{t('admin.accounts.col.cost')} </span>
            {cost}
          </span>
          <span className={admin.phoneDate}>{t('admin.accounts.requests', { count: account.dayRequests })}</span>
          <span className={styles.requests}>
            <span className={hidden}>{t('admin.accounts.col.requests')} </span>
            {account.dayRequests}
          </span>
        </span>
        <span className={`${library.chevron} ${styles.chevron}`}>
          <ChevronIcon />
        </span>
      </button>
    </li>
  );
}

export function Accounts(): JSX.Element {
  const t = useT();
  const online = useOnline();
  const { rows, failed, reading, reload } = useAccountRows();
  const [selected, setSelected] = useState<string | null>(null);
  const [returned, setReturned] = useState<string | null>(null);
  const returnTarget = useRef<HTMLButtonElement>(null);
  const emptyLine = useRef<HTMLParagraphElement>(null);
  const failureLine = useRef<HTMLParagraphElement>(null);
  const restingFocus = useRef<Element | null>(null);
  const chosen = useRef<string | null>(null);
  const deleted = returned !== null && !rows?.some((each) => each.uid === returned);
  const list = failed || rows === null ? undefined : rows;
  const account = rows?.find((each) => each.uid === selected);
  const focused = deleted ? (list?.find((each) => each.uid === chosen.current) ?? list?.[0])?.uid : returned;

  useEffect(() => {
    if (selected === null || rows === null || account !== undefined) return;
    restingFocus.current = document.body;
    chosen.current = null;
    setReturned(selected);
    setSelected(null);
  }, [selected, rows, account]);

  useEffect(() => {
    if (returned === null) return undefined;
    queueMicrotask(() => {
      if (restingFocus.current !== null && document.activeElement !== document.body && document.activeElement !== restingFocus.current) {
        setReturned(null);
        return;
      }
      const line = emptyLine.current ?? failureLine.current;
      if (line !== null) line.tabIndex = -1;
      const target = returnTarget.current ?? line;
      target?.focus();
      restingFocus.current = target;
      if (!deleted || (!reading && !failed)) setReturned(null);
    });
    return undefined;
  }, [returned, deleted, reading, failed]);

  useEffect(() => {
    if (deleted && focused) chosen.current = focused;
  }, [deleted, focused]);

  return (
    <>
      <div role="status">
        {failed && (
          <p className={form.status} ref={failureLine}>
            <span className={form.statusIcon}>
              <OfflineIcon />
            </span>
            {t('admin.accounts.failed')}
          </p>
        )}
        {list?.length === 0 && (
          <p className={library.empty} ref={emptyLine}>
            {t('admin.accounts.empty')}
          </p>
        )}
      </div>
      {rows === null && !failed && online && <Loading />}
      {account !== undefined && (
        <AccountView
          account={account}
          onBack={() => {
            restingFocus.current = null;
            chosen.current = null;
            setReturned(account.uid);
            setSelected(null);
          }}
          onChanged={(change) => reload(account.uid, change)}
        />
      )}
      {account === undefined && list !== undefined && list.length > 0 && (
        <>
          <div className={styles.head} aria-hidden="true">
            {COLUMNS.map((column) => (
              <span key={column}>{t(`admin.accounts.col.${column}`)}</span>
            ))}
          </div>
          <ul className={admin.reportList}>
            {list.map((each) => (
              <Item
                key={each.uid}
                account={each}
                onSelect={(uid) => {
                  setReturned(null);
                  setSelected(uid);
                }}
                focusRef={each.uid === focused ? returnTarget : undefined}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
}
