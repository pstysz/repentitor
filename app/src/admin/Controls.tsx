import { type JSX, useEffect, useId, useState } from 'react';
import { Loading } from '../auth/auth.tsx';
import { useT } from '../i18n/LanguageProvider.tsx';
import { useOnline } from '../model/ModelCalls.tsx';
import { OfflineIcon } from '../nav/icons.tsx';
import { useToast } from '../notices/toast.tsx';
import * as form from '../views/form.css.ts';
import { dataHeading } from '../views/profile.css.ts';
import * as settings from '../views/settings.css.ts';
import { AdminConfirmDialog } from './AdminConfirmDialog.tsx';
import { useAdminPort } from './AdminData.tsx';
import type { RegistrationStatus } from './port.ts';

const codeOf = (error: unknown): string => {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return typeof code === 'string' ? code.replace(/^functions\//, '') : 'unknown';
};

function Failure(): JSX.Element {
  const t = useT();
  return (
    <div role="status">
      <p className={form.status}>
        <span className={form.statusIcon}>
          <OfflineIcon />
        </span>
        {t('admin.controls.failed')}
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

export function Controls(): JSX.Element {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<RegistrationStatus | 'failed' | null>(null);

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

  async function change(state: RegistrationStatus['state']): Promise<void> {
    if (port === undefined) return;
    await port.setRegistration(state);
    setLoaded(await port.registration().catch((): RegistrationStatus => ({ state, refusal: undefined })));
    toast(t(`admin.controls.registration.${state === 'open' ? 'toOpen' : 'toClosed'}.done`));
  }

  return (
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
  );
}
