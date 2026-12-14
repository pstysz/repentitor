import { SERVICE_STATES } from '@repentitor/core/store/platform-config';
import { type JSX, useEffect, useId, useMemo, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { useLanguage, useT } from '../i18n/LanguageProvider.tsx';
import { useTimeZone } from '../learner/LearnerData.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { CheckIcon, OfflineIcon } from '../nav/icons.tsx';
import { Notice } from '../notices/Notice.tsx';
import { useToast } from '../notices/toast.tsx';
import type { ServiceState } from '../service/ServiceState.tsx';
import * as form from '../views/form.css.ts';
import { dataHeading } from '../views/profile.css.ts';
import * as settings from '../views/settings.css.ts';
import { AdminConfirmDialog } from './AdminConfirmDialog.tsx';
import { useAdminPort } from './AdminData.tsx';
import * as styles from './admin.css.ts';
import type { RegistrationStatus, ServiceStateStatus } from './port.ts';

const codeOf = (error: unknown): string => {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return typeof code === 'string' ? code.replace(/^functions\//, '') : 'unknown';
};

function Failure({ message = 'admin.controls.failed' }: { message?: 'admin.controls.failed' | 'admin.controls.service.failed' }): JSX.Element {
  const t = useT();
  return (
    <div role="status">
      <p className={form.status}>
        <span className={form.statusIcon}>
          <OfflineIcon />
        </span>
        {t(message)}
      </p>
    </div>
  );
}

function RegistrationRow({
  status,
  onChange,
}: {
  status: RegistrationStatus;
  onChange: (state: RegistrationStatus['state']) => Promise<void>;
}): JSX.Element {
  const t = useT();
  const online = useOnline();
  const hintId = useId();
  const [target, setTarget] = useState<RegistrationStatus['state'] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const open = status.state === 'open';
  const key = open ? 'toClosed' : 'toOpen';
  const reason = status.refusal === 'switch' ? undefined : status.refusal;
  const hint =
    status.state === 'closed'
      ? t('admin.controls.registration.closed')
      : reason === undefined
        ? t('admin.controls.registration.open')
        : t('admin.controls.registration.refused', { reason: t(`admin.controls.registration.refusal.${reason}`) });

  function dismiss(): void {
    setTarget(null);
    setFailure(undefined);
  }

  async function confirm(): Promise<void> {
    if (target === null) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await onChange(target);
      dismiss();
    } catch (error) {
      setFailure(codeOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={form.field}>
        <label className={settings.switchRow}>
          {t('admin.controls.registration.label')}
          <input
            className={settings.switchInput}
            type="checkbox"
            role="switch"
            aria-checked={open}
            aria-describedby={hintId}
            checked={open}
            disabled={!online}
            onChange={() => setTarget(open ? 'closed' : 'open')}
          />
        </label>
        <p id={hintId} className={form.help}>
          {hint}
        </p>
      </div>
      <AdminConfirmDialog
        open={target !== null}
        title={t(`admin.controls.registration.${key}.title`)}
        subjectLabel={t('admin.controls.registration.subject')}
        subject={t(`admin.controls.registration.${key}.subject`)}
        effects={t(`admin.controls.registration.${key}.effects`)}
        verb={t(`admin.controls.registration.${key}.verb`)}
        busyVerb={t(`admin.controls.registration.${key}.busy`)}
        busy={busy}
        failure={failure}
        onConfirm={() => void confirm()}
        onCancel={dismiss}
      />
    </>
  );
}

function ServiceStateRow({
  status,
  partial,
  onChange,
}: {
  status: ServiceStateStatus;
  partial: string | undefined;
  onChange: (state: ServiceState) => Promise<void>;
}): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const timeZone = useTimeZone();
  const online = useOnline();
  const groupName = useId();
  const [target, setTarget] = useState<ServiceState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const format = useMemo(() => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short', timeZone }), [language, timeZone]);
  const label = (state: ServiceState): string => t(`admin.controls.service.state.${state}`);
  const shown = target ?? status.state;
  const { setBy } = status;

  function dismiss(): void {
    setTarget(null);
    setFailure(undefined);
  }

  async function confirm(): Promise<void> {
    if (target === null) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await onChange(target);
      dismiss();
    } catch (error) {
      setFailure(codeOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.stateBox}>
        <p className={styles.stateLine}>
          {setBy === undefined
            ? t('admin.controls.service.line', { state: label(status.state) })
            : t('admin.controls.service.lineBy', {
                state: label(status.state),
                actor: t(`admin.audit.actor.${setBy.actor}`),
                time: format.format(setBy.at),
              })}
        </p>
        <div role="radiogroup" aria-label={t('admin.controls.service')} className={styles.segments}>
          {SERVICE_STATES.map((state) => (
            <label key={state} className={styles.segment}>
              <input
                type="radio"
                name={groupName}
                className={styles.segmentInput}
                checked={state === status.state}
                readOnly
                disabled={!online}
                onClick={() => setTarget(state)}
              />
              {state === status.state && <CheckIcon />}
              {label(state)}
            </label>
          ))}
        </div>
        <p className={form.help}>{t('admin.controls.service.effect')}</p>
        {partial !== undefined && (
          <div role="status">
            <p className={form.status}>
              <span className={form.statusIcon}>
                <OfflineIcon />
              </span>
              {t('admin.controls.service.partial', { state: label(status.state), code: partial })}
            </p>
          </div>
        )}
      </div>
      <AdminConfirmDialog
        open={target !== null}
        title={t(`admin.controls.service.to.${shown}.title`)}
        subjectLabel={t('admin.controls.service')}
        subject={t('admin.controls.service.change', { from: label(status.state), to: label(shown) })}
        effects={t(`admin.controls.service.to.${shown}.effects`)}
        verb={t(`admin.controls.service.to.${shown}.verb`)}
        busyVerb={t(`admin.controls.service.to.${shown}.busy`)}
        busy={busy}
        failure={failure}
        onConfirm={() => void confirm()}
        onCancel={dismiss}
      />
    </>
  );
}

export function Controls(): JSX.Element {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<RegistrationStatus | 'failed' | null>(null);
  const [service, setService] = useState<ServiceStateStatus | 'failed' | null>(null);
  const [partial, setPartial] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (port === undefined || !online || loaded !== null) return undefined;
    let live = true;
    port.registration().then(
      (status) => {
        if (live) setLoaded(status);
      },
      () => {
        if (live) setLoaded('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [port, online, loaded]);

  useEffect(() => {
    if (port === undefined || !online || service !== null) return undefined;
    let live = true;
    port.serviceState().then(
      (status) => {
        if (live) setService(status);
      },
      () => {
        if (live) setService('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [port, online, service]);

  async function change(state: RegistrationStatus['state']): Promise<void> {
    if (port === undefined) return;
    await port.setRegistration(state);
    setLoaded(await port.registration().catch((): RegistrationStatus => ({ state, refusal: undefined })));
    toast(t(`admin.controls.registration.${state === 'open' ? 'toOpen' : 'toClosed'}.done`));
  }

  async function changeService(state: ServiceState): Promise<void> {
    if (port === undefined) return;
    setPartial(undefined);
    try {
      await port.setServiceState(state);
    } catch (error) {
      const after = await port.serviceState().catch(() => undefined);
      if (after === undefined || service === null || service === 'failed' || after.state === service.state) throw error;
      setService(after);
      setPartial(codeOf(error));
      void port.registration().then(setLoaded, () => undefined);
      return;
    }
    setService(await port.serviceState().catch((): ServiceStateStatus => ({ state, setBy: undefined })));
    void port.registration().then(setLoaded, () => undefined);
    toast(t('admin.controls.service.done', { state: t(`admin.controls.service.state.${state}`) }));
  }

  return (
    <div className={styles.controls}>
      {typeof service === 'object' && service?.state === 'hardStop' && (
        <Notice tone="warn" title={t('admin.controls.service.notice.title')}>
          {t('admin.controls.service.notice.text')}
        </Notice>
      )}
      <section>
        <h2 className={dataHeading}>{t('admin.controls.service')}</h2>
        {port === undefined || service === 'failed' ? (
          <Failure message="admin.controls.service.failed" />
        ) : service === null ? (
          online && <Loading />
        ) : (
          <ServiceStateRow status={service} partial={partial} onChange={changeService} />
        )}
      </section>
      <section>
        <h2 className={dataHeading}>{t('admin.controls.switches')}</h2>
        {port === undefined || loaded === 'failed' ? (
          <Failure />
        ) : loaded === null ? (
          online && <Loading />
        ) : (
          <RegistrationRow status={loaded} onChange={change} />
        )}
      </section>
    </div>
  );
}
