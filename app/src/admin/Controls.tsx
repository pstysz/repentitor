import type { SetTaskModelInput } from '@repentitor/core/platform/admin-actions';
import { type ModelFeatures, SERVICE_STATES, TASK_CLASSES } from '@repentitor/core/store/platform-config';
import { type JSX, useEffect, useId, useMemo, useState } from 'react';
import { ANNOUNCE_AFTER_MS } from '../auth/auth.tsx';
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
import { AdminConfirmDialog, codeOf } from './AdminConfirmDialog.tsx';
import { useAdminPort } from './AdminData.tsx';
import * as styles from './admin.css.ts';
import type { ModelControls, RegistrationStatus, ServiceStateStatus } from './port.ts';
import { OneLoadingLine, SectionLoading } from './ReportQueue.tsx';

function Failure({
  message = 'admin.controls.failed',
}: {
  message?: 'admin.controls.failed' | 'admin.controls.service.failed' | 'admin.controls.models.failed';
}): JSX.Element {
  const t = useT();
  return (
    <p className={form.status}>
      <span className={form.statusIcon}>
        <OfflineIcon />
      </span>
      {t(message)}
    </p>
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

function ModelFeaturesRow({ features, onChange }: { features: ModelFeatures; onChange: (state: ModelFeatures) => Promise<void> }): JSX.Element {
  const t = useT();
  const online = useOnline();
  const hintId = useId();
  const [target, setTarget] = useState<ModelFeatures | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const on = features === 'on';
  const key = on ? 'toOff' : 'toOn';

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
          {t('admin.controls.modelFeatures.label')}
          <input
            className={settings.switchInput}
            type="checkbox"
            role="switch"
            aria-checked={on}
            aria-describedby={hintId}
            checked={on}
            disabled={!online}
            onChange={() => setTarget(on ? 'off' : 'on')}
          />
        </label>
        <p id={hintId} className={form.help}>
          {t(`admin.controls.modelFeatures.${features}`)}
        </p>
      </div>
      <AdminConfirmDialog
        open={target !== null}
        title={t(`admin.controls.modelFeatures.${key}.title`)}
        subjectLabel={t('admin.controls.modelFeatures.label')}
        subject={t(`admin.controls.modelFeatures.${key}.subject`)}
        effects={t(`admin.controls.modelFeatures.${key}.effects`)}
        verb={t(`admin.controls.modelFeatures.${key}.verb`)}
        busyVerb={t(`admin.controls.modelFeatures.${key}.busy`)}
        busy={busy}
        failure={failure}
        onConfirm={() => void confirm()}
        onCancel={dismiss}
      />
    </>
  );
}

function ModelRows({ controls, onChange }: { controls: ModelControls; onChange: (input: SetTaskModelInput) => Promise<void> }): JSX.Element {
  const t = useT();
  const language = useLanguage();
  const online = useOnline();
  const [target, setTarget] = useState<SetTaskModelInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const nameOf = (taskClass: SetTaskModelInput['taskClass']): string => t(`admin.controls.models.class.${taskClass}`);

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
      <div className={styles.modelHead} aria-hidden="true">
        <span>{t('admin.controls.models.head.class')}</span>
        <span>{t('admin.controls.models.head.model')}</span>
        <span>{t('admin.controls.models.head.effort')}</span>
        <span>{t('admin.controls.models.head.cap')}</span>
      </div>
      <ul className={styles.modelList} aria-label={t('admin.controls.models')}>
        {TASK_CLASSES.map((taskClass) => {
          const { model, effort, maxTokens } = controls.taskClasses[taskClass];
          return (
            <li key={taskClass} className={styles.modelRow}>
              <p className={styles.modelName}>{nameOf(taskClass)}</p>
              <div className={form.selectBox}>
                <select
                  className={form.select}
                  aria-label={t('admin.controls.models.select', { class: nameOf(taskClass) })}
                  value={model}
                  disabled={!online}
                  onChange={(event) => setTarget({ taskClass, model: event.target.value })}
                >
                  {(controls.models.includes(model) ? controls.models : [model, ...controls.models]).map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </div>
              <span className={styles.modelFact}>
                <span className={styles.modelFactLabel}>{t('admin.controls.models.head.effort')}</span>
                <span>{t(`admin.controls.models.effort.${effort}`)}</span>
              </span>
              <span className={styles.modelFact}>
                <span className={styles.modelFactLabel}>{t('admin.controls.models.head.cap')}</span>
                <span>{maxTokens.toLocaleString(language)}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <AdminConfirmDialog
        open={target !== null}
        title={t('admin.controls.models.change.title', { class: target === null ? '' : nameOf(target.taskClass) })}
        subjectLabel={t('admin.controls.models.change.subject')}
        subject={t('admin.controls.models.change.diff', {
          from: target === null ? '' : controls.taskClasses[target.taskClass].model,
          to: target?.model ?? '',
        })}
        effects={t('admin.controls.models.change.effects')}
        verb={t('admin.controls.models.change.verb')}
        busyVerb={t('admin.controls.models.change.busy')}
        busy={busy}
        failure={failure}
        onConfirm={() => void confirm()}
        onCancel={dismiss}
      />
    </>
  );
}

function PartialFailure({ state, code }: { state: string; code: string }): JSX.Element {
  const t = useT();
  const [announced, setAnnounced] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setAnnounced(true), ANNOUNCE_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p className={form.status} aria-hidden={announced ? undefined : true}>
      <span className={form.statusIcon}>
        <OfflineIcon />
      </span>
      {t('admin.controls.service.partial', { state, code })}
    </p>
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
        <div role="status" aria-live={target === null ? undefined : 'polite'} className={styles.statusSlot}>
          {partial !== undefined && <PartialFailure state={label(status.state)} code={partial} />}
        </div>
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

function ModelsSection({
  models,
  onChange,
}: {
  models: ModelControls | 'failed' | null;
  onChange: (input: SetTaskModelInput) => Promise<void>;
}): JSX.Element {
  const t = useT();
  const online = useOnline();
  return (
    <section>
      <h2 className={dataHeading}>{t('admin.controls.models')}</h2>
      <div role="status">{models === 'failed' && <Failure message="admin.controls.models.failed" />}</div>
      {models !== 'failed' && (models === null ? online && <SectionLoading /> : <ModelRows controls={models} onChange={onChange} />)}
    </section>
  );
}

function useModelControls(): {
  models: ModelControls | 'failed' | null;
  changeFeatures: (state: ModelFeatures) => Promise<void>;
  changeModel: (input: SetTaskModelInput) => Promise<void>;
} {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const online = useOnline();
  const [models, setModels] = useState<ModelControls | 'failed' | null>(null);

  useEffect(() => {
    if (port === undefined || !online || models !== null) return undefined;
    let live = true;
    port.models().then(
      (controls) => {
        if (live) setModels(controls);
      },
      () => {
        if (live) setModels('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [port, online, models]);

  async function changeFeatures(state: ModelFeatures): Promise<void> {
    if (port === undefined || models === null || models === 'failed') return;
    await port.setModelFeatures(state);
    setModels(await port.models().catch((): ModelControls => ({ ...models, features: state })));
    toast(t(`admin.controls.modelFeatures.${state === 'on' ? 'toOn' : 'toOff'}.done`));
  }

  async function changeModel({ taskClass, model }: SetTaskModelInput): Promise<void> {
    if (port === undefined || models === null || models === 'failed') return;
    await port.setTaskModel({ taskClass, model });
    setModels(
      await port
        .models()
        .catch(
          (): ModelControls => ({ ...models, taskClasses: { ...models.taskClasses, [taskClass]: { ...models.taskClasses[taskClass], model } } }),
        ),
    );
    toast(t('admin.controls.models.change.done', { class: t(`admin.controls.models.class.${taskClass}`), model }));
  }

  return { models, changeFeatures, changeModel };
}

function ControlSections(): JSX.Element {
  const t = useT();
  const toast = useToast();
  const port = useAdminPort();
  const online = useOnline();
  const [loaded, setLoaded] = useState<RegistrationStatus | 'failed' | null>(null);
  const [service, setService] = useState<ServiceStateStatus | 'failed' | null>(null);
  const { models, changeFeatures, changeModel } = useModelControls();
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

  const serviceFailed = port === undefined || service === 'failed';
  const registrationFailed = port === undefined || loaded === 'failed';

  return (
    <div className={styles.controls}>
      {typeof service === 'object' && service?.state === 'hardStop' && (
        <Notice tone="warn" title={t('admin.controls.service.notice.title')}>
          {t('admin.controls.service.notice.text')}
        </Notice>
      )}
      <section>
        <h2 className={dataHeading}>{t('admin.controls.service')}</h2>
        <div role="status">{serviceFailed && <Failure message="admin.controls.service.failed" />}</div>
        {!serviceFailed &&
          (service === null ? online && <SectionLoading /> : <ServiceStateRow status={service} partial={partial} onChange={changeService} />)}
      </section>
      <section>
        <h2 className={dataHeading}>{t('admin.controls.switches')}</h2>
        <div role="status">{registrationFailed && <Failure />}</div>
        {!registrationFailed && (loaded === null ? online && <SectionLoading /> : <RegistrationRow status={loaded} onChange={change} />)}
        {models !== null && models !== 'failed' && <ModelFeaturesRow features={models.features} onChange={changeFeatures} />}
      </section>
      <ModelsSection models={port === undefined ? 'failed' : models} onChange={changeModel} />
    </div>
  );
}

export function Controls(): JSX.Element {
  return (
    <OneLoadingLine>
      <ControlSections />
    </OneLoadingLine>
  );
}
